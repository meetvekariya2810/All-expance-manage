const Expense = require('../models/Expense');
const Fund = require('../models/Fund');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');
const { syncExpenseStore, recordDeletedExpenseId } = require('../config/db');
const { mergeSearchConditions } = require('../utils/filterHelpers');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const resolveReceiptStorageValue = (file) => {
  if (!file) return '';
  if (file.filename) {
    return `/uploads/receipts/${file.filename}`;
  }
  if (file.buffer) {
    if (file.buffer.length > 4 * 1024 * 1024) {
      const err = new Error('Receipt size in serverless mode must not exceed 4MB.');
      err.status = 400;
      throw err;
    }
    return `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
  }
  return '';
};

// Helper to generate unique human-readable expense ID
const generateExpenseId = async () => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `EXP-${dateStr}-${randomSuffix}`;
};

// Safe lookup helper for MongoDB
const findExpenseDoc = async (id) => {
  return await Expense.findOne({
    $or: [{ _id: id }, { id: id }, { expense_id: id }]
  });
};

const getExpenses = async (req, res) => {
  try {
    const { role, id: userId, username } = req.user;
    const {
      search,
      category,
      payment_method,
      person,
      startDate,
      endDate,
      minAmount,
      maxAmount,
      sortBy = 'expense_date',
      sortOrder = 'desc',
      page = 1,
      limit = 15
    } = req.query;

    let filter = {};

    // 1. Role Authorization Enforcement: Non-admins can ONLY access their own expenses
    if (role !== 'admin') {
      filter.$or = [{ user_id: userId }, { user_id: username }];
    } else if (person && person !== 'all') {
      // Find matching user by id or username
      const targetUser = await User.findOne({
        $or: [{ _id: person }, { id: person }, { username: person }]
      });
      if (targetUser) {
        filter.$or = [{ user_id: targetUser._id }, { user_id: targetUser.username }];
      } else {
        filter.user_id = person;
      }
    }

    // 2. Category & Payment Filter
    if (category && category !== 'all') filter.category = category;
    if (payment_method && payment_method !== 'all') filter.payment_method = payment_method;

    // 3. Date Filtering
    if (startDate && endDate) {
      filter.expense_date = { $gte: startDate, $lte: endDate };
    } else if (startDate) {
      filter.expense_date = { $gte: startDate };
    } else if (endDate) {
      filter.expense_date = { $lte: endDate };
    }

    // 4. Amount Filtering
    const min = parseFloat(minAmount);
    const max = parseFloat(maxAmount);
    if (!isNaN(min) && !isNaN(max)) {
      filter.amount = { $gte: min, $lte: max };
    } else if (!isNaN(min)) {
      filter.amount = { $gte: min };
    } else if (!isNaN(max)) {
      filter.amount = { $lte: max };
    }

    // 5. Global Search
    if (search && search.trim()) {
      const q = search.trim();
      const searchRegex = { $regex: q, $options: 'i' };
      const searchConditions = [
        { title: searchRegex },
        { description: searchRegex },
        { vendor: searchRegex },
        { location: searchRegex },
        { expense_id: searchRegex },
        { category: searchRegex },
        { notes: searchRegex },
        { user_name: searchRegex }
      ];

      if (filter.$or) {
        // Combine ownership condition with search conditions
        filter = {
          $and: [
            { $or: filter.$or },
            { $or: searchConditions },
            ...Object.keys(filter)
              .filter(k => k !== '$or')
              .map(k => ({ [k]: filter[k] }))
          ]
        };
      } else {
        filter.$or = searchConditions;
      }
    }

    const totalCount = await Expense.countDocuments(filter);

    // Calculate sum of all matching expenses
    const sumResult = await Expense.aggregate([
      { $match: filter },
      { $group: { _id: null, totalSum: { $sum: '$amount' } } }
    ]);
    const totalSum = sumResult.length > 0 ? sumResult[0].totalSum : 0;

    // Sorting & Pagination
    const order = sortOrder === 'asc' ? 1 : -1;
    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.max(1, parseInt(limit) || 15);
    const skipNum = (pageNum - 1) * limitNum;

    let expenses;
    if (sortBy === 'expense_date') {
      const undatedSentinel = order === -1 ? '0000-00-00' : '9999-99-99';
      expenses = await Expense.aggregate([
        { $match: filter },
        {
          $addFields: {
            _sortDate: {
              $cond: [
                { $regexMatch: { input: { $ifNull: ['$expense_date', ''] }, regex: /^\d{4}-\d{2}-\d{2}$/ } },
                '$expense_date',
                undatedSentinel
              ]
            }
          }
        },
        { $sort: { _sortDate: order, created_at: -1 } },
        { $skip: skipNum },
        { $limit: limitNum },
        { $project: { _sortDate: 0 } }
      ]);
    } else {
      const sortObj = {};
      sortObj[sortBy] = order;
      if (sortBy !== 'created_at') sortObj.created_at = -1;
      expenses = await Expense.find(filter)
        .sort(sortObj)
        .skip(skipNum)
        .limit(limitNum);
    }

    const totalPages = Math.ceil(totalCount / limitNum) || 1;

    res.json({
      success: true,
      expenses,
      total: totalCount,
      totalPages,
      page: pageNum,
      limit: limitNum,
      sum: totalSum
    });
  } catch (error) {
    console.error('Error fetching expenses:', error);
    res.status(500).json({ success: false, message: 'Server error retrieving expense records.' });
  }
};

const getExpenseById = async (req, res) => {
  try {
    const { id } = req.params;
    const { role, id: userId, username } = req.user;

    const expense = await findExpenseDoc(id);
    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense record not found.' });
    }

    // Ownership check for non-admin
    if (role !== 'admin' && expense.user_id !== userId && expense.user_id !== username) {
      return res.status(403).json({ success: false, message: 'Unauthorized. You cannot view this expense.' });
    }

    res.json({ success: true, expense });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error retrieving expense details.' });
  }
};

const createExpense = async (req, res) => {
  try {
    const { role, id: userId, name: userName } = req.user;
    const {
      title,
      description,
      category,
      amount,
      payment_method,
      vendor,
      location,
      notes,
      expense_date,
      expense_time,
      assigned_user
    } = req.body;

    if (!title || !category || !amount || !expense_date) {
      return res.status(400).json({
        success: false,
        message: 'Title, category, amount, and expense date are required fields.'
      });
    }

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Amount must be a positive number.' });
    }

    let targetUserId = userId;
    let targetUserName = userName;

    // Admin can attribute an expense to a specific user if assigned_user is provided
    if (role === 'admin' && assigned_user && assigned_user !== 'self') {
      const foundUser = await User.findOne({
        $or: [{ _id: assigned_user }, { id: assigned_user }, { username: assigned_user }]
      });
      if (foundUser) {
        targetUserId = foundUser._id || foundUser.id;
        targetUserName = foundUser.name;
      }
    }

    let receiptPath = '';
    if (req.file) {
      receiptPath = resolveReceiptStorageValue(req.file);
    }

    const expenseIdStr = await generateExpenseId();
    const uniqueDocId = 'exp_' + Date.now() + '_' + Math.floor(Math.random() * 10000);

    const newExpense = new Expense({
      _id: uniqueDocId,
      id: uniqueDocId,
      expense_id: expenseIdStr,
      user_id: targetUserId,
      user_name: targetUserName,
      created_by: targetUserName,
      title: title.trim(),
      description: (description || '').trim(),
      category: category.trim(),
      amount: parsedAmount,
      payment_method: payment_method || 'UPI',
      vendor: (vendor || '').trim(),
      location: (location || '').trim(),
      receipt: receiptPath,
      notes: (notes || '').trim(),
      rent_type: (req.body.rent_type || (category.trim() === 'Rent' ? (title.trim()) : '')).trim(),
      expense_date: expense_date,
      expense_time: expense_time || new Date().toTimeString().slice(0, 5),
      created_at: new Date(),
      updated_at: new Date()
    });

    await newExpense.save();

    // Synchronize disk and memory snapshot
    syncExpenseStore('create', newExpense);

    // Log user activity
    await ActivityLog.create({
      user_id: targetUserId,
      user_name: targetUserName,
      action: 'Expense Added',
      expense_id: expenseIdStr,
      amount: parsedAmount,
      category: category.trim(),
      title: title.trim(),
      details: `${targetUserName} added ₹${parsedAmount.toLocaleString('en-IN')} for ${category.trim()}`,
      type: 'create',
      timestamp: new Date()
    }).catch(err => console.warn('ActivityLog create notice:', err.message));

    res.status(201).json({
      success: true,
      message: 'Expense created successfully.',
      expense: newExpense
    });
  } catch (error) {
    console.error('Create expense error:', error);
    res.status(500).json({ success: false, message: 'Server error while saving expense.' });
  }
};

const updateExpense = async (req, res) => {
  try {
    const { id } = req.params;
    const { role, id: userId, username } = req.user;

    const expense = await findExpenseDoc(id);
    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense record not found.' });
    }

    // Ownership check for non-admin
    if (role !== 'admin' && expense.user_id !== userId && expense.user_id !== username) {
      return res.status(403).json({ success: false, message: 'Unauthorized. You cannot modify this record.' });
    }

    const {
      title,
      description,
      category,
      amount,
      payment_method,
      vendor,
      location,
      notes,
      expense_date,
      expense_time
    } = req.body;

    if (title) expense.title = title.trim();
    if (description !== undefined) expense.description = description.trim();
    if (category) expense.category = category.trim();
    if (amount) {
      const parsed = parseFloat(amount);
      if (isNaN(parsed) || parsed <= 0) {
        return res.status(400).json({ success: false, message: 'Amount must be a positive number.' });
      }
      expense.amount = parsed;
    }
    if (payment_method) expense.payment_method = payment_method;
    if (vendor !== undefined) expense.vendor = vendor.trim();
    if (location !== undefined) expense.location = location.trim();
    if (notes !== undefined) expense.notes = notes.trim();
    if (req.body.rent_type !== undefined) expense.rent_type = req.body.rent_type.trim();
    if (expense_date) expense.expense_date = expense_date;
    if (expense_time) expense.expense_time = expense_time;

    if (req.file) {
      expense.receipt = resolveReceiptStorageValue(req.file);
    }

    expense.updated_at = new Date();
    await expense.save();

    // Synchronize disk and memory snapshot
    syncExpenseStore('update', expense);

    // Log update activity
    await ActivityLog.create({
      user_id: req.user.id,
      user_name: req.user.name,
      action: 'Expense Updated',
      expense_id: expense.expense_id,
      amount: expense.amount,
      category: expense.category,
      title: expense.title,
      details: `${req.user.name} updated ₹${expense.amount.toLocaleString('en-IN')} (${expense.title})`,
      type: 'update',
      timestamp: new Date()
    }).catch(err => console.warn('ActivityLog update notice:', err.message));

    res.json({
      success: true,
      message: 'Expense updated successfully.',
      expense
    });
  } catch (error) {
    console.error('Update expense error:', error);
    res.status(500).json({ success: false, message: 'Error updating expense record.' });
  }
};

const deleteExpense = async (req, res) => {
  try {
    const { id } = req.params;
    const { role, id: userId, username } = req.user;

    const expense = await findExpenseDoc(id);
    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense record not found.' });
    }

    // Role check: Only admin or the owner can delete
    if (role !== 'admin' && expense.user_id !== userId && expense.user_id !== username) {
      return res.status(403).json({ success: false, message: 'Unauthorized to delete this record.' });
    }

    // Attempt to remove attached receipt file if it exists locally
    if (expense.receipt && expense.receipt.startsWith('/uploads/')) {
      const baseUploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '../uploads');
      const relativeUploadPath = expense.receipt.replace(/^\/uploads\/?/, '');
      const localFilePath = path.join(baseUploadDir, relativeUploadPath);
      if (fs.existsSync(localFilePath)) {
        try { fs.unlinkSync(localFilePath); } catch (e) { /* ignore */ }
      }
    }

    const expMongoId = expense._id;
    const expCustomId = expense.id;
    const expCode = expense.expense_id;

    // Permanent delete from MongoDB
    await Expense.deleteOne({
      $or: [
        { _id: expMongoId },
        { id: expCustomId || expMongoId },
        { expense_id: expCode || expMongoId }
      ]
    });

    // Permanent delete from snapshot store + record tombstones
    syncExpenseStore('delete', expMongoId);
    if (expCustomId) recordDeletedExpenseId(expCustomId);
    if (expCode) recordDeletedExpenseId(expCode);

    // Log delete activity in ActivityLog (never brings back the deleted expense)
    await ActivityLog.create({
      user_id: req.user.id,
      user_name: req.user.name,
      action: 'Expense Deleted',
      expense_id: expense.expense_id || String(expMongoId),
      amount: expense.amount,
      category: expense.category,
      title: expense.title,
      details: `${req.user.name} permanently deleted expense '${expense.title}' (₹${(parseFloat(expense.amount) || 0).toLocaleString('en-IN')})`,
      type: 'delete',
      timestamp: new Date()
    }).catch(err => console.warn('ActivityLog delete notice:', err.message));

    return res.json({ success: true, message: 'Expense deleted successfully.' });
  } catch (error) {
    console.error('Delete expense error:', error);
    return res.status(500).json({ success: false, message: 'Error deleting expense.' });
  }
};

const bulkDeleteExpenses = async (req, res) => {
  try {
    const { ids } = req.body;
    const { role, id: userId, username } = req.user;

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Please provide a valid list of IDs to delete.' });
    }

    let deleteFilter = {
      $or: [{ _id: { $in: ids } }, { id: { $in: ids } }, { expense_id: { $in: ids } }]
    };

    // Strict non-admin scoping: only delete their own records
    if (role !== 'admin') {
      deleteFilter = {
        $and: [
          deleteFilter,
          { $or: [{ user_id: userId }, { user_id: username }] }
        ]
      };
    }

    // Identify docs to be removed to capture all identifiers for tombstone tracking
    const docsToDelete = await Expense.find(deleteFilter).select('_id id expense_id');
    const allIdsToDelete = [];
    docsToDelete.forEach(d => {
      if (d._id) allIdsToDelete.push(String(d._id));
      if (d.id) allIdsToDelete.push(String(d.id));
      if (d.expense_id) allIdsToDelete.push(String(d.expense_id));
    });

    const result = await Expense.deleteMany(deleteFilter);

    // Sync snapshot store
    syncExpenseStore('bulk_delete', allIdsToDelete.length ? allIdsToDelete : ids);

    // Log bulk delete activity
    await ActivityLog.create({
      user_id: req.user.id,
      user_name: req.user.name,
      action: 'Bulk Expenses Deleted',
      details: `${req.user.name} permanently bulk deleted ${result.deletedCount} expense records`,
      type: 'delete',
      timestamp: new Date()
    }).catch(err => console.warn('ActivityLog bulk delete notice:', err.message));

    return res.json({
      success: true,
      message: `Successfully deleted ${result.deletedCount} expense records.`,
      deletedCount: result.deletedCount
    });
  } catch (error) {
    console.error('Bulk delete error:', error);
    return res.status(500).json({ success: false, message: 'Error executing bulk deletion.' });
  }
};

const clearAllExpenses = async (req, res) => {
  try {
    const { role, id: userId, username } = req.user;
    const { person } = req.query;

    let filter = {};

    if (role !== 'admin') {
      filter.$or = [{ user_id: userId }, { user_id: username }];
    } else if (person && person !== 'all') {
      const targetUser = await User.findOne({
        $or: [{ _id: person }, { id: person }, { username: person }]
      });
      if (targetUser) {
        filter.$or = [{ user_id: targetUser._id }, { user_id: targetUser.username }];
      } else {
        filter.user_id = person;
      }
    }

    const docs = await Expense.find(filter).select('_id id expense_id');
    const result = await Expense.deleteMany(filter);

    syncExpenseStore('clear', docs);

    await ActivityLog.create({
      user_id: req.user.id,
      user_name: req.user.name,
      action: 'Expenses Cleared',
      details: `${req.user.name} permanently cleared ${result.deletedCount} expense records`,
      type: 'delete',
      timestamp: new Date()
    }).catch(err => console.warn('ActivityLog clear notice:', err.message));

    return res.json({
      success: true,
      message: `Cleared all matching expense records (${result.deletedCount} items).`,
      deletedCount: result.deletedCount
    });
  } catch (error) {
    console.error('Clear expenses error:', error);
    return res.status(500).json({ success: false, message: 'Error clearing expenses.' });
  }
};

// Category auto-mapping helper
const autoMapCategory = (desc) => {
  const d = (desc || '').toLowerCase();
  if (d.includes('blinkit') || d.includes('fruit') || d.includes('ghee') || d.includes('grocery')) {
    return 'Grocery';
  }
  if (d.includes('dhosa') || d.includes('zomato') || d.includes('food') || d.includes('sev usal') ||
    d.includes('anjoy') || d.includes('dhaba') || d.includes('restaurant')) {
    return 'Food';
  }
  if (d.includes('ugvcl') || d.includes('farm') || d.includes('electricity')) {
    return 'Electricity Bill';
  }
  if (d.includes('shopping') || d.includes('cosmetic') || d.includes('amazon') ||
    d.includes('nykaa') || d.includes('kroft') || d.includes('silvani')) {
    return 'Shopping';
  }
  return 'Miscellaneous';
};

const extractVendorName = (desc) => {
  const d = (desc || '').trim();
  const lower = d.toLowerCase();
  if (lower.includes('blinkit')) return 'Blinkit';
  if (lower.includes('zomato')) return 'Zomato';
  if (lower.includes('amazon')) return 'Amazon';
  if (lower.includes('ugvcl')) return 'UGVCL';
  if (lower.includes('anjoy')) return 'Anjoy';
  if (lower.includes('blue dart')) return 'Blue Dart';
  if (lower.includes('fruit truck')) return 'Fruit Truck';
  if (lower.includes('mahakali dhaba')) return 'Mahakali Dhaba';
  return d;
};

const importExpenses = async (req, res) => {
  try {
    const { role, id: authUserId, name: authUserName } = req.user;
    const { assigned_user, year = '2026' } = req.body;

    let targetUserId = authUserId;
    let targetUserName = authUserName;

    // Admin can specify user, default to 'meet' if assigned_user is 'meet' or role is admin
    if (role === 'admin') {
      const targetQuery = assigned_user || 'meet';
      const foundUser = await User.findOne({
        $or: [{ _id: targetQuery }, { id: targetQuery }, { username: targetQuery }]
      });
      if (foundUser) {
        targetUserId = foundUser._id || foundUser.id;
        targetUserName = foundUser.name;
      }
    }

    const workbook = new ExcelJS.Workbook();
    if (req.file && req.file.buffer) {
      await workbook.xlsx.load(req.file.buffer);
    } else {
      const defaultExcelPath = path.join(__dirname, '../../Expense_Entries_Date_Wise.xlsx');
      if (fs.existsSync(defaultExcelPath)) {
        await workbook.xlsx.readFile(defaultExcelPath);
      } else {
        return res.status(400).json({
          success: false,
          message: 'No Excel file provided and default Expense_Entries_Date_Wise.xlsx not found.'
        });
      }
    }

    let worksheet = workbook.getWorksheet('Expenses');
    if (!worksheet) {
      worksheet = workbook.worksheets[0];
    }
    if (!worksheet) {
      return res.status(400).json({ success: false, message: 'No valid worksheet found in uploaded Excel file.' });
    }

    const rawRows = [];
    let headerFound = false;
    let colMap = { id: 1, date: 2, description: 3, amount: 4, currency: 5, notes: 6 };

    worksheet.eachRow((row, rowNumber) => {
      const values = row.values;
      if (!headerFound) {
        const headerStr = values.map(v => String(v || '').toLowerCase()).join(' ');
        if (headerStr.includes('date') || headerStr.includes('description') || headerStr.includes('amount')) {
          headerFound = true;
          values.forEach((v, idx) => {
            const val = String(v || '').toLowerCase();
            if (val.includes('entry') || val.includes('id') || val === 'sr') colMap.id = idx;
            else if (val.includes('date')) colMap.date = idx;
            else if (val.includes('description') || val.includes('title')) colMap.description = idx;
            else if (val.includes('amount')) colMap.amount = idx;
            else if (val.includes('currency')) colMap.currency = idx;
            else if (val.includes('notes') || val.includes('remark')) colMap.notes = idx;
          });
          return;
        }
      }

      const rawId = values[colMap.id];
      const rawDate = values[colMap.date];
      const rawDesc = values[colMap.description];
      const rawAmount = values[colMap.amount];
      const rawCurrency = values[colMap.currency] || 'INR';
      const rawNotes = values[colMap.notes] || '';

      if (rawDesc || rawAmount !== undefined) {
        rawRows.push({
          rowNumber,
          rawId: rawId ? String(rawId).trim() : '',
          rawDate: rawDate ? String(rawDate).trim() : '',
          rawDesc: rawDesc ? String(rawDesc).trim() : '',
          rawAmount: rawAmount,
          rawCurrency: String(rawCurrency).trim(),
          rawNotes: rawNotes ? String(rawNotes).trim() : ''
        });
      }
    });

    const parsedRecords = [];
    for (const item of rawRows) {
      let cleanAmount = 0;
      if (typeof item.rawAmount === 'number') {
        cleanAmount = item.rawAmount;
      } else {
        const cleanStr = String(item.rawAmount || '').replace(/[^\d.-]/g, '');
        cleanAmount = parseFloat(cleanStr) || 0;
      }

      let formattedDate = 'Undated';
      let sortKey = '9999-99-99';

      if (item.rawDate && item.rawDate !== '-' && !item.rawDate.toLowerCase().includes('not provided')) {
        const parts = item.rawDate.split(/[\/\-]/);
        if (parts.length >= 2) {
          const day = parts[0].padStart(2, '0');
          const month = parts[1].padStart(2, '0');
          formattedDate = `${year}-${month}-${day}`;
          sortKey = formattedDate;
        } else {
          formattedDate = item.rawDate;
          sortKey = item.rawDate;
        }
      }

      parsedRecords.push({
        entryId: item.rawId,
        originalDate: item.rawDate,
        expense_date: formattedDate,
        sortKey: sortKey,
        title: item.rawDesc,
        description: item.rawDesc,
        amount: cleanAmount,
        currency: item.rawCurrency,
        originalNotes: item.rawNotes,
        category: autoMapCategory(item.rawDesc),
        vendor: extractVendorName(item.rawDesc)
      });
    }

    // Sort chronologically by date
    parsedRecords.sort((a, b) => {
      if (a.sortKey !== b.sortKey) return a.sortKey.localeCompare(b.sortKey);
      return (parseInt(a.entryId) || 0) - (parseInt(b.entryId) || 0);
    });

    const report = {
      totalRows: parsedRecords.length,
      importedCount: 0,
      skippedCount: 0,
      errorCount: 0,
      importedTotal: 0,
      targetUser: targetUserName,
      records: []
    };

    for (const rec of parsedRecords) {
      if (rec.amount <= 0 || !rec.title) {
        report.errorCount++;
        report.records.push({
          entryId: rec.entryId,
          title: rec.title,
          amount: rec.amount,
          status: 'error',
          reason: 'Invalid amount or description'
        });
        continue;
      }

      // Check duplicates
      const duplicateQuery = {
        user_id: targetUserId,
        $or: [
          { notes: { $regex: `Excel Entry ID: ${rec.entryId}\\b` } },
          {
            title: rec.title,
            amount: rec.amount,
            expense_date: rec.expense_date
          }
        ]
      };

      const existingExpense = await Expense.findOne(duplicateQuery);
      if (existingExpense) {
        report.skippedCount++;
        report.records.push({
          entryId: rec.entryId,
          date: rec.expense_date,
          title: rec.title,
          amount: rec.amount,
          status: 'skipped',
          reason: `Duplicate detected (Existing expense ID: ${existingExpense.expense_id})`
        });
        continue;
      }

      const entryIdPadded = String(rec.entryId).padStart(2, '0');
      const dateTag = rec.expense_date === 'Undated' ? 'UNDATED' : rec.expense_date.replace(/-/g, '');
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const expenseIdStr = `EXP-${dateTag}-M${entryIdPadded}`;
      const uniqueDocId = `exp_meet_${dateTag.toLowerCase()}_${entryIdPadded}_${randomSuffix}`;

      let combinedNotes = `Excel Entry ID: ${rec.entryId}`;
      if (rec.originalNotes) combinedNotes += ` | ${rec.originalNotes}`;
      if (rec.expense_date === 'Undated') {
        combinedNotes += ` | (Original entry had no date; kept marked as undated)`;
      }

      const newExpense = new Expense({
        _id: uniqueDocId,
        id: uniqueDocId,
        expense_id: expenseIdStr,
        user_id: targetUserId,
        user_name: targetUserName,
        created_by: targetUserName,
        title: rec.title,
        description: rec.description,
        category: rec.category,
        amount: rec.amount,
        payment_method: 'UPI',
        vendor: rec.vendor,
        location: 'Store / Online',
        receipt: '',
        notes: combinedNotes,
        expense_date: rec.expense_date,
        expense_time: '12:00',
        created_at: rec.expense_date !== 'Undated' ? new Date(`${rec.expense_date}T12:00:00.000Z`) : new Date(),
        updated_at: new Date()
      });

      await newExpense.save();
      syncExpenseStore('create', newExpense);

      report.importedCount++;
      report.importedTotal += rec.amount;
      report.records.push({
        entryId: rec.entryId,
        expense_id: expenseIdStr,
        date: rec.expense_date,
        title: rec.title,
        category: rec.category,
        amount: rec.amount,
        status: 'imported'
      });

      await ActivityLog.create({
        user_id: targetUserId,
        user_name: targetUserName,
        action: 'Expense Imported',
        expense_id: expenseIdStr,
        amount: rec.amount,
        category: rec.category,
        title: rec.title,
        details: `${targetUserName} imported ₹${rec.amount.toLocaleString('en-IN')} for ${rec.title} (Excel Entry ${rec.entryId})`,
        type: 'create',
        timestamp: new Date()
      }).catch(() => { });
    }

    return res.status(200).json({
      success: true,
      message: `Excel import processed: ${report.importedCount} added, ${report.skippedCount} duplicates skipped.`,
      report
    });
  } catch (error) {
    console.error('Import expenses error:', error);
    return res.status(500).json({ success: false, message: 'Server error processing Excel import: ' + error.message });
  }
};

const classifyRentStream = (f) => {
  const combined = `${f.person_name || ''} ${f.notes || ''}`.toLowerCase();
  if (combined.includes('sangram') || combined.includes('sabgram')) return 'Sangram Transport Rent';
  if (combined.includes('aditya')) return 'Aditya Trans Solution Rent';
  if (combined.includes('jignesh')) return 'Jigneshbhai Rent';
  if (combined.includes('lakkad')) return 'Lakkad Siddhant Rent';
  return 'Office Rent Reimbursement';
};

const buildRentFilter = async (req) => {
  const { role, id: userId, username } = req.user;
  const { rent_type, search, startDate, endDate, person } = req.query;

  const rentMatchRegex = 'rent|sangram|sabgram|aditya|jignesh|lakkad';
  let filter = {
    $and: [
      {
        $or: [
          { person_name: { $regex: rentMatchRegex, $options: 'i' } },
          { notes: { $regex: rentMatchRegex, $options: 'i' } }
        ]
      }
    ]
  };

  if (role !== 'admin') {
    filter.$and.push({
      $or: [{ user_id: userId }, { user_id: username }]
    });
  } else if (person && person !== 'all') {
    const foundUser = await User.findOne({
      $or: [{ _id: person }, { id: person }, { username: person }]
    });
    const targetId = foundUser ? (foundUser._id || foundUser.id) : person;
    filter.$and.push({
      $or: [{ user_id: targetId }, { user_id: person }]
    });
  }

  if (rent_type && rent_type !== 'all') {
    const rtRegex = rent_type.toLowerCase() === 'sangram'
      ? { $regex: 'sangram|sabgram', $options: 'i' }
      : { $regex: rent_type, $options: 'i' };
    filter.$and.push({
      $or: [
        { person_name: rtRegex },
        { notes: rtRegex }
      ]
    });
  }

  if (startDate && endDate) {
    filter.$and.push({ fund_date: { $gte: startDate, $lte: endDate } });
  } else if (startDate) {
    filter.$and.push({ fund_date: { $gte: startDate } });
  } else if (endDate) {
    filter.$and.push({ fund_date: { $lte: endDate } });
  }

  if (search && search.trim()) {
    const q = search.trim();
    const sRegex = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    filter.$and.push({
      $or: [
        { person_name: sRegex },
        { notes: sRegex },
        { fund_id: sRegex }
      ]
    });
  }

  return filter;
};

const getRentHistory = async (req, res) => {
  try {
    const filter = await buildRentFilter(req);

    const rawFunds = await Fund.find(filter).sort({ fund_date: -1, created_at: -1 }).lean();

    const breakdown = {
      sangram: { count: 0, total: 0 },
      aditya: { count: 0, total: 0 },
      office: { count: 0, total: 0 },
      jignesh: { count: 0, total: 0 },
      lakkad: { count: 0, total: 0 },
      other: { count: 0, total: 0 }
    };

    let totalAmount = 0;
    const rents = rawFunds.map(f => {
      const amt = parseFloat(f.amount) || 0;
      totalAmount += amt;
      const rentType = classifyRentStream(f);
      const combined = `${rentType} ${f.person_name || ''} ${f.notes || ''}`.toLowerCase();

      if (combined.includes('sangram') || combined.includes('sabgram')) {
        breakdown.sangram.count++;
        breakdown.sangram.total += amt;
      } else if (combined.includes('aditya')) {
        breakdown.aditya.count++;
        breakdown.aditya.total += amt;
      } else if (combined.includes('jignesh')) {
        breakdown.jignesh.count++;
        breakdown.jignesh.total += amt;
      } else if (combined.includes('lakkad')) {
        breakdown.lakkad.count++;
        breakdown.lakkad.total += amt;
      } else if (combined.includes('office') || combined.includes('reimbursement')) {
        breakdown.office.count++;
        breakdown.office.total += amt;
      } else {
        breakdown.other.count++;
        breakdown.other.total += amt;
      }

      return {
        _id: f._id,
        id: f.id || f._id,
        fund_id: f.fund_id,
        expense_id: f.fund_id,
        fund_date: f.fund_date,
        expense_date: f.fund_date,
        person_name: f.person_name,
        vendor: f.person_name,
        title: f.person_name,
        rent_type: rentType,
        amount: amt,
        payment_method: 'Credit / Fund',
        notes: f.notes || '',
        txn_type: 'Credit',
        user_id: f.user_id,
        user_name: f.user_name,
        created_at: f.created_at
      };
    });

    res.status(200).json({
      success: true,
      rents,
      totalCount: rents.length,
      totalAmount,
      breakdown
    });
  } catch (error) {
    console.error('getRentHistory error:', error);
    res.status(500).json({ success: false, message: 'Server error retrieving rent history: ' + error.message });
  }
};

const generateHarshRent = async (req, res) => {
  try {
    const { role, username } = req.user;
    if (role !== 'admin' && username !== 'harsh') {
      return res.status(403).json({ success: false, message: 'Unauthorized. Only Harsh or Admin can sync Harsh rent records.' });
    }

    // Ensure no accidental EXP-HARSH-RENT-* duplicates exist in Expense collection
    await Expense.deleteMany({
      $and: [
        { $or: [{ user_id: 'usr_harsh_04' }, { user_id: 'harsh' }, { user_name: 'Harsh' }] },
        { $or: [{ expense_id: { $regex: '^EXP-HARSH-RENT-' } }, { _id: { $regex: '^exp_harsh_rent_' } }] }
      ]
    });

    const rentFunds = await Fund.find({
      $and: [
        { $or: [{ user_id: 'usr_harsh_04' }, { user_id: 'harsh' }, { user_name: 'Harsh' }] },
        {
          $or: [
            { person_name: { $regex: 'rent|sangram|sabgram|aditya|jignesh|lakkad', $options: 'i' } },
            { notes: { $regex: 'rent|sangram|sabgram|aditya|jignesh|lakkad', $options: 'i' } }
          ]
        }
      ]
    });

    const totalSum = rentFunds.reduce((s, f) => s + (parseFloat(f.amount) || 0), 0);

    return res.status(200).json({
      success: true,
      count: rentFunds.length,
      totalAmount: totalSum,
      message: `Verified ${rentFunds.length} Harsh rent credit entries (₹${totalSum.toLocaleString('en-IN')}) in Funds / Money In.`
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const exportRentHistoryExcel = async (req, res) => {
  try {
    const filter = await buildRentFilter(req);
    const rentEntries = await Fund.find(filter).sort({ fund_date: 1, created_at: 1 }).lean();

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Smart Personal Expense Management System';
    wb.created = new Date();

    const headerFont = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    const navyFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };

    // Sheet 1: Summary
    const summarySheet = wb.addWorksheet('Rent Summary & Analytics');
    summarySheet.columns = [{ width: 32 }, { width: 22 }, { width: 28 }];
    const summaryHeader = summarySheet.addRow(['Rent Stream / Metric', 'Total (INR)', 'Entries']);
    summaryHeader.font = headerFont;
    summaryHeader.eachCell(c => { c.fill = navyFill; });

    const streamStats = {};
    let grandTotal = 0;
    rentEntries.forEach((f) => {
      const amt = parseFloat(f.amount) || 0;
      const stream = classifyRentStream(f);
      grandTotal += amt;
      if (!streamStats[stream]) streamStats[stream] = { count: 0, total: 0 };
      streamStats[stream].count++;
      streamStats[stream].total += amt;
    });

    const totalRow = summarySheet.addRow(['Total Rent Credits', grandTotal, `${rentEntries.length} Records`]);
    totalRow.font = { bold: true };
    totalRow.getCell(2).numFmt = '#,##0.00';

    Object.entries(streamStats).forEach(([stream, stat]) => {
      const r = summarySheet.addRow([stream, stat.total, `${stat.count} Records`]);
      r.getCell(2).numFmt = '#,##0.00';
    });

    // Sheet 2: Complete Ledger
    const ledgerSheet = wb.addWorksheet('Rent Ledger');
    ledgerSheet.columns = [
      { header: 'Sr.', key: 'sr', width: 6 },
      { header: 'Fund ID', key: 'fund_id', width: 22 },
      { header: 'Date', key: 'fund_date', width: 14 },
      { header: 'Rent Type', key: 'rent_type', width: 26 },
      { header: 'Party / Landlord', key: 'person_name', width: 26 },
      { header: 'Amount (INR)', key: 'amount', width: 16 },
      { header: 'Member', key: 'user_name', width: 18 },
      { header: 'Notes', key: 'notes', width: 36 }
    ];

    const ledgerHeader = ledgerSheet.getRow(1);
    ledgerHeader.font = headerFont;
    ledgerHeader.eachCell(c => { c.fill = navyFill; });

    rentEntries.forEach((f, idx) => {
      const r = ledgerSheet.addRow({
        sr: idx + 1,
        fund_id: f.fund_id || f.id || '-',
        fund_date: f.fund_date || '-',
        rent_type: classifyRentStream(f),
        person_name: f.person_name || '-',
        amount: parseFloat(f.amount) || 0,
        user_name: f.user_name || f.created_by || '-',
        notes: f.notes || ''
      });
      r.getCell('amount').numFmt = '#,##0.00';
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Harsh_Rent_History_Complete.xlsx"');
    await wb.xlsx.write(res);
    return res.end();
  } catch (error) {
    console.error('exportRentHistoryExcel error:', error);
    res.status(500).json({ success: false, message: 'Failed to export rent Excel sheet: ' + error.message });
  }
};

module.exports = {
  getExpenses,
  getExpenseById,
  createExpense,
  updateExpense,
  deleteExpense,
  bulkDeleteExpenses,
  clearAllExpenses,
  importExpenses,
  getRentHistory,
  generateHarshRent,
  exportRentHistoryExcel
};
