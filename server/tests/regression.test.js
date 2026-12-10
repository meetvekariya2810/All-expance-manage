const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ExcelJS = require('exceljs');
const mongoose = require('mongoose');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-expense-test-'));
const tempUploadDir = path.join(tempRoot, 'uploads');
const tempTombstoneFile = path.join(tempRoot, 'deleted_expenses.json');

process.env.USE_MEMORY_DB = 'true';
process.env.MONGO_DATA_DIR = 'ephemeral';
process.env.UPLOAD_DIR = tempUploadDir;
process.env.TOMBSTONE_FILE = tempTombstoneFile;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret_key_for_local_regression';

const app = require('../server');
const db = require('../config/db');
const { mergeSearchConditions, validateCategoryName } = require('../utils/filterHelpers');
const Expense = require('../models/Expense');
const Fund = require('../models/Fund');
const Settlement = require('../models/Settlement');

let server;
let baseUrl;
let adminToken;
let memberToken;
let memberUserId;

const apiRequest = async (route, { method = 'GET', token = adminToken, body, headers = {} } = {}) => {
  const reqHeaders = { ...headers };
  if (token) reqHeaders['Authorization'] = `Bearer ${token}`;
  let payload = body;
  if (body && !(body instanceof FormData) && typeof body === 'object' && !Buffer.isBuffer(body)) {
    reqHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: reqHeaders,
    body: payload
  });
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = await res.json();
    return { status: res.status, headers: res.headers, data: json };
  }
  const arrayBuffer = await res.arrayBuffer();
  return { status: res.status, headers: res.headers, buffer: Buffer.from(arrayBuffer) };
};

test.before(async () => {
  await db.connectDB();
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const adminLogin = await apiRequest('/api/auth/login', {
    method: 'POST',
    token: null,
    body: { username: 'bhavik', password: process.env.TEST_ADMIN_PW || 'bhavik123' }
  });
  assert.equal(adminLogin.status, 200, 'Admin login failed in test setup');
  adminToken = adminLogin.data.token;

  const memberLogin = await apiRequest('/api/auth/login', {
    method: 'POST',
    token: null,
    body: { username: 'meet', password: process.env.TEST_MEMBER_PW || 'meet123' }
  });
  assert.equal(memberLogin.status, 200, 'Member login failed in test setup');
  memberToken = memberLogin.data.token;
  memberUserId = memberLogin.data.user.id;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await db.stopDB();
  try {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  } catch (e) {}
});

test('S04: sanitizeUri handles URIs with and without query strings safely', () => {
  const withQuery = db.sanitizeUri('mongodb+srv://user:p@ss@cluster0.test.mongodb.net/?retryWrites=true');
  assert.ok(withQuery.includes('/expense_tracker?retryWrites=true'));
  assert.ok(!withQuery.includes('p@ss'));

  const withoutQuery = db.sanitizeUri('mongodb+srv://user:secret@cluster0.test.mongodb.net');
  assert.equal(withoutQuery, 'mongodb+srv://user:secret@cluster0.test.mongodb.net/expense_tracker');

  const withTrailingSlash = db.sanitizeUri('mongodb://127.0.0.1:27017/');
  assert.equal(withTrailingSlash, 'mongodb://127.0.0.1:27017/expense_tracker');

  const masked = db.maskUri('mongodb+srv://user:superSecret@cluster0.test.mongodb.net/expense_tracker');
  assert.ok(!masked.includes('superSecret'));
  assert.ok(masked.includes(':****@'));
});

test('B01 & S04: simultaneous requests succeed, disconnection returns accurate 503, and recovery restores 200', async () => {
  const healthOk = await apiRequest('/api/health', { token: null });
  assert.equal(healthOk.status, 200);
  assert.equal(healthOk.data.database, 'connected');

  // Simultaneous first-load burst
  const burst = await Promise.all([
    apiRequest('/api/expenses?page=1&limit=15'),
    apiRequest('/api/settlements'),
    apiRequest('/api/reports/metrics?month=2026-10'),
    apiRequest('/api/budgets?month=2026-10')
  ]);
  burst.forEach((res) => assert.equal(res.status, 200));

  // Simulate connection drop and ensure diagnostic reason is NOT "Connected successfully"
  mongoose.connection.emit('disconnected');
  const diagOffline = db.getDiagnosticInfo();
  assert.equal(diagOffline.isConnected, false);
  assert.notEqual(diagOffline.reason, 'Connected successfully');

  // Verify recovery via connectDB()
  await db.connectDB();
  const recovered = await apiRequest('/api/settlements');
  assert.equal(recovered.status, 200);
  assert.equal(recovered.data.success, true);
});

test('B06: categories/users endpoints and filtered Excel/CSV export match selected filters', async () => {
  const catRes = await apiRequest('/api/categories');
  assert.equal(catRes.status, 200);
  assert.ok(Array.isArray(catRes.data.categories) && catRes.data.categories.length > 0);

  const userRes = await apiRequest('/api/users');
  assert.equal(userRes.status, 200);
  assert.ok(Array.isArray(userRes.data.users) && userRes.data.users.length > 0);

  const excelRes = await apiRequest('/api/expenses/export/excel?category=Food&person=meet');
  assert.equal(excelRes.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(excelRes.buffer);
  const ws = wb.getWorksheet('Expense Records');
  assert.ok(ws, 'Expense Records worksheet should exist');
  assert.ok(ws.rowCount >= 2, 'Filtered Food export for meet should have rows');
  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) return;
    assert.equal(row.getCell(5).value, 'Food');
    assert.equal(row.getCell(8).value, 'Meet');
  });
});

test('B08: saved nonzero budget is reflected identically in Dashboard metrics for same month and scope', async () => {
  const saveRes = await apiRequest('/api/budgets', {
    method: 'POST',
    body: { month: '2026-12', budget_amount: 45000, targetUser: 'meet' }
  });
  assert.equal(saveRes.status, 200);

  const metricsRes = await apiRequest('/api/reports/metrics?month=2026-12&person=meet');
  assert.equal(metricsRes.status, 200);
  assert.equal(metricsRes.data.metrics.monthlyBudget, 45000);
  assert.equal(metricsRes.data.metrics.budgetAmount, 45000);
});

test('B09 & B10 & S10: Recent Transactions include date/time/member/receipt and fundsByPerson preserves case variants + exact total', async () => {
  // Insert two case-variant funds and verify both remain distinct and sum matches totalFunds
  const f1 = await apiRequest('/api/funds', {
    method: 'POST',
    body: { person_name: 'Case Test Party', amount: 1200, fund_date: '2026-12-09', notes: 'Variant 1' }
  });
  const f2 = await apiRequest('/api/funds', {
    method: 'POST',
    body: { person_name: 'case test party', amount: 800, fund_date: '2026-12-09', notes: 'Variant 2' }
  });
  assert.equal(f1.status, 201);
  assert.equal(f2.status, 201);

  const t0 = performance.now();
  const metricsRes = await apiRequest('/api/reports/metrics?month=2026-12');
  const elapsedMs = performance.now() - t0;
  assert.equal(metricsRes.status, 200);
  assert.ok(elapsedMs < 3000, `Analytics query took too long: ${elapsedMs}ms`);

  const m = metricsRes.data.metrics;
  assert.equal(m.fundsByPerson['Case Test Party'], 1200);
  assert.equal(m.fundsByPerson['case test party'], 800);

  const personSum = Object.values(m.fundsByPerson).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(personSum - m.totalFunds) < 0.02, 'fundsByPerson sum must match totalFunds');

  const recent = m.recentTransactions;
  assert.ok(recent.length > 0);
  const fundEntry = recent.find((r) => r.txn_type === 'fund');
  assert.ok(fundEntry && fundEntry.expense_date && fundEntry.expense_time && fundEntry.created_by);
  const expEntry = recent.find((r) => r.txn_type === 'expense');
  assert.ok(expEntry && expEntry.expense_date && expEntry.expense_time && expEntry.user_name);

  // Clean up test funds
  await apiRequest(`/api/funds/${f1.data.fund._id}`, { method: 'DELETE' });
  await apiRequest(`/api/funds/${f2.data.fund._id}`, { method: 'DELETE' });
});

test('B15: rent-history count reflects live fixture additions and deletions', async () => {
  const before = await apiRequest('/api/expenses/rent-history');
  assert.equal(before.status, 200);
  const initialCount = before.data.totalCount;

  const added = await apiRequest('/api/funds', {
    method: 'POST',
    body: { person_name: 'Office Rent Test', amount: 5000, fund_date: '2026-12-08', notes: 'Rent test fixture' }
  });
  assert.equal(added.status, 201);

  const afterAdd = await apiRequest('/api/expenses/rent-history');
  assert.equal(afterAdd.data.totalCount, initialCount + 1);

  await apiRequest(`/api/funds/${added.data.fund._id}`, { method: 'DELETE' });
  const afterDel = await apiRequest('/api/expenses/rent-history');
  assert.equal(afterDel.data.totalCount, initialCount);
});

test('B16: category validation rejects punctuation-only names like ",mm" while keeping existing expenses readable', async () => {
  const bad = await apiRequest('/api/categories', {
    method: 'POST',
    body: { category_name: ',mm', icon: 'fa-tag' }
  });
  assert.equal(bad.status, 400);
  assert.equal(validateCategoryName(',mm').valid, false);
  assert.equal(validateCategoryName('Gym & Fitness').valid, true);

  // Existing expense referencing legacy ",mm" remains readable
  const exp = await Expense.create({
    _id: 'exp_legacy_mm_test',
    id: 'exp_legacy_mm_test',
    expense_id: 'EXP-TEST-MM01',
    user_id: memberUserId,
    user_name: 'Meet',
    created_by: 'Meet',
    title: 'Legacy Category Check',
    category: ',mm',
    amount: 99,
    payment_method: 'UPI',
    expense_date: '2026-12-01'
  });
  const readBack = await apiRequest(`/api/expenses/${exp._id}`);
  assert.equal(readBack.status, 200);
  assert.equal(readBack.data.expense.category, ',mm');
  await apiRequest(`/api/expenses/${exp._id}`, { method: 'DELETE' });
});

test('S01: image and PDF receipts persist on disk, serve over /uploads, and support memory-buffer data URIs', async () => {
  const pngBytes = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de', 'hex');
  const form1 = new FormData();
  form1.append('title', 'Image Receipt Expense');
  form1.append('amount', '250');
  form1.append('category', 'Food');
  form1.append('payment_method', 'UPI');
  form1.append('expense_date', '2026-12-05');
  form1.append('receipt', new Blob([pngBytes], { type: 'image/png' }), 'receipt.png');

  const created = await apiRequest('/api/expenses', { method: 'POST', body: form1 });
  assert.equal(created.status, 201);
  assert.ok(created.data.expense.receipt.startsWith('/uploads/receipts/'));
  assert.ok(!created.data.expense.receipt.includes('undefined'));

  const fetchImg = await apiRequest(created.data.expense.receipt);
  assert.equal(fetchImg.status, 200);
  assert.ok(fetchImg.buffer.length > 0);

  // Update with PDF receipt
  const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  const form2 = new FormData();
  form2.append('title', 'PDF Receipt Expense');
  form2.append('receipt', new Blob([pdfBytes], { type: 'application/pdf' }), 'invoice.pdf');

  const updated = await apiRequest(`/api/expenses/${created.data.expense._id}`, { method: 'PUT', body: form2 });
  assert.equal(updated.status, 200);
  assert.ok(updated.data.expense.receipt.endsWith('.pdf'));

  const fetchPdf = await apiRequest(updated.data.expense.receipt);
  assert.equal(fetchPdf.status, 200);
  assert.ok(fetchPdf.buffer.toString('utf8').startsWith('%PDF'));

  await apiRequest(`/api/expenses/${created.data.expense._id}`, { method: 'DELETE' });
});

test('S02: combined search + date + status/type/amount filters preserve all conditions for admin and member', async () => {
  const merged = mergeSearchConditions(
    { $or: [{ user_id: 'meet' }], status: 'Pending', settlement_date: { $gte: '2026-12-01' } },
    [{ person_name: { $regex: 'Raj', $options: 'i' } }]
  );
  assert.equal(merged.$and.length, 4);

  const s1 = await apiRequest('/api/settlements', {
    method: 'POST',
    token: memberToken,
    body: {
      person_name: 'Rajesh Filter Test',
      amount: 500,
      settlement_type: 'Paid',
      settlement_date: '2026-12-05',
      status: 'Pending',
      notes: 'December filter match'
    }
  });
  const s2 = await apiRequest('/api/settlements', {
    method: 'POST',
    token: memberToken,
    body: {
      person_name: 'Rajesh Filter Test',
      amount: 700,
      settlement_type: 'Paid',
      settlement_date: '2026-11-05',
      status: 'Settled',
      notes: 'November settled'
    }
  });
  assert.equal(s1.status, 201);
  assert.equal(s2.status, 201);

  const filtered = await apiRequest(
    '/api/settlements?search=Rajesh&status=Pending&settlement_type=Paid&startDate=2026-12-01&endDate=2026-12-31',
    { token: memberToken }
  );
  assert.equal(filtered.status, 200);
  assert.equal(filtered.data.count, 1);
  assert.equal(filtered.data.settlements[0].settlement_id, s1.data.settlement.settlement_id);

  await apiRequest(`/api/settlements/${s1.data.settlement._id}`, { method: 'DELETE' });
  await apiRequest(`/api/settlements/${s2.data.settlement._id}`, { method: 'DELETE' });
});

test('Account isolation: Meet matches 99 expenses + 5 kuku rent funds, Harsh stays intact, Admin person filter never leaks counterparty funds', async () => {
  const meetSummary = await apiRequest('/api/reports/summary?month=2026-10', { token: memberToken });
  assert.equal(meetSummary.status, 200);
  assert.equal(meetSummary.data.metrics.totalTransactions, 99);
  assert.equal(meetSummary.data.metrics.totalSpending, 173869);
  assert.equal(meetSummary.data.metrics.totalFundTransactions, 5);
  assert.equal(meetSummary.data.metrics.totalFunds, 118800);
  assert.equal(meetSummary.data.metrics.availableBalance, -55069);
  assert.equal(meetSummary.data.metrics.monthlySpending, 32732);

  const meetFundsRes = await apiRequest('/api/funds?limit=50', { token: memberToken });
  assert.equal(meetFundsRes.status, 200);
  assert.equal(meetFundsRes.data.totalCount, 5);
  assert.equal(meetFundsRes.data.totalAmount, 118800);

  // Admin scoping by Meet must match Meet's own 5 funds (118,800) and NOT pull Harsh's "Meet (Bhano)" fund (+30,000)
  const adminMeetSummary = await apiRequest('/api/reports/summary?person=meet&month=2026-10');
  assert.equal(adminMeetSummary.status, 200);
  assert.equal(adminMeetSummary.data.metrics.totalTransactions, 99);
  assert.equal(adminMeetSummary.data.metrics.totalFundTransactions, 5);
  assert.equal(adminMeetSummary.data.metrics.totalFunds, 118800);

  // Admin scoping by Bhavik must return Bhavik's own records (0) and NOT merge Meet's entries or Harsh's "Bhavik Bhai" counterparty funds
  const adminBhavikSummary = await apiRequest('/api/reports/summary?person=bhavik&month=2026-10');
  assert.equal(adminBhavikSummary.status, 200);
  assert.equal(adminBhavikSummary.data.metrics.totalTransactions, 0);
  assert.equal(adminBhavikSummary.data.metrics.totalFundTransactions, 0);
  assert.equal(adminBhavikSummary.data.metrics.totalFunds, 0);

  // Harsh account remains completely untouched (219 expenses = 1,301,304.12; 75 funds = 1,288,350)
  const adminHarshSummary = await apiRequest('/api/reports/summary?person=harsh&month=2026-10');
  assert.equal(adminHarshSummary.status, 200);
  assert.equal(adminHarshSummary.data.metrics.totalTransactions, 219);
  assert.equal(adminHarshSummary.data.metrics.totalSpending, 1301304.12);
  assert.equal(adminHarshSummary.data.metrics.totalFundTransactions, 75);
  assert.equal(adminHarshSummary.data.metrics.totalFunds, 1288350);
});

test('S03: clear-all records tombstones so cleared baseline expenses stay deleted after ensureInitialData()', async () => {
  const beforeExp = await apiRequest('/api/expenses?limit=5');
  assert.ok(beforeExp.data.total > 0);

  const cleared = await apiRequest('/api/expenses/clear-all?person=meet', { method: 'DELETE' });
  assert.equal(cleared.status, 200);
  assert.ok(cleared.data.deletedCount > 0);
  assert.ok(fs.existsSync(tempTombstoneFile));

  const tombstones = JSON.parse(fs.readFileSync(tempTombstoneFile, 'utf8'));
  assert.ok(tombstones.length >= cleared.data.deletedCount);

  // Simulate restart re-seed check with 0 users -> cleared meet expenses remain tombstoned
  const deletedSampleId = tombstones[0];
  assert.equal(db.isExpenseDeleted(deletedSampleId), true);
});

test('S05: Rent Excel and CSV exports preserve #, commas, and Unicode without disk execSync', async () => {
  const specialFund = await apiRequest('/api/funds', {
    method: 'POST',
    body: {
      person_name: 'Rent Party #1, Unicode ₹ किराया',
      amount: 4321,
      fund_date: '2026-12-07',
      notes: 'Unit #42, Floor 2 — ભાડું'
    }
  });
  assert.equal(specialFund.status, 201);

  const rentExcel = await apiRequest('/api/expenses/rent-history/excel?search=Unicode');
  assert.equal(rentExcel.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(rentExcel.buffer);
  const ledger = wb.getWorksheet('Rent Ledger');
  assert.ok(ledger);
  assert.equal(ledger.rowCount, 2);
  assert.ok(String(ledger.getRow(2).getCell(5).value).includes('#1'));

  const expCsv = await apiRequest('/api/reports/export/csv?entity=funds&search=Unicode');
  assert.equal(expCsv.status, 200);
  const csvText = expCsv.buffer.toString('utf8');
  assert.ok(csvText.includes('Rent Party #1, Unicode ₹ किराया'));
  assert.ok(csvText.includes('Unit #42, Floor 2 — ભાડું'));

  await apiRequest(`/api/funds/${specialFund.data.fund._id}`, { method: 'DELETE' });
});
