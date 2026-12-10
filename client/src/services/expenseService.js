import api from './api';
import { extractApiErrorMessage } from '../utils/constants';

// Helper to trigger browser file download from Blob
const triggerBlobDownload = (blob, filename) => {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  }, 100);
};

const downloadBlobWithError = async (urlPath, params, filename, mimeType) => {
  try {
    const res = await api.get(urlPath, { params, responseType: 'blob' });
    triggerBlobDownload(mimeType ? new Blob([res.data], { type: mimeType }) : new Blob([res.data]), filename);
    return true;
  } catch (err) {
    const msg = await extractApiErrorMessage(err, 'Failed to download file.');
    throw new Error(msg);
  }
};

export const expenseService = {
  async getExpenses(params = {}, options = {}) {
    const res = await api.get('/expenses', { params, signal: options.signal });
    return res.data;
  },

  async getRentHistory(params = {}, options = {}) {
    const res = await api.get('/expenses/rent-history', { params, signal: options.signal });
    return res.data;
  },

  async exportRentExcel(params = {}) {
    return downloadBlobWithError('/expenses/rent-history/excel', params, 'Harsh_Rent_History_Complete.xlsx');
  },

  async generateHarshRent() {
    const res = await api.post('/expenses/generate-harsh-rent');
    return res.data;
  },

  async getExpenseById(id) {
    const res = await api.get(`/expenses/${id}`);
    return res.data;
  },

  async createExpense(formData) {
    const res = await api.post('/expenses', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return res.data;
  },

  async updateExpense(id, formData) {
    const res = await api.put(`/expenses/${id}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return res.data;
  },

  async deleteExpense(id) {
    const res = await api.delete(`/expenses/${id}`);
    return res.data;
  },

  async bulkDeleteExpenses(ids) {
    const res = await api.delete('/expenses/bulk', { data: { ids } });
    return res.data;
  },

  async clearAllExpenses(person) {
    const res = await api.delete('/expenses/clear-all', { params: { person } });
    return res.data;
  },

  async importExpenses(formData) {
    const res = await api.post('/expenses/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return res.data;
  },

  // --- Bulk Data Import & Export Methods ---

  async downloadExcelTemplate() {
    return downloadBlobWithError('/expenses/import/template', {}, 'Expense_Import_Template.xlsx');
  },

  async downloadCsvTemplate() {
    return downloadBlobWithError('/expenses/import/template.csv', {}, 'Expense_Import_Template.csv', 'text/csv');
  },

  async validateImport(formData) {
    const res = await api.post('/expenses/import/validate', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return res.data;
  },

  async confirmImport(payload) {
    const res = await api.post('/expenses/import/confirm', payload);
    return res.data;
  },

  async getImportHistory(params = {}) {
    const res = await api.get('/expenses/import/history', { params });
    return res.data;
  },

  async getImportBatchDetails(batchId) {
    const res = await api.get(`/expenses/import/history/${batchId}`);
    return res.data;
  },

  async exportExpensesExcel(params = {}) {
    const timestamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return downloadBlobWithError('/expenses/export/excel', params, `Expense_Records_${timestamp}.xlsx`);
  },

  async exportExpensesCSV(params = {}) {
    const timestamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return downloadBlobWithError('/expenses/export/csv', params, `Expense_Records_${timestamp}.csv`, 'text/csv');
  }
};
