import React, { useState, useEffect, useCallback, useRef } from 'react';
import { expenseService } from '../services/expenseService';
import { fundService } from '../services/fundService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatINR, formatDate, escapeCsvField } from '../utils/constants';
import RentEntryModal from '../components/RentEntryModal';

export default function RentHistoryPage() {
  const { user, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [rents, setRents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [totalAmount, setTotalAmount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [breakdown, setBreakdown] = useState({
    sangram: { count: 0, total: 0 },
    aditya: { count: 0, total: 0 },
    office: { count: 0, total: 0 },
    jignesh: { count: 0, total: 0 },
    lakkad: { count: 0, total: 0 },
    other: { count: 0, total: 0 }
  });

  // Filters & search
  const [searchTerm, setSearchTerm] = useState('');
  const [rentTypeFilter, setRentTypeFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [personFilter, setPersonFilter] = useState(isAdmin ? 'harsh' : 'all');

  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRent, setEditingRent] = useState(null);
  const abortRef = useRef(null);

  const buildFilterParams = useCallback(() => {
    const params = {};
    if (searchTerm.trim()) params.search = searchTerm.trim();
    if (rentTypeFilter !== 'all') params.rent_type = rentTypeFilter;
    if (startDate) params.startDate = startDate;
    if (endDate) params.endDate = endDate;
    if (isAdmin && personFilter !== 'all') params.person = personFilter;
    return params;
  }, [searchTerm, rentTypeFilter, startDate, endDate, personFilter, isAdmin]);

  const fetchRentHistory = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    try {
      const params = buildFilterParams();
      const data = await expenseService.getRentHistory(params, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (data.success) {
        setRents(data.rents || []);
        setTotalAmount(data.totalAmount || 0);
        setTotalCount(data.totalCount || 0);
        if (data.breakdown) setBreakdown(data.breakdown);
      } else {
        setError(data.message || 'Failed to load rent history.');
      }
    } catch (err) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED' || controller.signal.aborted) {
        return;
      }
      const msg = err?.response?.data?.message || err?.message || 'Failed to load rent history.';
      console.error('Error fetching rent history:', err);
      setError(msg);
      showToast(msg, 'error');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [buildFilterParams, showToast]);

  useEffect(() => {
    fetchRentHistory();

    const handleRefresh = () => fetchRentHistory();
    window.addEventListener('app:refresh', handleRefresh);
    return () => {
      if (abortRef.current) abortRef.current.abort();
      window.removeEventListener('app:refresh', handleRefresh);
    };
  }, [fetchRentHistory]);

  const handleSyncAll = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await expenseService.generateHarshRent();
      showToast(res.message || 'Verified all rent credit entries in Funds / Money In.', 'success');
      window.dispatchEvent(new Event('app:refresh'));
      await fetchRentHistory();
    } catch (err) {
      showToast(err.response?.data?.message || 'Sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleDeleteRent = async (rent) => {
    const id = rent._id || rent.id || rent.fund_id;
    if (deletingId) return;
    const confirmMsg = `Delete Rent Credit "${rent.fund_id || rent.expense_id}"?\n\nParty: ${rent.person_name || rent.title}\nAmount: +₹${(parseFloat(rent.amount) || 0).toLocaleString('en-IN')}\nDate: ${rent.fund_date || rent.expense_date}\n\nThis removes the entry from Funds / Money In. Click OK to confirm.`;
    if (!window.confirm(confirmMsg)) return;

    setDeletingId(id);
    try {
      const res = await fundService.deleteFund(id);
      showToast(res?.message || 'Rent fund entry deleted.', 'success');
      window.dispatchEvent(new Event('app:refresh'));
      await fetchRentHistory();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to delete rent entry.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const exportRentCSV = () => {
    if (!rents.length) {
      showToast('No rent records to export.', 'info');
      return;
    }
    const headers = ['Entry ID', 'Date', 'Rent Type', 'Title', 'Vendor / Landlord', 'Amount (INR)', 'Payment Method', 'Notes'];
    const rows = rents.map(r => [
      escapeCsvField(r.expense_id || ''),
      escapeCsvField(r.expense_date || ''),
      escapeCsvField(r.rent_type || ''),
      escapeCsvField(r.title || ''),
      escapeCsvField(r.vendor || ''),
      (parseFloat(r.amount) || 0).toFixed(2),
      escapeCsvField(r.payment_method || ''),
      escapeCsvField(r.notes || '')
    ]);

    const csvBody = '\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\r\n');
    const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Harsh_Rent_History_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
    showToast('Rent history exported to CSV.', 'success');
  };

  const handleExportExcel = async () => {
    try {
      showToast('Generating Master Rent Excel Workbook...', 'info');
      await expenseService.exportRentExcel(buildFilterParams());
      showToast('Rent History Excel workbook downloaded successfully!', 'success');
    } catch (err) {
      showToast('Failed to download Excel file: ' + err.message, 'error');
    }
  };

  const getRentTypeBadgeClass = (rent) => {
    const text = `${rent.rent_type || ''} ${rent.title || ''}`.toLowerCase();
    if (text.includes('sangram')) return 'bg-primary text-white';
    if (text.includes('aditya')) return 'bg-info text-dark';
    if (text.includes('jignesh')) return 'bg-warning text-dark';
    if (text.includes('lakkad')) return 'bg-purple text-white';
    return 'bg-secondary text-white';
  };

  return (
    <div className="container-fluid px-3 px-md-4 py-4">
      {/* Page Title & Actions */}
      <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3 mb-4">
        <div>
          <div className="d-flex align-items-center gap-2">
            <h3 className="fw-bold mb-0" style={{ color: 'var(--text-main, #0f172a)' }}>Rent History & Ledger</h3>
            <span className="badge bg-success px-2 py-1" style={{ fontSize: '0.75rem' }}>
              Money In / Funds
            </span>
          </div>
          <p className="text-muted small mb-0 mt-1">
            Audit ledger of all incoming rent credits (Funds / Money In) — tracked separately from Expenses
          </p>
        </div>

        <div className="d-flex align-items-center gap-2 flex-wrap">
          <button
            className="btn btn-primary d-flex align-items-center gap-2 px-3 py-2 rounded-3 shadow-sm"
            onClick={() => { setEditingRent(null); setIsModalOpen(true); }}
            style={{ background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)', border: 'none' }}
          >
            <i className="fa-solid fa-circle-plus"></i>
            <span className="fw-semibold">Generate / Add Rent Entry</span>
          </button>

          <button
            type="button"
            className="btn btn-outline-info d-flex align-items-center gap-2 px-3 py-2 rounded-3"
            onClick={handleSyncAll}
            disabled={syncing}
            title="Verify historical rent records in Funds / Money In"
          >
            {syncing ? (
              <span className="spinner-border spinner-border-sm" role="status" />
            ) : (
              <i className="fa-solid fa-arrows-rotate"></i>
            )}
            <span>{syncing ? 'Syncing...' : 'Sync Rent Entries'}</span>
          </button>

          <button
            type="button"
            className="btn btn-outline-success d-flex align-items-center gap-2 px-3 py-2 rounded-3 shadow-sm"
            onClick={handleExportExcel}
            title="Download multi-sheet Excel workbook with summary, stream breakdowns, and audit ledger"
          >
            <i className="fa-solid fa-file-excel text-success"></i>
            <span className="fw-semibold">Export Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary-custom d-flex align-items-center gap-2 px-3 py-2 rounded-3"
            onClick={exportRentCSV}
          >
            <i className="fa-solid fa-file-csv text-primary"></i>
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Error Alert with Retry */}
      {error && (
        <div className="alert alert-danger glass-card d-flex align-items-center justify-content-between flex-wrap gap-2 mb-4" role="alert">
          <div className="d-flex align-items-center gap-2">
            <i className="fa-solid fa-triangle-exclamation fs-5"></i>
            <span><strong>Error loading rent history: </strong>{error}</span>
          </div>
          <button type="button" className="btn btn-sm btn-danger" onClick={fetchRentHistory}>
            <i className="fa-solid fa-rotate-right me-1"></i> Retry
          </button>
        </div>
      )}

      {/* KPI Cards Grid (Even responsive layout without flex-row .stat-card clipping) */}
      <div className="row g-3 mb-4">
        {/* Total Rent Received */}
        <div className="col-12 col-sm-6 col-lg-4">
          <div className="glass-card p-3 rounded-4 h-100" style={{ borderLeft: '4px solid #10b981' }}>
            <div className="d-flex align-items-center justify-content-between mb-2">
              <span className="text-muted small fw-semibold text-uppercase">Total Rent Received</span>
              <div className="stat-icon primary p-2 rounded-3">
                <i className="fa-solid fa-house-chimney-user text-success fs-5"></i>
              </div>
            </div>
            <h4 className="fw-bold mb-1 text-success">
              {loading && !rents.length ? '...' : `+${formatINR(totalAmount)}`}
            </h4>
            <div className="small text-muted d-flex align-items-center gap-1 flex-wrap">
              <span className="badge bg-success-subtle text-success fw-bold">{loading && !rents.length ? '...' : `${totalCount} credits`}</span>
              <span>in Funds / Money In</span>
            </div>
          </div>
        </div>

        {/* Sangram Transport Rent */}
        <div className="col-12 col-sm-6 col-lg-4">
          <div className="glass-card p-3 rounded-4 h-100" style={{ borderLeft: '4px solid #0284c7' }}>
            <div className="d-flex align-items-center justify-content-between mb-2">
              <span className="text-muted small fw-semibold text-uppercase">Sangram Transport</span>
              <div className="stat-icon p-2 rounded-3" style={{ background: 'rgba(2, 132, 199, 0.15)' }}>
                <i className="fa-solid fa-truck text-info fs-5"></i>
              </div>
            </div>
            <h4 className="fw-bold mb-1 text-info">{loading && !rents.length ? '...' : formatINR(breakdown.sangram?.total || 0)}</h4>
            <div className="small text-muted d-flex align-items-center gap-1 flex-wrap">
              <span className="badge bg-info-subtle text-info fw-bold">{breakdown.sangram?.count || 0} entries</span>
              <span>Transport Rent</span>
            </div>
          </div>
        </div>

        {/* Aditya Trans Solutions */}
        <div className="col-12 col-sm-6 col-lg-4">
          <div className="glass-card p-3 rounded-4 h-100" style={{ borderLeft: '4px solid #06b6d4' }}>
            <div className="d-flex align-items-center justify-content-between mb-2">
              <span className="text-muted small fw-semibold text-uppercase">Aditya Trans</span>
              <div className="stat-icon p-2 rounded-3" style={{ background: 'rgba(6, 182, 212, 0.15)' }}>
                <i className="fa-solid fa-building text-cyan fs-5" style={{ color: '#06b6d4' }}></i>
              </div>
            </div>
            <h4 className="fw-bold mb-1" style={{ color: '#06b6d4' }}>{loading && !rents.length ? '...' : formatINR(breakdown.aditya?.total || 0)}</h4>
            <div className="small text-muted d-flex align-items-center gap-1 flex-wrap">
              <span className="badge bg-cyan-subtle fw-bold" style={{ color: '#06b6d4', background: 'rgba(6, 182, 212, 0.2)' }}>
                {breakdown.aditya?.count || 0} entries
              </span>
              <span>Office Rent</span>
            </div>
          </div>
        </div>

        {/* Office Rent (General) */}
        <div className="col-12 col-sm-6 col-lg-6">
          <div className="glass-card p-3 rounded-4 h-100" style={{ borderLeft: '4px solid #8b5cf6' }}>
            <div className="d-flex align-items-center justify-content-between mb-2">
              <span className="text-muted small fw-semibold text-uppercase">Office Rent</span>
              <div className="stat-icon p-2 rounded-3" style={{ background: 'rgba(139, 92, 246, 0.15)' }}>
                <i className="fa-solid fa-briefcase text-purple fs-5" style={{ color: '#a78bfa' }}></i>
              </div>
            </div>
            <h4 className="fw-bold mb-1" style={{ color: '#a78bfa' }}>{loading && !rents.length ? '...' : formatINR(breakdown.office?.total || 0)}</h4>
            <div className="small text-muted d-flex align-items-center gap-1 flex-wrap">
              <span className="badge fw-bold" style={{ color: '#a78bfa', background: 'rgba(139, 92, 246, 0.2)' }}>
                {breakdown.office?.count || 0} entries
              </span>
              <span>Reimbursements</span>
            </div>
          </div>
        </div>

        {/* Jigneshbhai & Lakkad */}
        <div className="col-12 col-sm-12 col-lg-6">
          <div className="glass-card p-3 rounded-4 h-100" style={{ borderLeft: '4px solid #f59e0b' }}>
            <div className="d-flex align-items-center justify-content-between mb-2">
              <span className="text-muted small fw-semibold text-uppercase">Jignesh & Lakkad</span>
              <div className="stat-icon p-2 rounded-3" style={{ background: 'rgba(245, 158, 11, 0.15)' }}>
                <i className="fa-solid fa-users text-warning fs-5"></i>
              </div>
            </div>
            <h4 className="fw-bold mb-1 text-warning">
              {loading && !rents.length ? '...' : formatINR((breakdown.jignesh?.total || 0) + (breakdown.lakkad?.total || 0))}
            </h4>
            <div className="small text-muted">
              <span className="badge bg-warning-subtle text-warning fw-bold">
                {(breakdown.jignesh?.count || 0) + (breakdown.lakkad?.count || 0)} entries
              </span>
              <span className="ms-1">Nov, Dec, Jan Rent</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar (Wrapped cleanly across rows) */}
      <div className="glass-card p-3 rounded-4 mb-4">
        <div className="row g-2 align-items-center">
          {/* Quick Rent Type Filter Tabs */}
          <div className="col-12">
            <div className="d-flex gap-2 flex-wrap">
              {[
                { label: 'All Rent', value: 'all', count: totalCount },
                { label: 'Sangram', value: 'sangram', count: breakdown.sangram?.count || 0 },
                { label: 'Aditya', value: 'aditya', count: breakdown.aditya?.count || 0 },
                { label: 'Office', value: 'office', count: breakdown.office?.count || 0 },
                { label: 'Jigneshbhai', value: 'jignesh', count: breakdown.jignesh?.count || 0 },
                { label: 'Lakkad', value: 'lakkad', count: breakdown.lakkad?.count || 0 }
              ].map(tab => (
                <button
                  key={tab.value}
                  type="button"
                  className={`btn btn-sm text-nowrap rounded-3 px-3 py-1 ${rentTypeFilter === tab.value ? 'btn-primary' : 'btn-outline-secondary'}`}
                  onClick={() => setRentTypeFilter(tab.value)}
                  style={{ fontSize: '0.8rem' }}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>
          </div>

          {/* Search box */}
          <div className="col-12 col-md-4">
            <div className="input-group input-group-sm">
              <span className="input-group-text bg-transparent border-end-0">
                <i className="fa-solid fa-magnifying-glass text-muted"></i>
              </span>
              <label htmlFor="rentSearchInput" className="visually-hidden">Search rent records</label>
              <input
                id="rentSearchInput"
                name="rentSearch"
                type="text"
                className="form-control border-start-0"
                placeholder="Search landlord, notes, ID..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          {/* Admin Member Scope Selector (S07) */}
          {isAdmin && (
            <div className="col-12 col-sm-4 col-md-3">
              <label htmlFor="rentMemberFilter" className="visually-hidden">Filter Rent by Member</label>
              <select
                id="rentMemberFilter"
                name="rentPersonFilter"
                aria-label="Filter Rent by Member"
                className="form-select form-select-sm"
                value={personFilter}
                onChange={(e) => setPersonFilter(e.target.value)}
              >
                <option value="all">All Members</option>
                <option value="harsh">Harsh</option>
                <option value="meet">Meet</option>
                <option value="bhavik">Bhavik Bhai</option>
              </select>
            </div>
          )}

          {/* Date Range From */}
          <div className="col-6 col-sm-4 col-md-2">
            <label htmlFor="rentStartDate" className="visually-hidden">Rent Start Date</label>
            <input
              id="rentStartDate"
              name="rentStartDate"
              type="date"
              className="form-control form-control-sm"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="Rent Start Date"
              title="From Date"
            />
          </div>

          {/* Date Range To */}
          <div className="col-6 col-sm-4 col-md-2">
            <label htmlFor="rentEndDate" className="visually-hidden">Rent End Date</label>
            <input
              id="rentEndDate"
              name="rentEndDate"
              type="date"
              className="form-control form-control-sm"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="Rent End Date"
              title="To Date"
            />
          </div>
        </div>
      </div>

      {/* Rent Records Table */}
      <div className="glass-card rounded-4 overflow-hidden shadow-sm">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0" style={{ borderCollapse: 'separate' }}>
            <thead style={{ background: 'rgba(15, 23, 42, 0.7)', color: '#94a3b8', fontSize: '0.8rem', textTransform: 'uppercase' }}>
              <tr>
                <th className="py-3 px-4">Entry ID</th>
                <th className="py-3">Date</th>
                <th className="py-3">Rent Type / Category</th>
                <th className="py-3">Landlord / Vendor</th>
                <th className="py-3">Description & Notes</th>
                <th className="py-3 text-end">Amount</th>
                <th className="py-3 text-center">Payment</th>
                <th className="py-3 px-4 text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="8" className="text-center py-5 text-muted">
                    <div className="spinner-border text-primary spinner-border-sm me-2" role="status" />
                    <span>Loading rent history records...</span>
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan="8" className="text-center py-5">
                    <p className="text-danger fw-semibold mb-2">{error}</p>
                    <button type="button" className="btn btn-sm btn-primary" onClick={fetchRentHistory}>
                      <i className="fa-solid fa-rotate-right me-1"></i> Retry Loading Rent History
                    </button>
                  </td>
                </tr>
              ) : rents.length === 0 ? (
                <tr>
                  <td colSpan="8" className="text-center py-5">
                    <div className="text-muted mb-3">
                      <i className="fa-solid fa-house-chimney-crack fs-1 opacity-50 mb-2"></i>
                      <p className="mb-1 fw-semibold">No rent records found</p>
                      <small>Try clearing your filters or click "Sync Rent Entries" to verify historical rent data.</small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary rounded-3"
                      onClick={handleSyncAll}
                      disabled={syncing}
                    >
                      <i className="fa-solid fa-arrows-rotate me-1"></i> Sync Rent Entries
                    </button>
                  </td>
                </tr>
              ) : (
                rents.map((rent) => (
                  <tr key={rent._id || rent.id || rent.expense_id}>
                    <td className="py-3 px-4">
                      <span className="font-monospace small fw-bold text-primary">
                        {rent.expense_id}
                      </span>
                    </td>
                    <td className="py-3 text-nowrap">
                      <div className="small fw-semibold">{formatDate(rent.expense_date)}</div>
                    </td>
                    <td className="py-3">
                      <span className={`badge px-2 py-1 ${getRentTypeBadgeClass(rent)}`} style={{ fontSize: '0.72rem' }}>
                        {rent.rent_type || 'Office Rent'}
                      </span>
                    </td>
                    <td className="py-3">
                      <div className="fw-semibold small" style={{ color: 'var(--text-main, #0f172a)' }}>{rent.person_name || rent.vendor || 'General'}</div>
                    </td>
                    <td className="py-3" style={{ maxWidth: '320px' }}>
                      <div className="small text-truncate" title={rent.title}>
                        {rent.title}
                      </div>
                      {rent.notes && (
                        <div className="text-muted small text-truncate" style={{ fontSize: '0.74rem' }} title={rent.notes}>
                          {rent.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 text-end text-nowrap">
                      <span className="fw-bold text-success fs-6">
                        {formatINR(rent.amount)}
                      </span>
                    </td>
                    <td className="py-3 text-center">
                      <span className="badge bg-secondary-subtle text-secondary small px-2 py-1">
                        {rent.payment_method || 'UPI'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-end text-nowrap">
                      <button
                        className="btn btn-sm btn-outline-info rounded-circle me-1"
                        style={{ width: '32px', height: '32px', padding: 0 }}
                        onClick={() => { setEditingRent(rent); setIsModalOpen(true); }}
                        title="Edit Rent Entry"
                      >
                        <i className="fa-solid fa-pen-to-square"></i>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger rounded-circle"
                        style={{ width: '32px', height: '32px', padding: 0 }}
                        disabled={deletingId === (rent._id || rent.id || rent.fund_id)}
                        onClick={() => handleDeleteRent(rent)}
                        title="Delete Rent Entry"
                        aria-label={`Delete rent entry ${rent.fund_id || rent.expense_id}`}
                      >
                        <i className="fa-solid fa-trash-can"></i>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rent Entry Modal */}
      <RentEntryModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={fetchRentHistory}
        initialRent={editingRent}
      />
    </div>
  );
}

