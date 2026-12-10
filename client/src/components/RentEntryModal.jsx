import React, { useState, useEffect } from 'react';
import { fundService } from '../services/fundService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useTheme } from '../context/ThemeContext';

const RENT_TYPE_PRESETS = [
  { type: 'Sangram Transport', vendor: 'Sangram Transport', defaultAmount: '15900' },
  { type: 'Aditya Trans Solutions', vendor: 'Aditya Trans Solutions', defaultAmount: '12900' },
  { type: 'Office Rent Reimbursement', vendor: 'Office Rent Reimbursement', defaultAmount: '12900' },
  { type: 'Jigneshbhai Rent', vendor: 'Jigneshbhai', defaultAmount: '23200' },
  { type: 'Lakkad Siddhant', vendor: 'Lakkad Siddhant', defaultAmount: '27800' },
  { type: 'Other Rent', vendor: 'Office Rent', defaultAmount: '' }
];

export default function RentEntryModal({ isOpen, onClose, onSuccess, initialRent = null }) {
  const { isAdmin } = useAuth();
  const { showToast } = useToast();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const isEditing = Boolean(initialRent);

  const [formData, setFormData] = useState({
    rent_type: 'Sangram Transport',
    person_name: 'Sangram Transport',
    amount: '15900',
    fund_date: new Date().toISOString().slice(0, 10),
    notes: ''
  });

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (initialRent) {
      setFormData({
        rent_type: initialRent.rent_type || initialRent.person_name || 'Office Rent Reimbursement',
        person_name: initialRent.person_name || initialRent.vendor || initialRent.title || '',
        amount: initialRent.amount || '',
        fund_date: initialRent.fund_date || initialRent.expense_date || new Date().toISOString().slice(0, 10),
        notes: initialRent.notes || ''
      });
    } else {
      setFormData({
        rent_type: 'Sangram Transport',
        person_name: 'Sangram Transport',
        amount: '15900',
        fund_date: new Date().toISOString().slice(0, 10),
        notes: ''
      });
    }
    setErrorMsg('');
  }, [initialRent, isOpen]);

  if (!isOpen) return null;

  const handleTypeChange = (e) => {
    const selectedType = e.target.value;
    const preset = RENT_TYPE_PRESETS.find(p => p.type === selectedType);
    if (preset) {
      setFormData(prev => ({
        ...prev,
        rent_type: selectedType,
        person_name: preset.vendor,
        amount: prev.amount && prev.amount !== '15900' && prev.amount !== '12900' && prev.amount !== '23200' && prev.amount !== '27800' ? prev.amount : preset.defaultAmount
      }));
    } else {
      setFormData(prev => ({ ...prev, rent_type: selectedType, person_name: selectedType }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    const amt = parseFloat(formData.amount);
    if (isNaN(amt) || amt <= 0) {
      setErrorMsg('Please enter a valid positive rent amount greater than 0.');
      return;
    }

    if (!formData.person_name.trim()) {
      setErrorMsg('Please enter a landlord / rent party name.');
      return;
    }

    if (!formData.fund_date) {
      setErrorMsg('Please select a valid rent date.');
      return;
    }

    setLoading(true);
    try {
      const payload = {
        person_name: formData.person_name.trim(),
        amount: amt,
        fund_date: formData.fund_date,
        notes: formData.notes.trim() || `Credit Entry (${formData.rent_type})`
      };
      if (!isEditing && isAdmin) {
        payload.assigned_user = 'harsh';
      }

      if (isEditing) {
        const id = initialRent._id || initialRent.id || initialRent.fund_id;
        const res = await fundService.updateFund(id, payload);
        showToast(res.message || 'Rent fund entry updated successfully.', 'success');
      } else {
        const res = await fundService.createFund(payload);
        showToast(res.message || 'Rent credit saved to Funds / Money In.', 'success');
      }

      window.dispatchEvent(new Event('app:refresh'));
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      const serverMsg = err.response?.data?.message || err.message || 'Failed to save rent entry.';
      setErrorMsg(serverMsg);
      showToast(serverMsg, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="modal fade show d-block"
      tabIndex="-1"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.75)', zIndex: 1055 }}
      onClick={(e) => { if (e.target === e.currentTarget && !loading) onClose(); }}
    >
      <div className="modal-dialog modal-dialog-centered" style={{ maxWidth: '520px' }}>
        <div
          className="modal-content border-0 rounded-4 shadow-lg overflow-hidden"
          style={{
            background: isDark ? '#1e293b' : '#ffffff',
            color: isDark ? '#f8fafc' : '#0f172a',
            border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid rgba(0,0,0,0.1)'
          }}
        >
          {/* Header */}
          <div className="card-header border-0 pb-0 pt-4 px-4 d-flex align-items-center justify-content-between" style={{ background: 'transparent' }}>
            <div className="d-flex align-items-center gap-3">
              <div
                className="d-flex align-items-center justify-content-center rounded-3 shadow-sm"
                style={{
                  width: '44px',
                  height: '44px',
                  background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                  color: '#ffffff',
                  fontSize: '1.25rem'
                }}
              >
                <i className="fa-solid fa-house-chimney-user"></i>
              </div>
              <div>
                <h5 className="modal-title fw-bold mb-0">
                  {isEditing ? 'Edit Rent Credit Entry' : 'Add Rent Credit (Money In)'}
                </h5>
                <small className="text-muted">
                  Recorded in Funds / Money In (never double-counted in Expenses)
                </small>
              </div>
            </div>
            <button
              type="button"
              className="btn-close"
              aria-label="Close"
              onClick={onClose}
              disabled={loading}
              style={{ filter: isDark ? 'invert(1)' : 'none' }}
            />
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit}>
            <div className="modal-body p-4">
              {errorMsg && (
                <div className="alert alert-danger py-2 px-3 small rounded-3 mb-3 d-flex align-items-center gap-2">
                  <i className="fa-solid fa-circle-exclamation flex-shrink-0"></i>
                  <div>{errorMsg}</div>
                </div>
              )}

              {/* Rent Type Preset Selector */}
              <div className="mb-3">
                <label htmlFor="rentModalType" className="form-label small fw-semibold text-muted mb-1">
                  Rent Type / Category <span className="text-danger">*</span>
                </label>
                <select
                  id="rentModalType"
                  name="rent_type"
                  className="form-select rounded-3 py-2"
                  value={formData.rent_type}
                  onChange={handleTypeChange}
                  disabled={loading}
                  style={{
                    backgroundColor: isDark ? '#0f172a' : '#f8fafc',
                    color: isDark ? '#f8fafc' : '#0f172a',
                    borderColor: isDark ? 'rgba(255,255,255,0.15)' : '#cbd5e1'
                  }}
                >
                  {RENT_TYPE_PRESETS.map(p => (
                    <option key={p.type} value={p.type}>
                      {p.type} {p.defaultAmount ? `(₹${parseInt(p.defaultAmount, 10).toLocaleString('en-IN')})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Amount */}
              <div className="mb-3">
                <label htmlFor="rentModalAmount" className="form-label small fw-semibold text-muted mb-1">
                  Rent Amount (₹ INR) <span className="text-danger">*</span>
                </label>
                <div className="input-group">
                  <span
                    className="input-group-text fw-bold"
                    style={{
                      backgroundColor: isDark ? '#0f172a' : '#f1f5f9',
                      color: '#2563eb',
                      borderColor: isDark ? 'rgba(255,255,255,0.15)' : '#cbd5e1'
                    }}
                  >
                    ₹
                  </span>
                  <input
                    id="rentModalAmount"
                    name="amount"
                    type="number"
                    step="0.01"
                    min="1"
                    className="form-control rounded-end-3 py-2 fw-semibold"
                    placeholder="e.g. 15900 or 12900"
                    value={formData.amount}
                    onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                    required
                    disabled={loading}
                    style={{
                      backgroundColor: isDark ? '#0f172a' : '#f8fafc',
                      color: isDark ? '#f8fafc' : '#0f172a',
                      borderColor: isDark ? 'rgba(255,255,255,0.15)' : '#cbd5e1'
                    }}
                  />
                </div>
              </div>

              <div className="mb-3">
                <label htmlFor="rentModalParty" className="form-label small fw-semibold text-muted mb-1">
                  Landlord / Party Name <span className="text-danger">*</span>
                </label>
                <input
                  id="rentModalParty"
                  name="person_name"
                  type="text"
                  className="form-control rounded-3 py-2"
                  placeholder="e.g. Sangram Transport"
                  value={formData.person_name}
                  onChange={(e) => setFormData({ ...formData, person_name: e.target.value })}
                  required
                  disabled={loading}
                  style={{
                    backgroundColor: isDark ? '#0f172a' : '#f8fafc',
                    color: isDark ? '#f8fafc' : '#0f172a',
                    borderColor: isDark ? 'rgba(255,255,255,0.15)' : '#cbd5e1'
                  }}
                />
              </div>

              {/* Date */}
              <div className="mb-3">
                <label htmlFor="rentModalDate" className="form-label small fw-semibold text-muted mb-1">
                  Rent Credit Date <span className="text-danger">*</span>
                </label>
                <input
                  id="rentModalDate"
                  name="fund_date"
                  type="date"
                  className="form-control rounded-3 py-2"
                  value={formData.fund_date}
                  onChange={(e) => setFormData({ ...formData, fund_date: e.target.value })}
                  required
                  disabled={loading}
                  style={{
                    backgroundColor: isDark ? '#0f172a' : '#f8fafc',
                    color: isDark ? '#f8fafc' : '#0f172a',
                    borderColor: isDark ? 'rgba(255,255,255,0.15)' : '#cbd5e1'
                  }}
                />
              </div>

              {/* Notes */}
              <div className="mb-2">
                <label htmlFor="rentModalNotes" className="form-label small fw-semibold text-muted mb-1">
                  Notes / Reference
                </label>
                <textarea
                  id="rentModalNotes"
                  name="notes"
                  className="form-control rounded-3"
                  rows="2"
                  placeholder="Optional remarks, cheque no., or agreement notes..."
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  disabled={loading}
                  style={{
                    backgroundColor: isDark ? '#0f172a' : '#f8fafc',
                    color: isDark ? '#f8fafc' : '#0f172a',
                    borderColor: isDark ? 'rgba(255,255,255,0.15)' : '#cbd5e1'
                  }}
                />
              </div>
            </div>

            {/* Footer */}
            <div
              className="modal-footer border-0 px-4 pb-4 pt-2 d-flex align-items-center justify-content-end gap-2"
              style={{ background: 'transparent' }}
            >
              <button
                type="button"
                className="btn btn-outline-secondary px-4 py-2 rounded-3"
                onClick={onClose}
                disabled={loading}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary px-4 py-2 rounded-3 fw-semibold d-flex align-items-center gap-2 shadow"
                disabled={loading}
                style={{
                  background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                  border: 'none'
                }}
              >
                {loading && <span className="spinner-border spinner-border-sm" role="status" />}
                <i className="fa-solid fa-check"></i>
                <span>{isEditing ? 'Save Changes' : 'Save Rent Credit'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

