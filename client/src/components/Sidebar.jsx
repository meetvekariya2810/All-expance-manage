import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { expenseService } from '../services/expenseService';

export default function Sidebar({ isMobileOpen, closeMobileMenu }) {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const [rentCount, setRentCount] = useState(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'M';
  const roleDisplay = isAdmin ? 'MAIN ADMIN / OWNER' : 'SUB ADMIN / USER';

  // Fetch live rent count for sidebar badge (B15)
  useEffect(() => {
    const controller = new AbortController();
    const loadRentCount = async () => {
      try {
        const res = await expenseService.getRentHistory({}, { signal: controller.signal });
        if (res.success) {
          setRentCount(res.totalCount ?? (res.rents ? res.rents.length : 0));
        }
      } catch (e) {
        // Ignore aborted or silent count errors
      }
    };

    loadRentCount();
    const handleRefresh = () => loadRentCount();
    window.addEventListener('app:refresh', handleRefresh);
    return () => {
      controller.abort();
      window.removeEventListener('app:refresh', handleRefresh);
    };
  }, [user?.id]);

  return (
    <>
      {/* Mobile Backdrop Overlay (B11: matches .sidebar-overlay.show) */}
      <div
        className={`sidebar-overlay ${isMobileOpen ? 'show' : ''}`}
        onClick={closeMobileMenu}
        role={isMobileOpen ? 'button' : undefined}
        tabIndex={isMobileOpen ? 0 : -1}
        aria-label={isMobileOpen ? 'Close navigation menu' : undefined}
        aria-hidden={!isMobileOpen}
      />

      {/* Main Sidebar */}
      <aside className={`app-sidebar ${isMobileOpen ? 'show' : ''}`} id="sidebar">
        {/* Brand Area */}
        <div className="sidebar-brand d-flex align-items-center gap-3 px-3 py-3">
          <div
            className="brand-logo d-flex align-items-center justify-content-center"
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
              color: '#ffffff',
              fontSize: '1.25rem',
              boxShadow: '0 4px 12px rgba(37, 99, 235, 0.35)',
              flexShrink: 0
            }}
          >
            <i className="fa-solid fa-wallet"></i>
          </div>
          <div className="brand-text-container">
            <div className="brand-text fw-bold text-white lh-1" style={{ fontSize: '1.18rem', letterSpacing: '-0.02em' }}>
              SmartExpense
            </div>
            <div className="brand-subtitle" style={{ fontSize: '0.68rem', marginTop: '3px', lineHeight: 1.15, color: '#cbd5e1' }}>
              Smart Personal Expense Management System
            </div>
          </div>
        </div>

        {/* Interactive User Capsule (B14) */}
        <div className="mx-3 my-2">
          <button
            type="button"
            className="sidebar-user-capsule w-100 p-2 rounded-3 d-flex align-items-center justify-content-between text-start"
            style={{
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              cursor: 'pointer'
            }}
            onClick={() => setUserMenuOpen(prev => !prev)}
            aria-expanded={userMenuOpen}
            aria-label="Toggle account quick links"
          >
            <div className="d-flex align-items-center gap-2 min-w-0">
              <div
                className="user-capsule-avatar d-flex align-items-center justify-content-center fw-bold text-white rounded-circle flex-shrink-0"
                style={{
                  width: '36px',
                  height: '36px',
                  background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                  fontSize: '0.95rem'
                }}
              >
                {userInitial}
              </div>
              <div className="user-capsule-info text-truncate">
                <div className="user-capsule-name fw-bold text-white small text-truncate">
                  {user?.name || 'Meet'}
                </div>
                <div className="d-flex align-items-center">
                  <span
                    className="badge px-1 py-0"
                    style={{
                      fontSize: '0.6rem',
                      fontWeight: 700,
                      backgroundColor: isAdmin ? 'rgba(37, 99, 235, 0.28)' : 'rgba(14, 165, 233, 0.28)',
                      color: isAdmin ? '#93c5fd' : '#7dd3fc',
                      borderRadius: '4px',
                      letterSpacing: '0.02em'
                    }}
                  >
                    {roleDisplay}
                  </span>
                </div>
              </div>
            </div>
            <i
              className={`fa-solid fa-chevron-${userMenuOpen ? 'up' : 'down'} small pe-1`}
              style={{ fontSize: '0.7rem', color: '#cbd5e1' }}
            ></i>
          </button>

          {userMenuOpen && (
            <div
              className="mt-1 p-1 rounded-3 d-flex flex-column gap-1"
              style={{ background: 'rgba(255, 255, 255, 0.06)', border: '1px solid rgba(255, 255, 255, 0.1)' }}
            >
              <button
                type="button"
                className="btn btn-sm text-start text-white d-flex align-items-center gap-2 px-2 py-1"
                style={{ fontSize: '0.78rem' }}
                onClick={() => {
                  setUserMenuOpen(false);
                  closeMobileMenu();
                  navigate('/profile');
                }}
              >
                <i className="fa-solid fa-id-card text-info"></i>
                <span>My Profile &amp; Security</span>
              </button>
              <button
                type="button"
                className="btn btn-sm text-start text-danger d-flex align-items-center gap-2 px-2 py-1"
                style={{ fontSize: '0.78rem' }}
                onClick={async () => {
                  setUserMenuOpen(false);
                  closeMobileMenu();
                  await logout();
                  navigate('/login', { replace: true });
                }}
              >
                <i className="fa-solid fa-arrow-right-from-bracket"></i>
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>

        {/* Sidebar Menu Items */}
        <div className="sidebar-menu px-2 py-2">
          <NavLink
            to="/dashboard"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-house"></i>
            <span>My Dashboard</span>
          </NavLink>

          <NavLink
            to="/expenses/new"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-circle-plus"></i>
            <span>Add Expense</span>
          </NavLink>

          <NavLink
            to="/expenses"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
            end
          >
            <i className="fa-solid fa-list-ul"></i>
            <span>{isAdmin ? 'All Expense History' : 'My Expense History'}</span>
          </NavLink>

          <NavLink
            to="/rent-history"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-house-chimney-user text-warning"></i>
            <span>Rent History &amp; Ledger</span>
            {rentCount !== null && (
              <span
                className="badge ms-auto"
                style={{
                  fontSize: '0.62rem',
                  padding: '2px 6px',
                  background: 'rgba(245, 158, 11, 0.2)',
                  color: '#fbbf24',
                  borderRadius: '6px',
                  fontWeight: 700
                }}
              >
                {rentCount}
              </span>
            )}
          </NavLink>

          <NavLink
            to="/bulk-import-export"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-file-arrow-up text-success"></i>
            <span>Bulk Data Import / Export</span>
            <span
              className="badge ms-auto"
              style={{
                fontSize: '0.6rem',
                padding: '2px 6px',
                background: '#2563eb',
                color: '#fff',
                borderRadius: '6px',
                fontWeight: 700
              }}
            >
              NEW
            </span>
          </NavLink>

          <NavLink
            to="/funds"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-wallet text-success"></i>
            <span>Funds / Money In</span>
          </NavLink>

          <NavLink
            to="/settlements"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-handshake text-primary"></i>
            <span>Settle Up</span>
          </NavLink>

          <NavLink
            to="/activity"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-clock-rotate-left"></i>
            <span>My Activity</span>
          </NavLink>

          <NavLink
            to="/reports"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-chart-column"></i>
            <span>My Reports</span>
          </NavLink>

          <NavLink
            to="/budget"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-chart-pie"></i>
            <span>My Budget</span>
          </NavLink>

          {/* Account Section */}
          <div className="sidebar-section-title px-3 pt-3 pb-1" style={{ fontSize: '0.68rem', fontWeight: 700, color: '#94a3b8', letterSpacing: '0.08em' }}>
            ACCOUNT
          </div>

          <NavLink
            to="/profile"
            className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <i className="fa-solid fa-user"></i>
            <span>My Profile</span>
          </NavLink>

          {isAdmin && (
            <>
              <NavLink
                to="/monitoring"
                className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
                onClick={closeMobileMenu}
              >
                <i className="fa-solid fa-users-viewfinder"></i>
                <span>Expense Monitoring</span>
              </NavLink>

              <NavLink
                to="/categories"
                className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
                onClick={closeMobileMenu}
              >
                <i className="fa-solid fa-tags"></i>
                <span>Categories</span>
              </NavLink>

              <NavLink
                to="/users"
                className={({ isActive }) => `fintech-nav-item ${isActive ? 'active' : ''}`}
                onClick={closeMobileMenu}
              >
                <i className="fa-solid fa-users-gear"></i>
                <span>User Management</span>
              </NavLink>
            </>
          )}
        </div>

        {/* Sidebar Footer Logout Button */}
        <div className="sidebar-footer p-3 mt-auto">
          <button
            type="button"
            className="btn btn-sm w-100 py-2 d-flex align-items-center justify-content-center gap-2 fw-semibold"
            style={{
              borderRadius: '10px',
              border: '1px solid #ef4444',
              background: 'transparent',
              color: '#ef4444',
              transition: 'all 0.2s ease'
            }}
            onClick={async () => {
              closeMobileMenu();
              await logout();
              navigate('/login', { replace: true });
            }}
          >
            <i className="fa-solid fa-arrow-right-from-bracket"></i>
            <span>Log Out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
