export const PAYMENT_METHODS = [
  'UPI',
  'Cash',
  'Credit Card',
  'Debit Card',
  'Net Banking',
  'Other'
];

export const DATE_PRESETS = [
  { value: 'this_month', label: 'This Month' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This Week' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'this_year', label: 'This Year' },
  { value: 'all', label: 'All Time' }
];

export const SORT_OPTIONS = [
  { value: 'date_desc', label: 'Date: Newest', sortBy: 'expense_date', sortOrder: 'desc' },
  { value: 'date_asc', label: 'Date: Oldest', sortBy: 'expense_date', sortOrder: 'asc' },
  { value: 'amount_desc', label: 'Amount: High-Low', sortBy: 'amount', sortOrder: 'desc' },
  { value: 'amount_asc', label: 'Amount: Low-High', sortBy: 'amount', sortOrder: 'asc' },
  { value: 'title_asc', label: 'Title: A-Z', sortBy: 'title', sortOrder: 'asc' },
  { value: 'category_asc', label: 'Category: A-Z', sortBy: 'category', sortOrder: 'asc' }
];

export const formatINR = (num) => {
  const val = parseFloat(num) || 0;
  const absFormatted = Math.abs(val).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionFractionDigits: 2
  });
  return (val < 0 ? '-₹' : '₹') + absFormatted;
};

export const formatDate = (dateStr) => {
  if (!dateStr || dateStr === 'Undated' || dateStr === 'undated') return 'Undated';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (e) {
    return dateStr;
  }
};

export const getDefaultReportMonth = () => {
  try {
    const saved = localStorage.getItem('dashboard_report_month');
    if (saved && /^\d{4}-\d{2}$/.test(saved)) return saved;
  } catch (e) {}
  return new Date().toISOString().slice(0, 7);
};

export const escapeCsvField = (val) => {
  const str = String(val ?? '');
  return `"${str.replace(/"/g, '""')}"`;
};

export const extractApiErrorMessage = async (err, fallback = 'Request failed.') => {
  const raw = err?.response?.data;
  if (raw instanceof Blob) {
    try {
      const text = await raw.text();
      const parsed = JSON.parse(text);
      if (parsed?.message) return parsed.message;
    } catch (e) {
      // Ignore non-JSON blob error body
    }
  }
  return raw?.message || err?.message || fallback;
};
