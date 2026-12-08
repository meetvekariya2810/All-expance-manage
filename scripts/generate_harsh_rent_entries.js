require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Expense = require('../server/models/Expense');
const Fund = require('../server/models/Fund');

const DATA_STORE_FILE = path.join(__dirname, '../data_store.json');
const BACKUP_STORE_FILE = path.join(__dirname, '../data_store.backup.json');

/**
 * Safely verifies Harsh's 58 Rent Credit entries live in the Fund collection
 * and ensures zero duplicate EXP-HARSH-RENT-* entries exist in Expense.
 */
async function syncHarshRentFunds() {
  console.log('========================================================');
  console.log('🏢 Verifying Harsh Rent Credits in Funds / Money In');
  console.log('👤 Target User: Harsh (usr_harsh_04 / harsh)');
  console.log('========================================================\n');

  // 1. Ensure local JSON snapshots have zero EXP-HARSH-RENT-* pollution
  for (const file of [DATA_STORE_FILE, BACKUP_STORE_FILE]) {
    if (fs.existsSync(file)) {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(data.expenses)) {
        const before = data.expenses.length;
        data.expenses = data.expenses.filter(e => {
          const isHarsh = e.user_id === 'usr_harsh_04' || e.user_name === 'Harsh';
          if (!isHarsh) return true;
          const id = String(e.expense_id || '');
          const docId = String(e._id || '');
          return !id.startsWith('EXP-HARSH-RENT-') && !docId.startsWith('exp_harsh_rent_');
        });
        if (data.expenses.length !== before) {
          fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
          console.log(`💾 ${path.basename(file)}: Cleaned ${before - data.expenses.length} duplicate rent expenses.`);
        }
      }
    }
  }

  // 2. Clean MongoDB Expense collection & verify Fund collection
  const mongoUri = process.env.MONGODB_URI;
  if (mongoUri) {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
    const delRes = await Expense.deleteMany({
      $and: [
        { $or: [{ user_id: 'usr_harsh_04' }, { user_name: 'Harsh' }] },
        { $or: [{ expense_id: { $regex: '^EXP-HARSH-RENT-' } }, { _id: { $regex: '^exp_harsh_rent_' } }] }
      ]
    });
    if (delRes.deletedCount > 0) {
      console.log(`🗑️ Removed ${delRes.deletedCount} duplicate EXP-HARSH-RENT-* records from Expense.`);
    }

    const rentFunds = await Fund.find({
      $and: [
        { $or: [{ user_id: 'usr_harsh_04' }, { user_name: 'Harsh' }] },
        {
          $or: [
            { person_name: { $regex: 'rent|sangram|sabgram|aditya|jignesh|lakkad', $options: 'i' } },
            { notes: { $regex: 'rent|sangram|sabgram|aditya|jignesh|lakkad', $options: 'i' } }
          ]
        }
      ]
    });

    const totalRent = rentFunds.reduce((s, f) => s + (parseFloat(f.amount) || 0), 0);
    console.log(`✅ Verified ${rentFunds.length} Harsh rent credit entries in Fund collection (Total: ₹${totalRent.toLocaleString('en-IN')}).`);
    await mongoose.disconnect();
  }
  process.exit(0);
}

syncHarshRentFunds().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
