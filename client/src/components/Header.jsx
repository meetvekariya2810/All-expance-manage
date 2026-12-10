import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { activityService } from '../services/activityService';
import { formatINR, formatDate, getDefaultReportMonth } from '../utils/constants';
import GlobalSearch from './GlobalSearch';

const buildReportingMonths = () => {
  const list = [];
  const seen = new Set();
  const now = new Date();
  const startYear = Math.max(now.getFullYear(), 2026);
  for (let i = 0; i < 16; i++) {
    const d = new Date(startYear, now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!seen.has(value)) {
      seen.add(value);
      const label = d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      list.push({ value, label });
    }
  }
  return list;
};

export default function Header({ toggleMobileMenu }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(() => getDefaultReportMonth());

  const navigate = useNavigate();
  const location = useLocation();
  const profileRef = useRef(null);
  const notificationsRef = useRef(null);

  const reportingMonths = useMemo(() => {
    const base = buildReportingMonths();
    if (!base.some(m => m.value === selectedMonth)) {
      base.unshift({ value: selectedMonth, label: selectedMonth });
    }
    return base;
  }, [selectedMonth]);

  // Close menus on route navigation
  useEffect(() => {
    setDropdownOpen(false);
    setNotificationsOpen(false);
  }, [location.pathname, location.search]);

  // Close menus on outside click or Escape key
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
      if (notificationsRef.current && !notificationsRef.current.contains(e.target)) {
        setNotificationsOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        setNotificationsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Sync month selector if changed elsewhere
  useEffect(() => {
    const syncMonth = (e) => {
      if (e?.detail && e.detail !== selectedMonth) {
        setSelectedMonth(e.detail);
      }
    };
    window.addEventListener('app:month-change', syncMonth);
    return () => window.removeEventListener('app:month-change', syncMonth);
  }, [selectedMonth]);

  const handleMonthChange = (e) => {
    const val = e.target.value;
    setSelectedMonth(val);
    localStorage.setItem('dashboard_report_month', val);
    window.dispatchEvent(new CustomEvent('app:month-change', { detail: val }));
  };

  const handleRefresh = () => {
    window.dispatchEvent(new Event('app:refresh'));
  };

  const handleToggleNotifications = async () => {
    const nextState = !notificationsOpen;
    setNotificationsOpen(nextState);
    setDropdownOpen(false);
    if (nextState) {
      setNotificationsLoading(true);
      try {
        const res = await activityService.getActivities({ limit: 5 });
        if (res.success) {
          setNotifications(res.activities || []);
        }
      } catch (err) {
        // Keep existing list on error
      } finally {
        setNotificationsLoading(false);
      }
    }
  };

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'M';

  return (
    <header
      className="app-header d-flex align-items-center justify-content-between px-3 py-2"
      style={{ background: 'var(--header-bg, #ffffff)', borderBottom: '1px solid var(--border-color, #e2e8f0)', minHeight: '64px' }}
    >
      {/* Left: Mobile Nav Toggle & Quick Search */}
      <div className="d-flex align-items-center gap-2 gap-md-3 flex-grow-1 min-w-0" style={{ maxWidth: '460px' }}>
        <button
          type="button"
          className="mobile-nav-toggle"
          id="mobileNavToggleBtn"
          aria-label="Open navigation menu"
          onClick={toggleMobileMenu}
        >
          <i className="fa-solid fa-bars"></i>
        </button>

        <GlobalSearch />
      </div>

      {/* Right Controls */}
      <div className="d-flex align-items-center gap-2 gap-md-3 flex-shrink-0">
        {/* Date Selector Pill */}
        <div
          className="d-none d-sm-flex align-items-center gap-2 px-3 py-1 rounded-pill"
          style={{
            background: 'var(--card-bg, #ffffff)',
            border: '1px solid var(--border-color, #e2e8f0)',
            fontSize: '0.84rem',
            fontWeight: 500,
            color: 'var(--text-main, #0f172a)'
          }}
          title="Reporting Period"
        >
          <label htmlFor="headerReportingMonth" className="visually-hidden">Reporting Month</label>
          <i className="fa-regular fa-calendar text-muted" aria-hidden="true"></i>
          <select
            id="headerReportingMonth"
            name="reportingMonth"
            aria-label="Reporting Month"
            value={selectedMonth}
            onChange={handleMonthChange}
            style={{
              border: 'none',
              background: 'transparent',
              color: 'var(--text-main, #0f172a)',
              fontSize: '0.84rem',
              fontWeight: 500,
              outline: 'none',
              cursor: 'pointer'
            }}
          >
            {reportingMonths.map((m) => (
              <option key={m.value} value={m.value} style={{ background: 'var(--card-bg, #ffffff)', color: 'var(--text-main, #0f172a)' }}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        {/* Refresh Button */}
        <button
          type="button"
          className="btn btn-sm d-flex align-items-center gap-2 px-2 px-md-3 py-1 rounded-pill"
          style={{
            background: 'var(--card-bg, #ffffff)',
            border: '1px solid var(--border-color, #e2e8f0)',
            fontSize: '0.84rem',
            fontWeight: 500,
            color: 'var(--text-main, #0f172a)'
          }}
          onClick={handleRefresh}
          title="Refresh Dashboard"
          aria-label="Refresh active view"
        >
          <i className="fa-solid fa-arrows-rotate text-muted" style={{ fontSize: '0.8rem' }}></i>
          <span className="d-none d-md-inline">Refresh</span>
        </button>

        {/* Theme Toggle (Moon / Sun) */}
        <button
          type="button"
          className="btn btn-sm d-flex align-items-center justify-content-center rounded-circle"
          style={{
            width: '36px',
            height: '36px',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-main, #334155)',
            fontSize: '1rem'
          }}
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          aria-label={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
        >
          <i className={theme === 'dark' ? 'fa-solid fa-sun text-warning' : 'fa-solid fa-moon'}></i>
        </button>

        {/* Notification Bell with Recent Activity Popover */}
        <div className="position-relative" ref={notificationsRef}>
          <button
            type="button"
            className="btn btn-sm position-relative d-flex align-items-center justify-content-center rounded-circle"
            style={{
              width: '36px',
              height: '36px',
              background: notificationsOpen ? 'var(--primary-light)' : 'transparent',
              border: 'none',
              color: notificationsOpen ? 'var(--primary)' : 'var(--text-main, #334155)',
              fontSize: '1.05rem'
            }}
            onClick={handleToggleNotifications}
            aria-expanded={notificationsOpen}
            aria-label="Notifications"
            title="Recent Activity Notifications"
          >
            <i className="fa-solid fa-bell"></i>
            <span
              className="position-absolute"
              style={{
                top: '8px',
                right: '8px',
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: '#ef4444',
                border: '2px solid var(--header-bg, #ffffff)'
              }}
            />
          </button>

          {notificationsOpen && (
            <div
              className="dropdown-menu dropdown-menu-end border shadow-lg py-2 show position-absolute end-0 mt-2"
              style={{
                zIndex: 1055,
                width: 'min(320px, 88vw)',
                borderRadius: '14px',
                background: 'var(--card-bg, #ffffff)',
                borderColor: 'var(--border-color, #e2e8f0)',
                color: 'var(--text-main, #0f172a)'
              }}
              role="dialog"
              aria-label="Recent Activity Notifications"
            >
              <div className="px-3 py-2 border-bottom d-flex align-items-center justify-content-between" style={{ borderColor: 'var(--border-color, #e2e8f0)' }}>
                <span className="fw-bold small">Recent Activity Alerts</span>
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold"
                  onClick={() => {
                    setNotificationsOpen(false);
                    navigate('/activity');
                  }}
                >
                  View All
                </button>
              </div>
              <div style={{ maxHeight: '260px', overflowY: 'auto' }}>
                {notificationsLoading ? (
                  <div className="p-3 text-center small text-muted">
                    <span className="spinner-border spinner-border-sm me-2"></span>
                    Loading alerts...
                  </div>
                ) : notifications.length > 0 ? (
                  notifications.map((act) => (
                    <button
                      key={act._id || act.id}
                      type="button"
                      className="dropdown-item py-2 px-3 border-bottom text-wrap"
                      style={{ borderColor: 'var(--border-color, #e2e8f0)', whiteSpace: 'normal' }}
                      onClick={() => {
                        setNotificationsOpen(false);
                        navigate('/activity');
                      }}
                    >
                      <div className="d-flex justify-content-between align-items-center gap-2">
                        <span className="fw-semibold small">{act.action || 'Activity'}</span>
                        {act.amount > 0 && (
                          <span className="small fw-bold text-primary">{formatINR(act.amount)}</span>
                        )}
                      </div>
                      <div className="small text-muted text-truncate">{act.details || act.title}</div>
                      {act.timestamp && (
                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                          {formatDate(new Date(act.timestamp).toISOString().slice(0, 10))}
                        </div>
                      )}
                    </button>
                  ))
                ) : (
                  <div className="p-3 text-center small text-muted">No recent activity alerts.</div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Pill Dropdown */}
        <div className="position-relative" ref={profileRef}>
          <button
            id="headerProfileMenuBtn"
            className="btn btn-sm d-flex align-items-center gap-2 px-2 py-1 rounded-pill"
            type="button"
            style={{
              background: dropdownOpen ? 'var(--hover-bg)' : 'transparent',
              border: 'none'
            }}
            onClick={() => {
              setNotificationsOpen(false);
              setDropdownOpen(prev => !prev);
            }}
            aria-expanded={dropdownOpen}
            aria-haspopup="menu"
            aria-label="Open profile menu"
          >
            <div
              className="rounded-circle d-flex align-items-center justify-content-center fw-bold text-white flex-shrink-0"
              style={{
                width: '32px',
                height: '32px',
                background: '#2563eb',
                fontSize: '0.85rem'
              }}
            >
              {userInitial}
            </div>
            <span className="d-none d-md-inline fw-semibold small" style={{ color: 'var(--text-main, #0f172a)' }}>
              {user?.name || 'Meet'}
            </span>
            <i className="fa-solid fa-chevron-down text-muted" style={{ fontSize: '0.65rem' }}></i>
          </button>

          {dropdownOpen && (
            <ul
              className="dropdown-menu dropdown-menu-end border shadow-lg py-2 show position-absolute end-0 mt-2"
              role="menu"
              style={{
                zIndex: 1055,
                minWidth: '190px',
                borderRadius: '12px',
                background: 'var(--card-bg, #ffffff)',
                borderColor: 'var(--border-color, #e2e8f0)'
              }}
            >
              <li>
                <div className="px-3 py-1">
                  <div className="fw-bold small" style={{ color: 'var(--text-main, #0f172a)' }}>{user?.name || 'User'}</div>
                  <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                    {user?.role === 'admin' ? 'Administrator' : 'Standard User'}
                  </div>
                </div>
              </li>
              <li><hr className="dropdown-divider my-1" style={{ borderColor: 'var(--border-color, #e2e8f0)' }} /></li>
              <li>
                <button
                  type="button"
                  role="menuitem"
                  className="dropdown-item small d-flex align-items-center gap-2 py-2"
                  onClick={() => { setDropdownOpen(false); navigate('/profile'); }}
                >
                  <i className="fa-solid fa-user-circle text-muted"></i>
                  <span>My Profile</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  role="menuitem"
                  className="dropdown-item small d-flex align-items-center gap-2 py-2 text-danger"
                  onClick={async () => {
                    setDropdownOpen(false);
                    await logout();
                    navigate('/login', { replace: true });
                  }}
                >
                  <i className="fa-solid fa-arrow-right-from-bracket"></i>
                  <span>Log Out</span>
                </button>
              </li>
            </ul>
          )}
        </div>
      </div>
    </header>
  );
}
