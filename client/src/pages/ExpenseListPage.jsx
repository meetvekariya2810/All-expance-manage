import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { expenseService } from '../services/expenseService';
import { categoryService } from '../services/categoryService';
import { reportService } from '../services/reportService';
import { formatINR, formatDate, PAYMENT_METHODS, DATE_PRESETS, SORT_OPTIONS } from '../utils/constants';
import ExpenseDetailsModal from '../components/ExpenseDetailsModal';
import ReceiptModal from '../components/ReceiptModal';
import ImportExcelModal from '../components/ImportExcelModal';

export default function ExpenseListPage() {
  const { isAdmin, user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Filter states
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(() => searchParams.get('search') || '');
  const [category, setCategory] = useState(() => searchParams.get('category') || 'all');
  const [paymentMethod, setPaymentMethod] = useState('all');
  const [person, setPerson] = useState('all');
  const [datePreset, setDatePreset] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [sortValue, setSortValue] = useState('date_desc');

  // Pagination & data states
  const [page, setPage] = useState(1);
  const [limit] = useState(15);
  const [expenses, setExpenses] = useState([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [matchingTotal, setMatchingTotal] = useState(0);
  const [categories, setCategories] = useState([]);
  const [rentCount, setRentCount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Selection states for bulk actions
  const [selectedIds, setSelectedIds] = useState([]);
  const [deletingId, setDeletingId] = useState(null);

  // Modals
  const [activeExpenseDetails, setActiveExpenseDetails] = useState(null);
  const [activeReceiptUrl, setActiveReceiptUrl] = useState(null);
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Debounce search timer & AbortController refs
  const searchTimeoutRef = useRef(null);
  const abortRef = useRef(null);

  // Calculate preset dates
  const applyPreset = useCallback((preset) => {
    setDatePreset(preset);
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    if (preset === 'today') {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === 'yesterday') {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = yesterday.toISOString().slice(0, 10);
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === 'this_week') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(now.setDate(diff));
      setStartDate(monday.toISOString().slice(0, 10));
      setEndDate(new Date().toISOString().slice(0, 10));
    } else if (preset === 'this_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
      setStartDate(firstDay);
      setEndDate(todayStr);
    } else if (preset === 'last_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 10);
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0).toISOString().slice(0, 10);
      setStartDate(firstDay);
      setEndDate(lastDay);
    } else if (preset === 'this_year') {
      const firstDay = `${now.getFullYear()}-01-01`;
      setStartDate(firstDay);
      setEndDate(todayStr);
    } else {
      setStartDate('');
      setEndDate('');
    }
    setPage(1);
  }, []);

  // Sync URL query parameters (e.g. Quick Search navigation & Back/Forward) (S06)
  useEffect(() => {
    const urlSearch = searchParams.get('search') || '';
    const urlCategory = searchParams.get('category') || 'all';
    setSearch(urlSearch);
    setDebouncedSearch(urlSearch);
    setCategory(urlCategory);
    setPage(1);
  }, [searchParams]);

  // Load available categories & live rent count
  useEffect(() => {
    const controller = new AbortController();
    const fetchInit = async () => {
      try {
        const [catRes, rentRes] = await Promise.all([
          categoryService.getCategories(),
          expenseService.getRentHistory({}, { signal: controller.signal }).catch(() => null)
        ]);
        if (controller.signal.aborted) return;
        if (catRes.success && catRes.categories) {
          setCategories(catRes.categories);
        }
        if (rentRes && rentRes.success) {
          setRentCount(rentRes.totalCount ?? (rentRes.rents ? rentRes.rents.length : 0));
        }
      } catch (err) {
        if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
          console.warn('Failed to load categories:', err);
        }
      }
    };
    fetchInit();
    return () => controller.abort();
  }, []);

  // Fetch expense list
  const fetchExpenses = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    try {
      const sortMap = {
        date_desc: { sortBy: 'expense_date', sortOrder: 'desc' },
        date_asc: { sortBy: 'expense_date', sortOrder: 'asc' },
        amount_desc: { sortBy: 'amount', sortOrder: 'desc' },
        amount_asc: { sortBy: 'amount', sortOrder: 'asc' },
        title_asc: { sortBy: 'title', sortOrder: 'asc' },
        category_asc: { sortBy: 'category', sortOrder: 'asc' }
      };
      const { sortBy, sortOrder } = sortMap[sortValue] || sortMap.date_desc;

      const params = {
        page,
        limit,
        sortBy,
        sortOrder,
        search: debouncedSearch.trim() || undefined,
        category: category !== 'all' ? category : undefined,
        payment_method: paymentMethod !== 'all' ? paymentMethod : undefined,
        person: isAdmin && person !== 'all' ? person : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        minAmount: minAmount || undefined,
        maxAmount: maxAmount || undefined
      };

      const res = await expenseService.getExpenses(params, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (res.success) {
        setExpenses(res.expenses || []);
        setTotalRecords(res.total || 0);
        setTotalPages(res.totalPages || 1);
        setMatchingTotal(res.sum || 0);
      } else {
        setError(res.message || 'Failed to load expense records.');
      }
    } catch (err) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED' || controller.signal.aborted) {
        return;
      }
      const msg = err?.response?.data?.message || err?.message || 'Error loading expense data.';
      console.error('Error fetching expenses:', err);
      setError(msg);
      showToast(msg, 'error');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [page, limit, sortValue, debouncedSearch, category, paymentMethod, person, startDate, endDate, minAmount, maxAmount, isAdmin, showToast]);

  useEffect(() => {
    fetchExpenses();

    const handleRefresh = () => fetchExpenses();
    window.addEventListener('app:refresh', handleRefresh);
    return () => {
      if (abortRef.current) abortRef.current.abort();
      window.removeEventListener('app:refresh', handleRefresh);
    };
  }, [fetchExpenses]);

  // Debounced search input handler (B02: accepts string directly & resets page to 1)
  const handleSearchChange = (val) => {
    setSearch(val);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => {
      setDebouncedSearch(val);
      setPage(1);
    }, 300);
  };

  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, []);

  // Reset all filters
  const handleResetFilters = () => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    setSearch('');
    setDebouncedSearch('');
    setCategory('all');
    setPaymentMethod('all');
    setPerson('all');
    setMinAmount('');
    setMaxAmount('');
    setSortValue('date_desc');
    applyPreset('all');
    setSelectedIds([]);
    if (searchParams.toString()) {
      setSearchParams({});
    }
  };

  // Bulk selection toggles
  const toggleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedIds(expenses.map(exp => exp.id || exp._id));
    } else {
      setSelectedIds([]);
    }
  };

  const getUserBadgeColor = (userName) => {
    if (!userName) return 'badge bg-secondary text-white';
    const name = userName.toLowerCase();
    if (name.includes('bhavik') || name.includes('admin')) return 'badge bg-primary text-white';
    if (name.includes('meet')) return 'badge bg-success text-white';
    if (name.includes('harsh')) return 'badge bg-warning text-dark';
    return 'badge bg-secondary text-white';
  };

  const toggleSelectOne = (id) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  // Single Delete
  const handleDelete = async (exp) => {
    const id = exp._id || exp.id;
    if (!id) return;
    const confirmMsg = `Delete Expense?\n\nThis action permanently deletes "${exp.title}" (₹${(parseFloat(exp.amount) || 0).toLocaleString('en-IN')}) from the database.\nIt cannot be recovered.\n\nClick OK to confirm permanent deletion.`;
    if (!window.confirm(confirmMsg)) return;

    try {
      setDeletingId(id);
      const res = await expenseService.deleteExpense(id);
      showToast(res?.message || 'Expense permanently deleted.', 'success');
      setActiveExpenseDetails(null);
      await fetchExpenses();
    } catch (err) {
      showToast(err?.response?.data?.message || 'Failed to delete expense. Please try again.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  // Bulk Delete
  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const confirmMsg = `Delete ${selectedIds.length} Expense Record(s)?\n\nThis action permanently deletes these ${selectedIds.length} records from the database.\nIt cannot be recovered.\n\nClick OK to confirm permanent deletion.`;
    if (!window.confirm(confirmMsg)) return;

    try {
      setDeletingId('bulk');
      const res = await expenseService.bulkDeleteExpenses(selectedIds);
      showToast(res.message || 'Records deleted successfully.', 'success');
      setSelectedIds([]);
      await fetchExpenses();
    } catch (err) {
      showToast(err?.response?.data?.message || 'Error during bulk deletion.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  // Erase All
  const handleEraseAll = async () => {
    const confirmMsg = isAdmin
      ? '⚠️ PERMANENT ERASE: Are you sure you want to permanently delete ALL matching expense records in the database? This cannot be undone!'
      : '⚠️ PERMANENT ERASE: Are you sure you want to permanently delete ALL of your expense records in the database? This cannot be undone!';
    if (!window.confirm(confirmMsg)) return;

    try {
      setDeletingId('erase');
      const res = await expenseService.clearAllExpenses(person);
      showToast(res.message || 'All records cleared.', 'success');
      setSelectedIds([]);
      await fetchExpenses();
    } catch (err) {
      showToast(err?.response?.data?.message || 'Error clearing records.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  // Export handlers
  const handleExport = async (type) => {
    setExportDropdownOpen(false);
    showToast(`Generating ${type.toUpperCase()} statement...`, 'info');
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (category !== 'all') params.category = category;
      if (paymentMethod !== 'all') params.payment_method = paymentMethod;
      if (isAdmin && person !== 'all') params.person = person;
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      await reportService.downloadExport(type, params);
      showToast(`${type.toUpperCase()} statement downloaded!`, 'success');
    } catch (err) {
      showToast('Export failed. ' + (err.message || ''), 'error');
    }
  };

  return (
    <div className="view-container active">
      {/* Title box */}
      <div className="page-title-box">
        <div>
          <h3>Expense Records List</h3>
          <p>Filter, search, view receipts, and manage all financial transactions</p>
        </div>
        <div className="d-flex gap-2 align-items-center flex-wrap">
          {selectedIds.length > 0 && (
            <button
              type="button"
              className="btn btn-danger-custom"
              onClick={handleBulkDelete}
              disabled={deletingId !== null}
            >
              <i className="fa-solid fa-trash me-1"></i>
              {deletingId === 'bulk' ? 'Deleting...' : `Bulk Delete (${selectedIds.length})`}
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline-danger"
            onClick={handleEraseAll}
            disabled={deletingId !== null}
          >
            <i className="fa-solid fa-broom me-1"></i>
            {deletingId === 'erase' ? 'Erasing...' : 'Erase All'}
          </button>
          <button
            type="button"
            className="btn btn-outline-warning"
            onClick={() => navigate('/rent-history')}
            title="View All Rent History & Ledger"
          >
            <i className="fa-solid fa-house-chimney-user me-1"></i>
            {rentCount !== null ? `Rent History (${rentCount})` : 'Rent History'}
          </button>
          <button
            className="btn btn-outline-success"
            onClick={() => navigate('/bulk-import-export')}
            title="Bulk Data Import & Export"
          >
            <i className="fa-solid fa-file-excel me-1"></i> Bulk Import / Export
          </button>
          <button className="btn btn-primary-custom" onClick={() => navigate('/expenses/new')}>
            <i className="fa-solid fa-plus me-1"></i> Add Expense
          </button>
        </div>
      </div>

      {/* Multi-filter bar Card */}
      <div className="glass-card p-3 mb-4">
        <div className="row g-2 align-items-center">
          {/* Search box */}
          <div className="col-12 col-md-3">
            <div className="input-group">
              <span className="input-group-text bg-transparent border-end-0">
                <i className="fa-solid fa-magnifying-glass text-muted"></i>
              </span>
              <label htmlFor="expenseSearchInput" className="visually-hidden">Search Expenses</label>
              <input
                id="expenseSearchInput"
                name="expenseSearch"
                type="text"
                className="form-control border-start-0 ps-0"
                placeholder="Search ID, title, vendor..."
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  aria-label="Clear expense search"
                  onClick={() => {
                    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
                    setSearch('');
                    setDebouncedSearch('');
                    setPage(1);
                  }}
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              )}
            </div>
          </div>

          {/* Category filter */}
          <div className="col-6 col-md-2">
            <label htmlFor="expenseCategoryFilter" className="visually-hidden">Filter by Category</label>
            <select
              id="expenseCategoryFilter"
              name="category"
              aria-label="Filter by Category"
              className="form-select"
              value={category}
              onChange={(e) => { setCategory(e.target.value); setPage(1); }}
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id || c._id} value={c.category_name}>
                  {c.category_name}
                </option>
              ))}
            </select>
          </div>

          {/* Payment filter */}
          <div className="col-6 col-md-2">
            <label htmlFor="expensePaymentFilter" className="visually-hidden">Filter by Payment Method</label>
            <select
              id="expensePaymentFilter"
              name="paymentMethod"
              aria-label="Filter by Payment Method"
              className="form-select"
              value={paymentMethod}
              onChange={(e) => { setPaymentMethod(e.target.value); setPage(1); }}
            >
              <option value="all">All Payments</option>
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>{pm}</option>
              ))}
            </select>
          </div>

          {/* Person filter (admin-only) */}
          {isAdmin && (
            <div className="col-6 col-md-2">
              <label htmlFor="expenseMemberFilter" className="visually-hidden">Filter by Member</label>
              <select
                id="expenseMemberFilter"
                name="person"
                aria-label="Filter by Member"
                className="form-select"
                value={person}
                onChange={(e) => { setPerson(e.target.value); setPage(1); }}
              >
                <option value="all">All Members</option>
                <option value="bhavik">Bhavik Bhai</option>
                <option value="meet">Meet</option>
                <option value="harsh">Harsh</option>
              </select>
            </div>
          )}

          {/* Date Preset */}
          <div className="col-6 col-md-3">
            <label htmlFor="expenseDatePreset" className="visually-hidden">Date Preset</label>
            <select
              id="expenseDatePreset"
              name="datePreset"
              aria-label="Date Preset"
              className="form-select"
              value={datePreset}
              onChange={(e) => applyPreset(e.target.value)}
            >
              {DATE_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
          </div>

          {/* Custom Date Range */}
          <div className="col-6 col-md-2">
            <label htmlFor="expenseStartDate" className="visually-hidden">Start Date</label>
            <input
              id="expenseStartDate"
              name="startDate"
              type="date"
              className="form-control"
              title="Start Date"
              aria-label="Start Date"
              value={startDate}
              onChange={(e) => { setStartDate(e.target.value); setDatePreset('custom'); setPage(1); }}
            />
          </div>
          <div className="col-6 col-md-2">
            <label htmlFor="expenseEndDate" className="visually-hidden">End Date</label>
            <input
              id="expenseEndDate"
              name="endDate"
              type="date"
              className="form-control"
              title="End Date"
              aria-label="End Date"
              value={endDate}
              onChange={(e) => { setEndDate(e.target.value); setDatePreset('custom'); setPage(1); }}
            />
          </div>

          {/* Sort By Dropdown */}
          <div className="col-6 col-md-2">
            <label htmlFor="expenseSortBy" className="visually-hidden">Sort By</label>
            <select
              id="expenseSortBy"
              name="sortValue"
              aria-label="Sort Expenses"
              className="form-select"
              value={sortValue}
              onChange={(e) => { setSortValue(e.target.value); setPage(1); }}
            >
              {SORT_OPTIONS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>

          {/* Reset & Export Actions */}
          <div className="col-12 col-md-4 ms-auto d-flex gap-2 justify-content-end position-relative">
            <button
              className="btn btn-secondary-custom flex-grow-1 flex-md-grow-0"
              onClick={handleResetFilters}
            >
              <i className="fa-solid fa-arrow-rotate-left me-1"></i> Reset
            </button>

            <div className="dropdown position-relative">
              <button
                className="btn btn-secondary-custom dropdown-toggle"
                type="button"
                onClick={() => setExportDropdownOpen(prev => !prev)}
              >
                <i className="fa-solid fa-file-export me-1"></i> Export
              </button>

              {exportDropdownOpen && (
                <>
                  <div
                    className="position-fixed top-0 start-0 w-100 h-100"
                    style={{ zIndex: 1000 }}
                    onClick={() => setExportDropdownOpen(false)}
                  />
                  <ul
                    className="dropdown-menu dropdown-menu-end glass-card border-0 shadow show position-absolute end-0 mt-2"
                    style={{ zIndex: 1001, minWidth: '200px' }}
                  >
                    <li>
                      <button
                        className="dropdown-item d-flex align-items-center gap-2"
                        onClick={() => handleExport('pdf')}
                      >
                        <i className="fa-solid fa-file-pdf text-danger"></i> PDF Statement
                      </button>
                    </li>
                    <li>
                      <button
                        className="dropdown-item d-flex align-items-center gap-2"
                        onClick={() => handleExport('excel')}
                      >
                        <i className="fa-solid fa-file-excel text-success"></i> Excel Spreadsheet (.xlsx)
                      </button>
                    </li>
                    <li>
                      <button
                        className="dropdown-item d-flex align-items-center gap-2"
                        onClick={() => handleExport('csv')}
                      >
                        <i className="fa-solid fa-file-csv text-primary"></i> CSV Spreadsheet (.csv)
                      </button>
                    </li>
                  </ul>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Error Alert with Retry (B01) */}
      {error && (
        <div className="alert alert-danger glass-card d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3" role="alert">
          <div className="d-flex align-items-center gap-2">
            <i className="fa-solid fa-triangle-exclamation fs-5"></i>
            <span><strong>Error loading expenses: </strong>{error}</span>
          </div>
          <button type="button" className="btn btn-sm btn-danger" onClick={fetchExpenses}>
            <i className="fa-solid fa-rotate-right me-1"></i> Retry
          </button>
        </div>
      )}

      {/* Status Bar (B07: Page Total sums visible rows; Matching Total shows all matching rows) */}
      <div className="d-flex align-items-center justify-content-between mb-3 px-1 text-muted small flex-wrap gap-2">
        <span className="fw-semibold">
          {loading
            ? 'Loading records...'
            : error
            ? 'Unable to display records.'
            : `Showing ${expenses.length} of ${totalRecords} matching records`}
        </span>
        {!loading && !error && (
          <div className="d-flex align-items-center gap-3 flex-wrap">
            <span className="fw-bold text-primary">
              Page Total: {formatINR(expenses.reduce((acc, exp) => acc + (parseFloat(exp.amount) || 0), 0))}
            </span>
            <span className="fw-semibold text-muted">
              Total of Matching Expenses: {formatINR(matchingTotal)}
            </span>
          </div>
        )}
      </div>

      {/* Expense Table Container */}
      <div className="glass-card p-3 p-md-4">
        <div className="table-glass-container">
          <table className="table-custom">
            <thead>
              <tr>
                <th style={{ width: '40px' }}>
                  <input
                    type="checkbox"
                    className="form-check-input"
                    checked={expenses.length > 0 && selectedIds.length === expenses.length}
                    onChange={toggleSelectAll}
                    aria-label="Select all expenses"
                  />
                </th>
                <th>ID</th>
                <th>Date & Time</th>
                <th>Title & Vendor</th>
                <th>Member</th>
                <th>Category</th>
                <th className="text-end">Amount</th>
                <th>Payment</th>
                <th className="text-center">Receipt</th>
                <th className="text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="10" className="text-center py-5 text-muted">
                    <div className="spinner-border spinner-border-sm text-primary me-2"></div>
                    Retrieving records...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan="10" className="text-center py-5">
                    <p className="text-danger fw-semibold mb-2">{error}</p>
                    <button type="button" className="btn btn-sm btn-primary-custom" onClick={fetchExpenses}>
                      <i className="fa-solid fa-rotate-right me-1"></i> Retry Loading Expenses
                    </button>
                  </td>
                </tr>
              ) : expenses.length > 0 ? (
                expenses.map((item) => {
                  const expId = item.id || item._id;
                  const isChecked = selectedIds.includes(expId);
                  return (
                    <tr key={expId} className={isChecked ? 'table-active' : ''}>
                      <td>
                        <input
                          type="checkbox"
                          className="form-check-input"
                          aria-label={`Select expense ${item.title || expId}`}
                          checked={isChecked}
                          onChange={() => toggleSelectOne(expId)}
                        />
                      </td>
                      <td>
                        <span className="badge bg-light text-dark border font-monospace">
                          {item.expense_id || expId}
                        </span>
                      </td>
                      <td>
                        <div>{formatDate(item.expense_date)}</div>
                        <small className="text-muted">{item.expense_time || '12:00'}</small>
                      </td>
                      <td>
                        <div className="d-flex align-items-center gap-1 flex-wrap">
                          {item.transaction_type === 'Credit' ? (
                            <span className="badge bg-success-subtle text-success border border-success-subtle px-1 py-0" style={{ fontSize: '0.68rem', fontWeight: '600' }}>Credit</span>
                          ) : item.transaction_type === 'Debit' ? (
                            <span className="badge bg-danger-subtle text-danger border border-danger-subtle px-1 py-0" style={{ fontSize: '0.68rem', fontWeight: '600' }}>Debit</span>
                          ) : null}
                          <span className="fw-bold">{item.title}</span>
                        </div>
                        {item.vendor && (
                          <small className="text-muted">
                            <i className="fa-solid fa-store me-1"></i>
                            {item.vendor}
                          </small>
                        )}
                      </td>
                      <td>
                        <span className={getUserBadgeColor(item.user_name)}>
                          {item.user_name || 'Member'}
                        </span>
                      </td>
                      <td>
                        <span className="badge bg-primary-subtle text-primary">
                          {item.category}
                        </span>
                      </td>
                      <td className={`text-end fw-bold ${item.transaction_type === 'Credit' ? 'text-success' : 'text-primary'}`}>
                        {item.transaction_type === 'Credit' ? `+${formatINR(item.amount)}` : formatINR(item.amount)}
                      </td>
                      <td>
                        <span className="small text-muted">{item.payment_method}</span>
                      </td>
                      <td className="text-center">
                        {item.receipt ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-icon"
                            title="View Receipt"
                            onClick={() => setActiveReceiptUrl(item.receipt)}
                          >
                            <i className="fa-solid fa-paperclip text-primary"></i>
                          </button>
                        ) : (
                          <span className="text-muted small">-</span>
                        )}
                      </td>
                      <td className="text-center">
                        <div className="d-flex justify-content-center gap-1">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary py-1 px-2"
                            title="View Details"
                            onClick={() => setActiveExpenseDetails(item)}
                          >
                            <i className="fa-solid fa-eye"></i>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary py-1 px-2"
                            title="Edit Record"
                            onClick={() => navigate(`/expenses/edit/${expId}`)}
                          >
                            <i className="fa-solid fa-pen"></i>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger py-1 px-2"
                            title="Delete Record"
                            disabled={deletingId === expId}
                            onClick={() => handleDelete(item)}
                          >
                            {deletingId === expId ? (
                              <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                            ) : (
                              <i className="fa-solid fa-trash"></i>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="10" className="text-center py-5 text-muted">
                    No expense records found matching current criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        <div className="d-flex justify-content-between align-items-center mt-4 flex-wrap gap-2">
          <div className="text-muted small">
            Showing page <span className="fw-bold">{page}</span> of {totalPages} ({totalRecords} items)
          </div>
          <ul className="pagination mb-0">
            <li className={`page-item ${page <= 1 ? 'disabled' : ''}`}>
              <button
                className="page-link"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page <= 1}
              >
                Previous
              </button>
            </li>
            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              let pageNum = i + 1;
              if (totalPages > 5 && page > 3) {
                pageNum = page - 2 + i;
                if (pageNum > totalPages) pageNum = totalPages - 4 + i;
              }
              return (
                <li key={pageNum} className={`page-item ${page === pageNum ? 'active' : ''}`}>
                  <button className="page-link" onClick={() => setPage(pageNum)}>
                    {pageNum}
                  </button>
                </li>
              );
            })}
            <li className={`page-item ${page >= totalPages ? 'disabled' : ''}`}>
              <button
                className="page-link"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
              >
                Next
              </button>
            </li>
          </ul>
        </div>
      </div>

      {/* Modals */}
      <ExpenseDetailsModal
        expense={activeExpenseDetails}
        onClose={() => setActiveExpenseDetails(null)}
        onViewReceipt={(url) => setActiveReceiptUrl(url)}
        onEdit={(exp) => navigate(`/expenses/edit/${exp.id || exp._id}`)}
        onDelete={(exp) => handleDelete(exp)}
      />

      <ReceiptModal
        receiptUrl={activeReceiptUrl}
        onClose={() => setActiveReceiptUrl(null)}
      />

      {importModalOpen && (
        <ImportExcelModal
          onClose={() => setImportModalOpen(false)}
          onSuccess={() => fetchExpenses()}
          currentUser={user}
        />
      )}
    </div>
  );
}
