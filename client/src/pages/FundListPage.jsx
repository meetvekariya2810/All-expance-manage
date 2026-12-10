import React, { useState, useEffect, useCallback, useRef } from 'react';
import { fundService } from '../services/fundService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatINR, formatDate } from '../utils/constants';
import AddFundModal from '../components/AddFundModal';

export default function FundListPage() {
  const { user, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [funds, setFunds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const [totalAmount, setTotalAmount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  // Filters & search
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [personFilter, setPersonFilter] = useState('all');

  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingFund, setEditingFund] = useState(null);
  const abortRef = useRef(null);

  const fetchFunds = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    try {
      const params = { limit: 100 };
      if (searchTerm.trim()) params.search = searchTerm.trim();
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      if (isAdmin && personFilter !== 'all') params.person = personFilter;

      const data = await fundService.getFunds(params, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (data.success) {
        setFunds(data.funds || []);
        setTotalAmount(data.totalAmount || 0);
        setTotalCount(data.totalCount || 0);
      } else {
        setError(data.message || 'Failed to load fund history.');
      }
    } catch (err) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED' || controller.signal.aborted) {
        return;
      }
      const msg = err?.response?.data?.message || err?.message || 'Failed to load fund history.';
      console.error('Error fetching funds:', err);
      setError(msg);
      showToast(msg, 'error');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [searchTerm, startDate, endDate, personFilter, isAdmin, showToast]);

  useEffect(() => {
    fetchFunds();

    const handleRefresh = () => fetchFunds();
    window.addEventListener('app:refresh', handleRefresh);
    return () => {
      if (abortRef.current) abortRef.current.abort();
      window.removeEventListener('app:refresh', handleRefresh);
    };
  }, [fetchFunds]);

  const handleDeleteFund = async (fund) => {
    const id = fund._id || fund.id || fund.fund_id;
    if (deletingId) return;
    const confirmMsg = `Permanently delete Fund "${fund.fund_id}"?\n\nAmount: +₹${(parseFloat(fund.amount) || 0).toLocaleString('en-IN')}\nPerson: ${fund.person_name}\n\nThis deletion is permanent and cannot be recovered.\n\nClick OK to confirm permanent deletion.`;
    if (!window.confirm(confirmMsg)) return;

    setDeletingId(id);
    try {
      const res = await fundService.deleteFund(id);
      showToast(res?.message || 'Fund deleted permanently.', 'success');
      window.dispatchEvent(new Event('app:refresh'));
      await fetchFunds();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to delete fund.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenEdit = (fund) => {
    setEditingFund(fund);
    setIsModalOpen(true);
  };

  const handleOpenNew = () => {
    setEditingFund(null);
    setIsModalOpen(true);
  };

  return (
    <div className="view-container active">
      {/* Top Header & Quick Action */}
      <div className="page-title-box">
        <div>
          <div className="d-flex align-items-center gap-2">
            <span className="badge bg-success-subtle text-success border border-success-subtle px-2 py-1 rounded-pill" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
              <i className="fa-solid fa-arrow-down-left me-1"></i> MONEY IN
            </span>
            <h3 className="mb-0">Fund History</h3>
          </div>
          <p className="mb-0 mt-1">Manage all incoming funds and money added to the personal account</p>
        </div>
        <div>
          <button
            type="button"
            className="btn btn-success-custom d-flex align-items-center gap-2 shadow-sm"
            onClick={handleOpenNew}
            style={{ background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)', border: 'none', color: '#fff' }}
          >
            <i className="fa-solid fa-plus-circle"></i>
            <span>Add Fund</span>
          </button>
        </div>
      </div>

      {/* Error Alert with Retry */}
      {error && (
        <div className="alert alert-danger glass-card d-flex align-items-center justify-content-between flex-wrap gap-2 mb-4" role="alert">
          <div className="d-flex align-items-center gap-2">
            <i className="fa-solid fa-triangle-exclamation fs-5"></i>
            <span><strong>Error loading funds: </strong>{error}</span>
          </div>
          <button type="button" className="btn btn-sm btn-danger" onClick={fetchFunds}>
            <i className="fa-solid fa-rotate-right me-1"></i> Retry
          </button>
        </div>
      )}

      {/* Summary Statistic Banner */}
      <div className="row g-3 mb-4">
        <div className="col-md-6 col-xl-4">
          <div className="stat-card glass-card h-100 p-3" style={{ borderLeft: '4px solid #10b981' }}>
            <div className="d-flex align-items-center justify-content-between">
              <div>
                <div className="stat-card-title text-uppercase" style={{ fontSize: '0.8rem', color: 'var(--text-muted, #94a3b8)', letterSpacing: '0.05em' }}>
                  Total Funds Added
                </div>
                <div className="stat-card-value my-1" style={{ fontSize: '1.75rem', fontWeight: 700, color: '#10b981' }}>
                  {loading && funds.length === 0 ? '...' : `+${formatINR(totalAmount)}`}
                </div>
                <div className="stat-card-subtitle" style={{ fontSize: '0.8rem', color: 'var(--text-muted, #64748b)' }}>
                  {loading && funds.length === 0 ? 'Loading records...' : `${totalCount} total deposit records`}
                </div>
              </div>
              <div className="stat-card-icon rounded-circle d-flex align-items-center justify-content-center" style={{ width: '48px', height: '48px', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', fontSize: '1.4rem' }}>
                <i className="fa-solid fa-vault"></i>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Search and Filters Bar */}
      <div className="glass-card p-3 mb-4">
        <div className="row g-2 align-items-center">
          <div className={isAdmin ? 'col-12 col-md-4' : 'col-12 col-md-5'}>
            <div className="input-group">
              <span className="input-group-text" style={{ background: 'var(--hover-bg, #f1f5f9)', color: 'var(--text-muted, #64748b)', borderColor: 'var(--border-color, #cbd5e1)' }}>
                <i className="fa-solid fa-search"></i>
              </span>
              <label htmlFor="fundSearchInput" className="visually-hidden">Search funds</label>
              <input
                id="fundSearchInput"
                name="fundSearch"
                type="text"
                className="form-control"
                placeholder="Search by Fund ID, Person, Notes, Creator..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ background: 'var(--card-bg, #ffffff)', color: 'var(--text-main, #0f172a)', borderColor: 'var(--border-color, #cbd5e1)' }}
              />
              {searchTerm && (
                <button type="button" className="btn btn-outline-secondary" aria-label="Clear search" style={{ borderColor: 'var(--border-color, #cbd5e1)' }} onClick={() => setSearchTerm('')}>
                  <i className="fa-solid fa-xmark"></i>
                </button>
              )}
            </div>
          </div>

          {isAdmin && (
            <div className="col-12 col-md-2">
              <label htmlFor="fundMemberFilter" className="visually-hidden">Filter Funds by Member</label>
              <select
                id="fundMemberFilter"
                name="person"
                aria-label="Filter Funds by Member"
                className="form-select"
                value={personFilter}
                onChange={(e) => setPersonFilter(e.target.value)}
                style={{ background: 'var(--card-bg, #ffffff)', color: 'var(--text-main, #0f172a)', borderColor: 'var(--border-color, #cbd5e1)' }}
              >
                <option value="all">All Members</option>
                <option value="bhavik">Bhavik Bhai</option>
                <option value="meet">Meet</option>
                <option value="harsh">Harsh</option>
              </select>
            </div>
          )}

          <div className={isAdmin ? 'col-6 col-md-2' : 'col-6 col-md-3'}>
            <label htmlFor="fundStartDate" className="visually-hidden">From Date</label>
            <input
              id="fundStartDate"
              name="fundStartDate"
              type="date"
              className="form-control"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              placeholder="From Date"
              title="From Date"
              aria-label="From Date"
              style={{ background: 'var(--card-bg, #ffffff)', color: 'var(--text-main, #0f172a)', borderColor: 'var(--border-color, #cbd5e1)' }}
            />
          </div>

          <div className={isAdmin ? 'col-6 col-md-3' : 'col-6 col-md-3'}>
            <label htmlFor="fundEndDate" className="visually-hidden">To Date</label>
            <input
              id="fundEndDate"
              name="fundEndDate"
              type="date"
              className="form-control"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              placeholder="To Date"
              title="To Date"
              aria-label="To Date"
              style={{ background: 'var(--card-bg, #ffffff)', color: 'var(--text-main, #0f172a)', borderColor: 'var(--border-color, #cbd5e1)' }}
            />
          </div>

          <div className="col-12 col-md-1 d-flex gap-1">
            <button
              className="btn btn-secondary-custom w-100 p-2"
              title="Reset Filters"
              onClick={() => {
                setSearchTerm('');
                setStartDate('');
                setEndDate('');
                setPersonFilter('all');
              }}
            >
              <i className="fa-solid fa-rotate-left"></i>
            </button>
          </div>
        </div>
      </div>

      {/* Funds Table / Card List */}
      <div className="glass-card overflow-hidden">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0" style={{ color: 'var(--text-main, #0f172a)' }}>
            <thead style={{ background: 'var(--hover-bg, #f8fafc)', color: 'var(--text-muted, #64748b)', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>
              <tr>
                <th className="py-3 px-4">Fund ID</th>
                <th className="py-3">Person</th>
                <th className="py-3">Date</th>
                <th className="py-3">Amount</th>
                <th className="py-3">Notes</th>
                <th className="py-3">Added By</th>
                <th className="py-3 px-4 text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="text-center py-5">
                    <div className="spinner-border text-success" role="status">
                      <span className="visually-hidden">Loading funds...</span>
                    </div>
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan="7" className="text-center py-5">
                    <p className="text-danger fw-semibold mb-2">{error}</p>
                    <button type="button" className="btn btn-sm btn-success-custom" onClick={fetchFunds}>
                      <i className="fa-solid fa-rotate-right me-1"></i> Retry Loading Funds
                    </button>
                  </td>
                </tr>
              ) : funds.length === 0 ? (
                <tr>
                  <td colSpan="7" className="text-center py-5 text-muted">
                    <div className="mb-2" style={{ fontSize: '2rem', color: 'var(--text-muted, #64748b)' }}>
                      <i className="fa-solid fa-receipt"></i>
                    </div>
                    <h6>No fund records found</h6>
                    <p className="small mb-3" style={{ color: 'var(--text-muted, #64748b)' }}>Click "+ Add Fund" to record incoming funds.</p>
                    <button className="btn btn-sm btn-success-custom" onClick={handleOpenNew}>
                      + Add First Fund
                    </button>
                  </td>
                </tr>
              ) : (
                funds.map((f) => (
                  <tr key={f._id || f.id} style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>
                    <td className="py-3 px-4 fw-semibold" style={{ color: 'var(--text-muted, #64748b)', fontSize: '0.85rem' }}>
                      {f.fund_id || f.id}
                    </td>
                    <td className="py-3">
                      <div className="fw-semibold" style={{ color: 'var(--text-main, #0f172a)' }}>{f.person_name}</div>
                    </td>
                    <td className="py-3" style={{ fontSize: '0.875rem', color: 'var(--text-main, #334155)' }}>
                      {formatDate(f.fund_date)}
                    </td>
                    <td className="py-3">
                      <span className="badge py-2 px-3 rounded-pill" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#059669', fontSize: '0.9rem', fontWeight: '700' }}>
                        +{formatINR(f.amount)}
                      </span>
                    </td>
                    <td className="py-3" style={{ maxWidth: '240px', fontSize: '0.875rem', color: 'var(--text-muted, #64748b)' }}>
                      {f.notes || <span className="text-muted fst-italic">None</span>}
                    </td>
                    <td className="py-3" style={{ fontSize: '0.85rem', color: 'var(--text-main, #334155)' }}>
                      <i className="fa-solid fa-user-circle me-1 text-primary"></i>
                      {f.created_by || f.user_name || 'Admin'}
                    </td>
                    <td className="py-3 px-4 text-end">
                      <div className="btn-group btn-group-sm">
                        <button
                          className="btn btn-outline-secondary border-0"
                          title="Edit Fund"
                          onClick={() => handleOpenEdit(f)}
                          style={{ color: 'var(--text-muted, #64748b)' }}
                        >
                          <i className="fa-solid fa-pen-to-square"></i>
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger border-0"
                          title="Delete Fund"
                          disabled={deletingId === (f._id || f.id || f.fund_id)}
                          onClick={() => handleDeleteFund(f)}
                        >
                          <i className="fa-solid fa-trash-can"></i>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Fund Modal */}
      <AddFundModal
        isOpen={isModalOpen}
        initialFund={editingFund}
        onClose={() => setIsModalOpen(false)}
        onSuccess={fetchFunds}
      />
    </div>
  );
}
