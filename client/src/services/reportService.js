import api from './api';
import { extractApiErrorMessage } from '../utils/constants';

export const reportService = {
  async getSummaryMetrics(params = {}, options = {}) {
    const res = await api.get('/reports/metrics', { params, signal: options.signal });
    return res.data;
  },

  async downloadExport(type, params = {}) {
    try {
      const res = await api.get(`/reports/export/${type}`, {
        params,
        responseType: 'blob'
      });

      const extensionMap = { pdf: 'pdf', excel: 'xlsx', csv: 'csv' };
      const ext = extensionMap[type] || type;
      const prefix = params?.entity === 'funds' ? 'Funds_Statement_' : (params?.entity === 'settlements' ? 'Settlements_Statement_' : 'Expense_Statement_');
      const defaultFilename = `${prefix}${Date.now()}.${ext}`;

      const disposition = res.headers['content-disposition'];
      let filename = defaultFilename;
      if (disposition && disposition.includes('filename=')) {
        const match = disposition.match(/filename="?([^";]+)"?/);
        if (match && match[1]) filename = match[1];
      }

      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      return filename;
    } catch (err) {
      const msg = await extractApiErrorMessage(err, `Failed to export ${type.toUpperCase()}.`);
      throw new Error(msg);
    }
  }
};
