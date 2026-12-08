require('dotenv').config();
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const mongoose = require('mongoose');
const Expense = require('../server/models/Expense');
const Fund = require('../server/models/Fund');

const OUTPUT_EXCEL = path.join(__dirname, '../Harsh_Rent_History_Complete.xlsx');
const DATA_STORE = path.join(__dirname, '../data_store.json');

function classifyRentStream(f) {
  const text = `${f.person_name || ''} ${f.notes || ''}`.toLowerCase();
  if (text.includes('sangram') || text.includes('sabgram')) return 'Sangram Transport Rent';
  if (text.includes('aditya')) return 'Aditya Trans Solution Rent';
  if (text.includes('jignesh')) return 'Jigneshbhai Rent';
  if (text.includes('lakkad')) return 'Lakkad Siddhant Rent';
  return 'Office Rent Reimbursement';
}

async function generateRentExcelSheet() {
  console.log('📊 Generating Harsh Rent Credits & Financial Ledger Workbook...');

  let rentEntries = [];
  let allHarshExpenses = [];
  let allHarshFunds = [];

  const mongoUri = process.env.MONGODB_URI;
  if (mongoUri) {
    try {
      await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
      const rentRegex = 'rent|sangram|sabgram|aditya|jignesh|lakkad';

      allHarshFunds = await Fund.find({
        $or: [{ user_id: 'usr_harsh_04' }, { user_id: 'harsh' }, { user_name: 'Harsh' }]
      }).sort({ fund_date: 1 });

      rentEntries = allHarshFunds.filter(f =>
        new RegExp(rentRegex, 'i').test(f.person_name || '') || new RegExp(rentRegex, 'i').test(f.notes || '')
      );

      allHarshExpenses = await Expense.find({
        $or: [{ user_id: 'usr_harsh_04' }, { user_id: 'harsh' }, { user_name: 'Harsh' }]
      }).sort({ expense_date: 1 });
    } catch (err) {
      console.warn('⚠️ Atlas connection failed, falling back to local store:', err.message);
    }
  }

  if (!rentEntries.length && fs.existsSync(DATA_STORE)) {
    const store = JSON.parse(fs.readFileSync(DATA_STORE, 'utf8'));
    allHarshFunds = (store.funds || []).filter(f => f.user_id === 'usr_harsh_04' || f.user_name === 'Harsh');
    rentEntries = allHarshFunds.filter(f => /rent|sangram|sabgram|aditya|jignesh|lakkad/i.test(`${f.person_name || ''} ${f.notes || ''}`));
    allHarshExpenses = (store.expenses || []).filter(e => e.user_id === 'usr_harsh_04' || e.user_name === 'Harsh');
  }

  if (!rentEntries.length) {
    console.error('❌ No rent fund entries found.');
    process.exit(1);
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Smart Personal Expense Management System';
  wb.lastModifiedBy = 'Harsh Account';
  wb.created = new Date();
  wb.modified = new Date();

  const headerFont = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  const titleFont = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FF1E3A8A' } };
  const subTitleFont = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
  const boldFont = { name: 'Calibri', size: 11, bold: true };
  const normalFont = { name: 'Calibri', size: 11 };

  const navyFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
  const lightGrayFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  const borderThin = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
  };

  const sangramEntries = rentEntries.filter(r => /sangram|sabgram/i.test(`${r.person_name} ${r.notes}`));
  const adityaEntries = rentEntries.filter(r => /aditya/i.test(`${r.person_name} ${r.notes}`));
  const jigneshEntries = rentEntries.filter(r => /jignesh/i.test(`${r.person_name} ${r.notes}`));
  const lakkadEntries = rentEntries.filter(r => /lakkad/i.test(`${r.person_name} ${r.notes}`));
  const officeEntries = rentEntries.filter(r => {
    const text = `${r.person_name} ${r.notes}`.toLowerCase();
    return !text.includes('sangram') && !text.includes('sabgram') && !text.includes('aditya') && !text.includes('jignesh') && !text.includes('lakkad');
  });

  const totalRentAmount = rentEntries.reduce((acc, r) => acc + (parseFloat(r.amount) || 0), 0);
  const sangramTotal = sangramEntries.reduce((acc, r) => acc + (parseFloat(r.amount) || 0), 0);
  const adityaTotal = adityaEntries.reduce((acc, r) => acc + (parseFloat(r.amount) || 0), 0);
  const officeTotal = officeEntries.reduce((acc, r) => acc + (parseFloat(r.amount) || 0), 0);
  const jigneshTotal = jigneshEntries.reduce((acc, r) => acc + (parseFloat(r.amount) || 0), 0);
  const lakkadTotal = lakkadEntries.reduce((acc, r) => acc + (parseFloat(r.amount) || 0), 0);
  const totalFundsAll = allHarshFunds.reduce((acc, f) => acc + (parseFloat(f.amount) || 0), 0);
  const totalExpensesAll = allHarshExpenses.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0);

  // Sheet 1: Summary
  const summarySheet = wb.addWorksheet('Rent Summary & Analytics', { views: [{ showGridLines: true }] });
  summarySheet.columns = [{ width: 5 }, { width: 32 }, { width: 22 }, { width: 38 }];

  summarySheet.mergeCells('B2:D2');
  summarySheet.getCell('B2').value = 'HARSH ACCOUNT - RENT CREDITS & LEDGER SUMMARY';
  summarySheet.getCell('B2').font = titleFont;

  summarySheet.mergeCells('B3:D3');
  summarySheet.getCell('B3').value = `Generated on ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} | Source: Funds / Money In`;
  summarySheet.getCell('B3').font = subTitleFont;

  const kpis = [
    ['Metric', 'Value (INR)', 'Details'],
    ['Total Funds Added (Money In)', totalFundsAll, `${allHarshFunds.length} Credit Deposit Records`],
    ['Total Expenses Spent (Money Out)', totalExpensesAll, `${allHarshExpenses.length} Debit Expense Records`],
    ['Available Balance (Funds - Expenses)', totalFundsAll - totalExpensesAll, 'Net Position'],
    ['Total Rent Credits Received', totalRentAmount, `${rentEntries.length} Rent Credit Records`],
    ['Sangram Transport Rent', sangramTotal, `${sangramEntries.length} Records`],
    ['Aditya Trans Solution Rent', adityaTotal, `${adityaEntries.length} Records`],
    ['Office Rent Reimbursement', officeTotal, `${officeEntries.length} Records`],
    ['Jigneshbhai Rent', jigneshTotal, `${jigneshEntries.length} Records`],
    ['Lakkad Siddhant Rent', lakkadTotal, `${lakkadEntries.length} Records`]
  ];

  kpis.forEach((row, i) => {
    const r = summarySheet.getRow(5 + i);
    r.getCell(2).value = row[0];
    r.getCell(3).value = row[1];
    r.getCell(4).value = row[2];
    if (i === 0) {
      r.font = headerFont;
      for (let c = 2; c <= 4; c++) r.getCell(c).fill = navyFill;
    } else {
      r.font = normalFont;
      if (typeof row[1] === 'number') {
        r.getCell(3).numFmt = '₹#,##0.00';
        r.getCell(3).font = boldFont;
      }
      for (let c = 2; c <= 4; c++) r.getCell(c).border = borderThin;
    }
  });

  function buildDetailSheet(sheetName, entries, headerBgColor) {
    const ws = wb.addWorksheet(sheetName, { views: [{ showGridLines: true }] });
    ws.columns = [
      { header: 'Sr.', key: 'sr', width: 6 },
      { header: 'Fund ID', key: 'fund_id', width: 22 },
      { header: 'Date', key: 'fund_date', width: 14 },
      { header: 'Rent Type', key: 'rent_type', width: 28 },
      { header: 'Source / Party', key: 'person_name', width: 32 },
      { header: 'Amount (INR)', key: 'amount', width: 18 },
      { header: 'Notes & Remarks', key: 'notes', width: 45 }
    ];
    const hRow = ws.getRow(1);
    hRow.font = headerFont;
    hRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerBgColor } };
    hRow.alignment = { vertical: 'middle', horizontal: 'center' };
    hRow.height = 24;

    let subTotal = 0;
    entries.forEach((r, idx) => {
      const amt = parseFloat(r.amount) || 0;
      subTotal += amt;
      const row = ws.addRow({
        sr: idx + 1,
        fund_id: r.fund_id,
        fund_date: r.fund_date,
        rent_type: classifyRentStream(r),
        person_name: r.person_name,
        amount: amt,
        notes: r.notes
      });
      row.getCell('sr').alignment = { horizontal: 'center' };
      row.getCell('fund_date').alignment = { horizontal: 'center' };
      row.getCell('amount').numFmt = '₹#,##0.00';
      row.getCell('amount').font = { bold: true };
      for (let c = 1; c <= 7; c++) row.getCell(c).border = borderThin;
      if (idx % 2 === 1) {
        for (let c = 1; c <= 7; c++) row.getCell(c).fill = lightGrayFill;
      }
    });

    const tRow = ws.addRow({
      sr: '',
      fund_id: 'TOTAL',
      fund_date: '',
      rent_type: '',
      person_name: `Total (${entries.length} credit records)`,
      amount: subTotal,
      notes: ''
    });
    tRow.font = boldFont;
    tRow.getCell('amount').numFmt = '₹#,##0.00';
    for (let c = 1; c <= 7; c++) {
      tRow.getCell(c).fill = lightGrayFill;
      tRow.getCell(c).border = borderThin;
    }
  }

  buildDetailSheet(`All Rent Credits (${rentEntries.length})`, rentEntries, 'FF1E40AF');
  buildDetailSheet(`Sangram Transport (${sangramEntries.length})`, sangramEntries, 'FF0284C7');
  buildDetailSheet(`Aditya Trans (${adityaEntries.length})`, adityaEntries, 'FF0891B2');
  buildDetailSheet(`Office Rent (${officeEntries.length})`, officeEntries, 'FF7C3AED');
  buildDetailSheet(`Jignesh & Lakkad (${jigneshEntries.length + lakkadEntries.length})`, [...jigneshEntries, ...lakkadEntries], 'FFD97706');

  if (allHarshExpenses.length > 0) {
    const wsAll = wb.addWorksheet(`All Harsh Expenses (${allHarshExpenses.length})`, { views: [{ showGridLines: true }] });
    wsAll.columns = [
      { header: 'Sr.', key: 'sr', width: 6 },
      { header: 'Expense ID', key: 'expense_id', width: 22 },
      { header: 'Date', key: 'expense_date', width: 14 },
      { header: 'Category', key: 'category', width: 18 },
      { header: 'Title', key: 'title', width: 30 },
      { header: 'Vendor', key: 'vendor', width: 24 },
      { header: 'Amount (INR)', key: 'amount', width: 16 },
      { header: 'Payment Method', key: 'payment_method', width: 16 },
      { header: 'Notes', key: 'notes', width: 40 }
    ];
    const hRowAll = wsAll.getRow(1);
    hRowAll.font = headerFont;
    hRowAll.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    hRowAll.alignment = { vertical: 'middle', horizontal: 'center' };
    hRowAll.height = 24;

    allHarshExpenses.forEach((exp, idx) => {
      const amt = parseFloat(exp.amount) || 0;
      const row = wsAll.addRow({
        sr: idx + 1,
        expense_id: exp.expense_id,
        expense_date: exp.expense_date,
        category: exp.category,
        title: exp.title,
        vendor: exp.vendor,
        amount: amt,
        payment_method: exp.payment_method || 'UPI',
        notes: exp.notes
      });
      row.getCell('sr').alignment = { horizontal: 'center' };
      row.getCell('expense_date').alignment = { horizontal: 'center' };
      row.getCell('amount').numFmt = '₹#,##0.00';
      for (let c = 1; c <= 9; c++) row.getCell(c).border = borderThin;
    });

    const totRow = wsAll.addRow({
      sr: '',
      expense_id: 'GRAND TOTAL',
      expense_date: '',
      category: '',
      title: `All Harsh Expenses (${allHarshExpenses.length})`,
      vendor: '',
      amount: totalExpensesAll,
      payment_method: '',
      notes: ''
    });
    totRow.font = boldFont;
    totRow.getCell('amount').numFmt = '₹#,##0.00';
    for (let c = 1; c <= 9; c++) {
      totRow.getCell(c).fill = lightGrayFill;
      totRow.getCell(c).border = borderThin;
    }
  }

  await wb.xlsx.writeFile(OUTPUT_EXCEL);
  console.log(`✅ Generated ${OUTPUT_EXCEL}`);
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  process.exit(0);
}

generateRentExcelSheet().catch(err => {
  console.error('Fatal error generating Excel:', err);
  process.exit(1);
});
