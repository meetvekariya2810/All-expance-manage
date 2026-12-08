/* ==========================================================================
   SMART PERSONAL EXPENSE SYSTEM - CORE FRONTEND ENGINE
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  App.init();
});

const App = {
  currentView: 'dashboard',
  currentPage: 1,
  pageSize: 15,
  currentExpenseId: null,
  dashboardUserFilter: 'all',
  searchDebounceTimer: null,
  allCategories: [],

  // ==========================================================================
  // 1. INITIALIZATION & SESSION MANAGEMENT
  // ==========================================================================
  async init() {
    this.bindEvents();
    this.initTheme();

    const loginScreen = document.getElementById('loginScreen');
    const appLayout = document.getElementById('app-layout');

    if (!Auth.isAuthenticated()) {
      if (loginScreen) loginScreen.style.display = 'flex';
      if (appLayout) appLayout.style.display = 'none';
      return;
    } else {
      const isValid = await Auth.validateSession();
      if (!isValid) {
        this.showToast('Session expired. Please log in again.', 'warning');
        if (loginScreen) loginScreen.style.display = 'flex';
        if (appLayout) appLayout.style.display = 'none';
        return;
      }

      if (loginScreen) loginScreen.style.display = 'none';
      if (appLayout) appLayout.style.display = 'flex';

      Auth.applyRoleRestrictions();
      await this.loadCategories();
      this.initDateDefaults();
      this.loadDashboardData();
      this.loadExpenses();
      this.loadBudgetData();
      this.loadProfile();

      if (Auth.isAdmin()) {
        this.loadUsers();
        this.loadCategoriesManager();
      }
    }
  },

  async quickDirectLogin(username, password) {
    const userField = document.getElementById('loginScreenUsername');
    const passField = document.getElementById('loginScreenPassword');
    if (userField) userField.value = username;
    if (passField) passField.value = password;
    await this.submitStandaloneLogin();
  },

  async submitStandaloneLogin() {
    const u = document.getElementById('loginScreenUsername')?.value?.trim();
    const p = document.getElementById('loginScreenPassword')?.value;
    const errEl = document.getElementById('loginScreenError');
    const errText = document.getElementById('loginScreenErrorText');
    const submitBtn = document.getElementById('loginScreenSubmitBtn');

    if (!u || !p) {
      if (errEl && errText) {
        errText.textContent = 'Please enter both username and password.';
        errEl.classList.remove('d-none');
        errEl.classList.add('d-flex');
      }
      return;
    }

    if (errEl) {
      errEl.classList.add('d-none');
      errEl.classList.remove('d-flex');
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-2" role="status"></span> Logging in...';
    }

    const res = await Auth.login(u, p);
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> <span>Login</span>';
    }

    if (res.success) {
      const loginScreen = document.getElementById('loginScreen');
      const appLayout = document.getElementById('app-layout');
      if (loginScreen) loginScreen.style.display = 'none';
      if (appLayout) appLayout.style.display = 'flex';
      this.showToast(`Welcome back, ${res.user.name}!`, 'success');
      Auth.applyRoleRestrictions();
      await this.loadCategories();
      this.initDateDefaults();
      this.loadDashboardData();
      this.loadExpenses();
      this.loadBudgetData();
      this.loadProfile();
      if (Auth.isAdmin()) {
        this.loadUsers();
        this.loadCategoriesManager();
      }
    } else {
      if (errEl && errText) {
        errText.textContent = res.message || 'Invalid username or password. Please check your credentials and try again.';
        errEl.classList.remove('d-none');
        errEl.classList.add('d-flex');
      }
    }
  },

  toggleStandalonePassword() {
    const passInput = document.getElementById('loginScreenPassword');
    const eyeIcon = document.getElementById('loginScreenPassEye');
    if (!passInput || !eyeIcon) return;
    if (passInput.type === 'password') {
      passInput.type = 'text';
      eyeIcon.className = 'fa-solid fa-eye-slash';
    } else {
      passInput.type = 'password';
      eyeIcon.className = 'fa-solid fa-eye';
    }
  },

  initTheme() {
    const savedTheme = localStorage.getItem('expense_theme') || 'light';
    document.body.setAttribute('data-theme', savedTheme);
    const icon = document.querySelector('#themeToggleBtn i');
    if (icon) {
      icon.className = savedTheme === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
    }
  },

  initDateDefaults() {
    const now = new Date();
    const currentMonthStr = now.toISOString().slice(0, 7); // YYYY-MM
    const todayStr = now.toISOString().slice(0, 10); // YYYY-MM-DD

    // Set budget month picker default
    const bgtPicker = document.getElementById('budgetMonthPicker');
    if (bgtPicker) bgtPicker.value = currentMonthStr;

    // Set expense date default in form
    const expDate = document.getElementById('expenseDate');
    if (expDate && !expDate.value) expDate.value = todayStr;

    const expTime = document.getElementById('expenseTime');
    if (expTime && !expTime.value) {
      expTime.value = now.toTimeString().slice(0, 5);
    }
  },

  showLoginModal() {
    const modalEl = document.getElementById('loginModal');
    if (modalEl) {
      const modal = new bootstrap.Modal(modalEl, { backdrop: 'static', keyboard: false });
      modal.show();
    }
  },

  // ==========================================================================
  // 2. TOAST NOTIFICATIONS & HELPERS
  // ==========================================================================
  showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toastId = 'toast-' + Date.now();
    const iconMap = {
      success: 'fa-circle-check text-success',
      error: 'fa-circle-xmark text-danger',
      warning: 'fa-triangle-exclamation text-warning',
      info: 'fa-circle-info text-primary'
    };
    const icon = iconMap[type] || iconMap.info;

    const html = `
      <div id="${toastId}" class="toast align-items-center show glass-card border-0 mb-2 shadow" role="alert" aria-live="assertive" aria-atomic="true">
        <div class="d-flex p-2">
          <div class="toast-body d-flex align-items-center gap-2">
            <i class="fa-solid ${icon} fs-5"></i>
            <span class="fw-semibold">${message}</span>
          </div>
          <button type="button" class="btn-close me-2 m-auto" data-bs-dismiss="toast" aria-label="Close" onclick="document.getElementById('${toastId}').remove()"></button>
        </div>
      </div>
    `;

    container.insertAdjacentHTML('beforeend', html);
    setTimeout(() => {
      const el = document.getElementById(toastId);
      if (el) el.remove();
    }, 3500);
  },

  formatINR(num) {
    const val = parseFloat(num) || 0;
    return '₹' + val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  // ==========================================================================
  // 3. API REQUEST CLIENT
  // ==========================================================================
  async apiRequest(url, method = 'GET', body = null, isFormData = false) {
    const token = Auth.getToken();
    const headers = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (!isFormData && body) headers['Content-Type'] = 'application/json';

    const opts = { method, headers };
    if (body) opts.body = isFormData ? body : JSON.stringify(body);

    try {
      const res = await fetch(url, opts);
      if (res.status === 401) {
        Auth.clearSession();
        this.showToast('Session expired. Please log in.', 'warning');
        this.showLoginModal();
        return { success: false, message: 'Unauthorized' };
      }
      return await res.json();
    } catch (err) {
      console.error('API request error:', err);
      return { success: false, message: 'Network connection error.' };
    }
  },

  // ==========================================================================
  // 4. NAVIGATION & VIEW SWITCHING
  // ==========================================================================
  switchView(viewId) {
    this.currentView = viewId;
    document.querySelectorAll('.view-container').forEach(c => c.classList.remove('active'));
    document.querySelectorAll('.nav-link-custom').forEach(l => l.classList.remove('active'));

    const targetContainer = document.getElementById(`view-${viewId}`);
    const targetLink = document.getElementById(`nav-${viewId}`);

    if (targetContainer) targetContainer.classList.add('active');
    if (targetLink) targetLink.classList.add('active');

    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (viewId === 'dashboard') this.loadDashboardData();
    if (viewId === 'expense-list') this.loadExpenses();
    if (viewId === 'bulk-import-export') this.initBulkImportExport();
    if (viewId === 'funds') this.loadFunds();
    if (viewId === 'settlements') this.loadSettlements();
    if (viewId === 'rent-history') this.loadRentHistory();
    if (viewId === 'reports') this.loadReportsData();
    if (viewId === 'budget') this.loadBudgetData();
    if (viewId === 'categories' && Auth.isAdmin()) this.loadCategoriesManager();
    if (viewId === 'users' && Auth.isAdmin()) this.loadUsers();
    if (viewId === 'profile') this.loadProfile();

    this.closeMobileMenu();
  },

  openMobileMenu() {
    document.getElementById('sidebar')?.classList.add('show');
    document.getElementById('sidebarOverlay')?.classList.add('show');
  },

  closeMobileMenu() {
    document.getElementById('sidebar')?.classList.remove('show');
    document.getElementById('sidebarOverlay')?.classList.remove('show');
  },

  toggleMobileMenu() {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && sidebar.classList.contains('show')) this.closeMobileMenu();
    else this.openMobileMenu();
  },

  // ==========================================================================
  // 5. EVENT BINDINGS
  // ==========================================================================
  bindEvents() {
    // Navigation links
    document.querySelectorAll('.nav-link-custom[data-view]').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const view = link.getAttribute('data-view');
        if (view) this.switchView(view);
      });
    });

    // Theme Switcher
    const themeBtn = document.getElementById('themeToggleBtn');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const curr = document.body.getAttribute('data-theme');
        const next = curr === 'dark' ? 'light' : 'dark';
        document.body.setAttribute('data-theme', next);
        localStorage.setItem('expense_theme', next);
        const icon = themeBtn.querySelector('i');
        if (icon) icon.className = next === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
      });
    }

    // Login Form
    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const u = document.getElementById('loginUsername').value.trim();
        const p = document.getElementById('loginPassword').value;
        const errEl = document.getElementById('loginError');

        errEl.classList.add('d-none');
        const res = await Auth.login(u, p);
        if (res.success) {
          const modalInstance = bootstrap.Modal.getInstance(document.getElementById('loginModal'));
          if (modalInstance) modalInstance.hide();
          this.showToast(`Welcome back, ${res.user.name}!`, 'success');
          setTimeout(() => window.location.reload(), 300);
        } else {
          errEl.textContent = res.message || 'Invalid credentials.';
          errEl.classList.remove('d-none');
        }
      });
    }



    // Logout Buttons
    ['logoutBtn', 'sidebarLogoutBtn'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('click', (e) => {
          e.preventDefault();
          Auth.logout();
        });
      }
    });

    // Expense Form Submit
    const expenseForm = document.getElementById('expenseForm');
    if (expenseForm) {
      expenseForm.addEventListener('submit', (e) => this.handleExpenseSubmit(e));
    }

    // Receipt File Preview
    const receiptInput = document.getElementById('receiptInput');
    if (receiptInput) {
      receiptInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        const preview = document.getElementById('receiptPreviewContainer');
        if (file) {
          if (file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onload = (evt) => {
              preview.innerHTML = `<img src="${evt.target.result}" class="receipt-preview-img" alt="Preview">`;
            };
            reader.readAsDataURL(file);
          } else if (file.type === 'application/pdf') {
            preview.innerHTML = `<div class="p-2 border rounded text-primary"><i class="fa-solid fa-file-pdf me-2 fs-4"></i> PDF Document Selected (${(file.size / 1024).toFixed(1)} KB)</div>`;
          }
        } else {
          preview.innerHTML = '';
        }
      });
    }

    // Select All Checkbox
    const selectAllCheck = document.getElementById('selectAllExpenses');
    if (selectAllCheck) {
      selectAllCheck.addEventListener('change', (e) => {
        const isChecked = e.target.checked;
        document.querySelectorAll('.expense-checkbox').forEach(cb => {
          cb.checked = isChecked;
        });
        this.updateBulkDeleteVisibility();
      });
    }
  },

  handleGlobalSearch(val) {
    const searchInput = document.getElementById('filterSearch');
    if (searchInput) searchInput.value = val;
    if (this.currentView !== 'expense-list') {
      this.switchView('expense-list');
    }
    this.debouncedLoadExpenses();
  },

  // ==========================================================================
  // 6. CATEGORIES ENGINE
  // ==========================================================================
  async loadCategories() {
    const res = await this.apiRequest('/api/categories');
    if (res.success && Array.isArray(res.data)) {
      this.allCategories = res.data;

      const expenseCat = document.getElementById('expenseCategory');
      const filterCat = document.getElementById('filterCategory');

      if (expenseCat) {
        expenseCat.innerHTML = '<option value="">Select Category *</option>';
        res.data.forEach(c => {
          expenseCat.innerHTML += `<option value="${c.category_name}">${c.category_name}</option>`;
        });
      }

      if (filterCat) {
        const cur = filterCat.value;
        filterCat.innerHTML = '<option value="all">All Categories</option>';
        res.data.forEach(c => {
          filterCat.innerHTML += `<option value="${c.category_name}">${c.category_name}</option>`;
        });
        filterCat.value = cur || 'all';
      }
    }
  },

  async loadCategoriesManager() {
    const res = await this.apiRequest('/api/categories?includeInactive=true');
    if (res.success && Array.isArray(res.data)) {
      const tbody = document.getElementById('categoryManagementTable');
      if (!tbody) return;
      tbody.innerHTML = '';

      res.data.forEach(c => {
        const statusBadge = c.status === 'active' 
          ? '<span class="badge bg-success">Active</span>' 
          : '<span class="badge bg-secondary">Disabled</span>';

        const toggleBtn = c.status === 'active'
          ? `<button class="btn btn-sm btn-outline-warning me-1" onclick="App.toggleCategoryStatus('${c._id || c.id}', 'inactive')">Disable</button>`
          : `<button class="btn btn-sm btn-outline-success me-1" onclick="App.toggleCategoryStatus('${c._id || c.id}', 'active')">Enable</button>`;

        tbody.innerHTML += `
          <tr>
            <td><i class="fa-solid ${c.icon || 'fa-tag'} text-primary fs-5"></i></td>
            <td class="fw-bold">${c.category_name}</td>
            <td>${statusBadge}</td>
            <td><small class="text-muted">${c.is_default ? 'System Default' : 'Custom'}</small></td>
            <td class="text-center">
              <button class="btn btn-sm btn-outline-secondary me-1" onclick="App.openEditCategoryModal('${c._id || c.id}', '${c.category_name}', '${c.icon || ''}')">
                <i class="fa-solid fa-pen"></i> Edit
              </button>
              ${toggleBtn}
            </td>
          </tr>
        `;
      });
    }
  },

  openAddCategoryModal() {
    document.getElementById('categoryEditId').value = '';
    document.getElementById('categoryModalTitle').textContent = 'Add New Category';
    document.getElementById('categoryModalName').value = '';
    document.getElementById('categoryModalIcon').value = 'fa-tag';
    new bootstrap.Modal(document.getElementById('categoryModal')).show();
  },

  openEditCategoryModal(id, name, icon) {
    document.getElementById('categoryEditId').value = id;
    document.getElementById('categoryModalTitle').textContent = 'Edit Category';
    document.getElementById('categoryModalName').value = name;
    document.getElementById('categoryModalIcon').value = icon || 'fa-tag';
    new bootstrap.Modal(document.getElementById('categoryModal')).show();
  },

  async saveCategoryModal() {
    const id = document.getElementById('categoryEditId').value;
    const category_name = document.getElementById('categoryModalName').value.trim();
    const icon = document.getElementById('categoryModalIcon').value.trim();

    if (!category_name) {
      this.showToast('Please enter category name.', 'warning');
      return;
    }

    const url = id ? `/api/categories/${id}` : '/api/categories';
    const method = id ? 'PUT' : 'POST';

    const res = await this.apiRequest(url, method, { category_name, icon });
    if (res.success) {
      this.showToast(res.message, 'success');
      bootstrap.Modal.getInstance(document.getElementById('categoryModal'))?.hide();
      this.loadCategories();
      this.loadCategoriesManager();
    } else {
      this.showToast(res.message, 'error');
    }
  },

  async toggleCategoryStatus(id, newStatus) {
    const res = await this.apiRequest(`/api/categories/${id}/status`, 'PATCH', { status: newStatus });
    if (res.success) {
      this.showToast(res.message, 'success');
      this.loadCategories();
      this.loadCategoriesManager();
    } else {
      this.showToast(res.message, 'error');
    }
  },

  // ==========================================================================
  // 7. DASHBOARD DATA & KPIS
  // ==========================================================================
  setDashboardUserFilter(userKey) {
    this.dashboardUserFilter = userKey;
    document.querySelectorAll('#adminUserFilterGroup button').forEach(b => {
      b.classList.remove('active', 'btn-primary-custom');
      b.classList.add('btn-secondary-custom');
      if (b.getAttribute('data-user') === userKey) {
        b.classList.add('active', 'btn-primary-custom');
        b.classList.remove('btn-secondary-custom');
      }
    });
    this.loadDashboardData();
  },

  async loadDashboardData() {
    let url = '/api/reports/metrics';
    if (Auth.isAdmin() && this.dashboardUserFilter !== 'all') {
      url += `?person=${encodeURIComponent(this.dashboardUserFilter)}`;
    }

    const res = await this.apiRequest(url);
    if (res.success && res.summary) {
      const s = res.summary;

      // 10 KPI Overview Stats
      const totalExpEl = document.getElementById('statTotalExpense');
      if (totalExpEl) totalExpEl.textContent = this.formatINR(s.totalExpense);

      // Primary Core Financial Cards
      const totalFundsEl = document.getElementById('statTotalFunds');
      if (totalFundsEl) totalFundsEl.textContent = `+${this.formatINR(s.totalFunds || 0)}`;

      const fundsTxEl = document.getElementById('statFundTransactionsCount');
      if (fundsTxEl) fundsTxEl.textContent = (s.totalFundTransactions || 0).toLocaleString('en-IN');

      const primaryExpEl = document.getElementById('statPrimaryTotalExpense');
      if (primaryExpEl) primaryExpEl.textContent = `-${this.formatINR(s.totalExpense || 0)}`;

      const primaryExpCountEl = document.getElementById('statPrimaryExpenseCount');
      if (primaryExpCountEl) primaryExpCountEl.textContent = (s.totalTransactions || 0).toLocaleString('en-IN');

      const availBalEl = document.getElementById('statAvailableBalance');
      if (availBalEl) {
        availBalEl.textContent = this.formatINR(s.availableBalance || 0);
        availBalEl.style.color = (s.availableBalance || 0) >= 0 ? '#3b82f6' : '#ef4444';
      }

      // Settle Up Card Widget
      const settleFundsEl = document.getElementById('statSettleFunds');
      if (settleFundsEl) settleFundsEl.textContent = `+${this.formatINR(s.totalFunds || 0)}`;

      const settleExpEl = document.getElementById('statSettleExpenses');
      if (settleExpEl) settleExpEl.textContent = `-${this.formatINR(s.totalExpense || 0)}`;

      const settleBalEl = document.getElementById('statSettleBalance');
      if (settleBalEl) settleBalEl.textContent = this.formatINR(s.availableBalance || 0);

      const settlePendingEl = document.getElementById('statSettlePending');
      if (settlePendingEl) settlePendingEl.textContent = this.formatINR(s.settlements?.pendingAmount || 0);

      const txEl = document.getElementById('statTotalTransactions') || document.getElementById('statTotalCount');
      if (txEl) txEl.textContent = (s.totalTransactions || 0).toLocaleString('en-IN');

      const monthlyExpEl = document.getElementById('statMonthlyExpense');
      if (monthlyExpEl) monthlyExpEl.textContent = this.formatINR(s.monthlyExpense);

      const monthlyBgtEl = document.getElementById('statMonthlyBudget');
      if (monthlyBgtEl) monthlyBgtEl.textContent = this.formatINR(s.budgetAmount);

      const remBgtEl = document.getElementById('statRemainingBudget');
      if (remBgtEl) remBgtEl.textContent = this.formatINR(s.remainingBudget);

      const todayExpEl = document.getElementById('statTodayExpense');
      if (todayExpEl) todayExpEl.textContent = this.formatINR(s.todayExpense);

      const avgExpEl = document.getElementById('statAvgExpense');
      if (avgExpEl) avgExpEl.textContent = this.formatINR(s.averageExpense);

      const highExpEl = document.getElementById('statHighestExpense');
      if (highExpEl) highExpEl.textContent = this.formatINR(s.highestExpense);

      // Budget Progress & Warning
      const bgtBar = document.getElementById('budgetProgressBar');
      const bgtText = document.getElementById('statBudgetPercent');
      if (bgtBar && bgtText) {
        const pct = Math.min(100, s.budgetUsagePercent || 0);
        bgtBar.style.width = `${pct}%`;
        bgtText.textContent = `${s.budgetUsagePercent}% Used • Status: ${s.budgetStatus}`;

        if (s.budgetStatus === 'Over Budget') {
          bgtBar.className = 'progress-glass-bar bg-danger';
          this.showBudgetWarning(true, `⚠️ Budget Alert: Monthly limit of ${this.formatINR(s.budgetAmount)} has been EXCEEDED!`);
        } else if (s.budgetStatus === 'Near Limit' || s.budgetStatus === 'Warning') {
          bgtBar.className = 'progress-glass-bar bg-warning';
          this.showBudgetWarning(true, `⚡ Budget Notice: ${s.budgetUsagePercent}% of monthly limit used (${this.formatINR(s.monthlyExpense)} / ${this.formatINR(s.budgetAmount)}).`);
        } else {
          bgtBar.className = 'progress-glass-bar bg-primary';
          this.showBudgetWarning(false);
        }
      }

      // Admin User Spending Summary Table
      if (Auth.isAdmin() && Array.isArray(s.userSummaries)) {
        const uTable = document.getElementById('userSummaryTableBody');
        if (uTable) {
          uTable.innerHTML = '';
          s.userSummaries.forEach(u => {
            const roleBadge = u.username === 'bhavik' || u.username === 'admin' 
              ? '<span class="badge-custom badge-admin">Admin</span>' 
              : '<span class="badge-custom badge-user">User</span>';

            uTable.innerHTML += `
              <tr>
                <td>
                  <div class="fw-bold">${u.name}</div>
                  <small class="text-muted">@${u.username}</small>
                </td>
                <td>${roleBadge}</td>
                <td class="text-center fw-semibold">${u.totalTransactions}</td>
                <td class="text-end fw-bold text-primary">${this.formatINR(u.currentMonthAmount)}</td>
                <td class="text-end fw-bold">${this.formatINR(u.totalAmount)}</td>
                <td class="text-end text-muted">${this.formatINR(u.averageExpense)}</td>
                <td class="text-end text-danger fw-semibold">${this.formatINR(u.highestExpense)}</td>
                <td><small class="text-muted">${u.lastExpenseDate}</small></td>
                <td>
                  <button class="btn btn-sm btn-outline-primary" onclick="App.filterByUserFromSummary('${u.user_id}')">
                    <i class="fa-solid fa-filter me-1"></i> Filter
                  </button>
                </td>
              </tr>
            `;
          });
        }
      }

      // Charts Render
      const catCanvas = document.getElementById('categoryChartCanvas');
      if (catCanvas) ChartManager.initCategoryChart(catCanvas, s.categoryTotals);

      const trendCanvas = document.getElementById('monthlyTrendCanvas');
      if (trendCanvas) ChartManager.initTrendChart(trendCanvas, s.monthlyTrend);

      const payCanvas = document.getElementById('paymentMethodCanvas');
      if (payCanvas) ChartManager.initPaymentChart(payCanvas, s.paymentTotals);

      const dailyCanvas = document.getElementById('dailySpendingCanvas');
      if (dailyCanvas) ChartManager.initDailyChart(dailyCanvas, s.dailyTrend);

      const compCanvas = document.getElementById('userComparisonCanvas');
      if (compCanvas && Auth.isAdmin()) {
        ChartManager.initComparisonChart(compCanvas, s.userTotals);
      }

      this.loadRecentTransactions();
    }
  },

  filterByUserFromSummary(userId) {
    this.switchView('expense-list');
    const personSelect = document.getElementById('filterPerson');
    if (personSelect) {
      personSelect.value = userId;
      this.loadExpenses();
    }
  },

  showBudgetWarning(show, msg = '') {
    const banner = document.getElementById('budgetWarningBanner');
    if (banner) {
      if (show) {
        banner.classList.remove('d-none');
        banner.querySelector('.warning-text').textContent = msg;
      } else {
        banner.classList.add('d-none');
      }
    }
  },

  async loadRecentTransactions() {
    let url = '/api/expenses?limit=6';
    if (Auth.isAdmin() && this.dashboardUserFilter !== 'all') {
      url += `&person=${encodeURIComponent(this.dashboardUserFilter)}`;
    }

    const res = await this.apiRequest(url);
    if (res.success) {
      const tbody = document.getElementById('recentTransactionsTable');
      if (!tbody) return;
      tbody.innerHTML = '';

      if (!res.data || res.data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-3">No recent transactions found.</td></tr>';
        return;
      }

      res.data.forEach(e => {
        const pmClass = (e.payment_method || 'UPI').toLowerCase().replace(/\s+/g, '');
        tbody.innerHTML += `
          <tr>
            <td>
              <div class="fw-bold cursor-pointer text-primary" onclick="App.openExpenseDetails('${e._id || e.id}')">${e.title}</div>
              <small class="text-muted">${e.expense_date} ${e.expense_time || ''}</small>
            </td>
            <td><span class="badge bg-light text-dark">${e.category}</span></td>
            <td>${e.user_name}</td>
            <td><span class="badge-custom badge-${pmClass}">${e.payment_method}</span></td>
            <td class="fw-bold text-end">${this.formatINR(e.amount)}</td>
            <td class="text-center">
              <button class="btn btn-sm btn-outline-secondary" title="View Transaction" onclick="App.openExpenseDetails('${e._id || e.id}')">
                <i class="fa-solid fa-eye"></i>
              </button>
            </td>
          </tr>
        `;
      });
    }
  },

  // ==========================================================================
  // 8. EXPENSE LIST & FILTERING
  // ==========================================================================
  applyDatePreset(preset) {
    const now = new Date();
    const customRow = document.getElementById('customDateRangeRow');
    const startInput = document.getElementById('filterStartDate');
    const endInput = document.getElementById('filterEndDate');

    if (preset === 'custom') {
      if (customRow) customRow.style.display = '';
      return;
    } else {
      if (customRow) customRow.style.display = 'none';
    }

    const formatDate = (d) => d.toISOString().slice(0, 10);

    if (preset === 'all') {
      startInput.value = '';
      endInput.value = '';
    } else if (preset === 'today') {
      startInput.value = formatDate(now);
      endInput.value = formatDate(now);
    } else if (preset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      startInput.value = formatDate(y);
      endInput.value = formatDate(y);
    } else if (preset === 'this_week') {
      const first = new Date(now);
      first.setDate(first.getDate() - first.getDay());
      startInput.value = formatDate(first);
      endInput.value = formatDate(now);
    } else if (preset === 'this_month') {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      startInput.value = formatDate(first);
      endInput.value = formatDate(now);
    } else if (preset === 'last_month') {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      startInput.value = formatDate(first);
      endInput.value = formatDate(last);
    } else if (preset === 'this_year') {
      const first = new Date(now.getFullYear(), 0, 1);
      startInput.value = formatDate(first);
      endInput.value = formatDate(now);
    }

    this.currentPage = 1;
    this.loadExpenses();
  },

  debouncedLoadExpenses() {
    clearTimeout(this.searchDebounceTimer);
    this.searchDebounceTimer = setTimeout(() => {
      this.currentPage = 1;
      this.loadExpenses();
    }, 280);
  },

  resetFilters() {
    document.getElementById('filterSearch').value = '';
    document.getElementById('filterCategory').value = 'all';
    document.getElementById('filterPayment').value = 'all';
    const person = document.getElementById('filterPerson');
    if (person) person.value = 'all';
    document.getElementById('filterDatePreset').value = 'this_month';
    this.applyDatePreset('this_month');
  },

  async loadExpenses() {
    const search = document.getElementById('filterSearch')?.value || '';
    const category = document.getElementById('filterCategory')?.value || 'all';
    const payment = document.getElementById('filterPayment')?.value || 'all';
    const person = document.getElementById('filterPerson')?.value || 'all';
    const startDate = document.getElementById('filterStartDate')?.value || '';
    const endDate = document.getElementById('filterEndDate')?.value || '';
    const sortVal = document.getElementById('filterSort')?.value || 'date_desc';

    let sortBy = 'expense_date';
    let sortOrder = 'desc';
    if (sortVal === 'date_asc') { sortBy = 'expense_date'; sortOrder = 'asc'; }
    else if (sortVal === 'amount_desc') { sortBy = 'amount'; sortOrder = 'desc'; }
    else if (sortVal === 'amount_asc') { sortBy = 'amount'; sortOrder = 'asc'; }

    const query = new URLSearchParams({
      search,
      category,
      payment_method: payment,
      person,
      startDate,
      endDate,
      sortBy,
      sortOrder,
      page: this.currentPage,
      limit: this.pageSize
    });

    const res = await this.apiRequest(`/api/expenses?${query.toString()}`);
    if (res.success) {
      this.renderExpenseTable(res.data);
      this.renderPagination(res.pagination);

      // Update Filter Status Info
      const countEl = document.getElementById('expenseResultsCount');
      const sumEl = document.getElementById('expenseResultsSum');
      if (countEl) countEl.textContent = `Showing ${res.data.length} of ${res.pagination.total} expenses`;

      const sum = (res.data || []).reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0);
      if (sumEl) sumEl.textContent = `Page Total: ${this.formatINR(sum)}`;
    }
  },

  renderExpenseTable(expenses) {
    const tbody = document.getElementById('expenseListTable');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (!expenses || expenses.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="10" class="text-center text-muted py-5">
            <i class="fa-solid fa-receipt fs-1 mb-2 d-block text-secondary opacity-50"></i>
            <h6>No expense records found</h6>
            <p class="small text-muted mb-3">Adjust your filters or add a new expense to track spending.</p>
            <button class="btn btn-sm btn-primary-custom" onclick="App.switchView('expense-entry')">
              <i class="fa-solid fa-plus me-1"></i> Add Expense
            </button>
          </td>
        </tr>
      `;
      return;
    }

    const currUser = Auth.getUser();

    expenses.forEach(e => {
      const canEdit = Auth.isAdmin() || e.user_id === (currUser ? currUser.id : '');

      const receiptBtn = e.receipt 
        ? `<button class="btn btn-sm btn-outline-primary" title="View Receipt" onclick="App.viewReceipt('${e.receipt}')"><i class="fa-solid fa-file-invoice"></i></button>` 
        : '<span class="text-muted small">-</span>';

      const actions = canEdit ? `
        <button class="btn btn-sm btn-outline-info me-1" title="View Details" onclick="App.openExpenseDetails('${e._id || e.id}')"><i class="fa-solid fa-circle-info"></i></button>
        <button class="btn btn-sm btn-outline-secondary me-1" title="Edit" onclick="App.editExpense('${e._id || e.id}')"><i class="fa-solid fa-pen-to-square"></i></button>
        <button class="btn btn-sm btn-outline-danger" title="Delete" onclick="App.deleteExpense('${e._id || e.id}')"><i class="fa-solid fa-trash"></i></button>
      ` : `
        <button class="btn btn-sm btn-outline-info" title="View Details" onclick="App.openExpenseDetails('${e._id || e.id}')"><i class="fa-solid fa-circle-info"></i></button>
      `;

      const pmClass = (e.payment_method || 'UPI').toLowerCase().replace(/\s+/g, '');

      tbody.innerHTML += `
        <tr>
          <td><input type="checkbox" class="form-check-input expense-checkbox" value="${e._id || e.id}" onchange="App.updateBulkDeleteVisibility()"></td>
          <td class="fw-semibold cursor-pointer text-primary" onclick="App.openExpenseDetails('${e._id || e.id}')">${e.expense_id}</td>
          <td>${e.expense_date}<br><small class="text-muted">${e.expense_time || ''}</small></td>
          <td><span class="fw-semibold">${e.user_name}</span></td>
          <td>
            <div class="fw-bold cursor-pointer" onclick="App.openExpenseDetails('${e._id || e.id}')">${e.title}</div>
            <small class="text-muted">${e.vendor || ''}</small>
          </td>
          <td><span class="badge bg-light text-dark">${e.category}</span></td>
          <td class="fw-bold text-end">${this.formatINR(e.amount)}</td>
          <td><span class="badge-custom badge-${pmClass}">${e.payment_method}</span></td>
          <td class="text-center">${receiptBtn}</td>
          <td class="text-center text-nowrap">${actions}</td>
        </tr>
      `;
    });
  },

  renderPagination(pagination) {
    const container = document.getElementById('expensePagination');
    const status = document.getElementById('paginationStatus');
    if (!container) return;
    container.innerHTML = '';

    if (status) status.textContent = `Page ${pagination.page} of ${pagination.pages || 1} (${pagination.total} total)`;

    if (pagination.pages <= 1) return;

    // Previous Button
    const prevDisabled = pagination.page <= 1 ? 'disabled' : '';
    container.innerHTML += `
      <li class="page-item ${prevDisabled}">
        <button class="page-link" onclick="App.goToPage(${pagination.page - 1})"><i class="fa-solid fa-chevron-left"></i></button>
      </li>
    `;

    for (let i = 1; i <= pagination.pages; i++) {
      if (i === 1 || i === pagination.pages || (i >= pagination.page - 2 && i <= pagination.page + 2)) {
        const activeClass = i === pagination.page ? 'active' : '';
        container.innerHTML += `
          <li class="page-item ${activeClass}">
            <button class="page-link" onclick="App.goToPage(${i})">${i}</button>
          </li>
        `;
      }
    }

    // Next Button
    const nextDisabled = pagination.page >= pagination.pages ? 'disabled' : '';
    container.innerHTML += `
      <li class="page-item ${nextDisabled}">
        <button class="page-link" onclick="App.goToPage(${pagination.page + 1})"><i class="fa-solid fa-chevron-right"></i></button>
      </li>
    `;
  },

  goToPage(page) {
    this.currentPage = page;
    this.loadExpenses();
  },

  // ==========================================================================
  // 9. EXPENSE DETAILS MODAL
  // ==========================================================================
  async openExpenseDetails(id) {
    const res = await this.apiRequest(`/api/expenses/${id}`);
    if (res.success && res.data) {
      const e = res.data;
      const currUser = Auth.getUser();
      const canEdit = Auth.isAdmin() || e.user_id === (currUser ? currUser.id : '');

      document.getElementById('detailModalTitle').innerHTML = `
        <span class="text-primary">${e.expense_id}</span> - ${e.title}
      `;

      let receiptHtml = '<p class="text-muted small">No receipt uploaded for this transaction.</p>';
      if (e.receipt) {
        if (e.receipt.endsWith('.pdf') || e.receipt.includes('application/pdf')) {
          receiptHtml = `
            <div class="mt-2">
              <a href="${e.receipt}" target="_blank" class="btn btn-sm btn-outline-primary">
                <i class="fa-solid fa-file-pdf me-1"></i> Open PDF Receipt
              </a>
            </div>
          `;
        } else {
          receiptHtml = `
            <div class="mt-2 text-center">
              <img src="${e.receipt}" class="img-fluid rounded border shadow-sm" style="max-height: 240px;" alt="Receipt">
              <div class="mt-2">
                <a href="${e.receipt}" target="_blank" class="btn btn-sm btn-outline-secondary">
                  <i class="fa-solid fa-arrow-up-right-from-square me-1"></i> Open Full Image
                </a>
              </div>
            </div>
          `;
        }
      }

      const body = document.getElementById('expenseDetailsBody');
      body.innerHTML = `
        <div class="row g-3">
          <div class="col-md-6">
            <span class="text-muted small">Amount</span>
            <h4 class="fw-bold text-primary mb-0">${this.formatINR(e.amount)}</h4>
          </div>
          <div class="col-md-6">
            <span class="text-muted small">Category</span>
            <div><span class="badge bg-light text-dark fs-6">${e.category}</span></div>
          </div>
          <div class="col-md-4">
            <span class="text-muted small">Date & Time</span>
            <div class="fw-semibold">${e.expense_date} ${e.expense_time || ''}</div>
          </div>
          <div class="col-md-4">
            <span class="text-muted small">Payment Method</span>
            <div class="fw-semibold">${e.payment_method}</div>
          </div>
          <div class="col-md-4">
            <span class="text-muted small">Recorded By</span>
            <div class="fw-semibold">${e.user_name}</div>
          </div>
          <div class="col-md-6">
            <span class="text-muted small">Vendor / Payee</span>
            <div>${e.vendor || '-'}</div>
          </div>
          <div class="col-md-6">
            <span class="text-muted small">Location</span>
            <div>${e.location || '-'}</div>
          </div>
          <div class="col-12">
            <span class="text-muted small">Description</span>
            <div class="p-2 bg-light rounded">${e.description || 'No description provided.'}</div>
          </div>
          <div class="col-12">
            <span class="text-muted small">Notes</span>
            <div class="p-2 bg-light rounded">${e.notes || 'No extra notes.'}</div>
          </div>
          <div class="col-12">
            <span class="text-muted small">Receipt Document</span>
            ${receiptHtml}
          </div>
          <div class="col-12 text-muted small border-top pt-2">
            Created: ${new Date(e.created_at).toLocaleString()} | Updated: ${new Date(e.updated_at || e.created_at).toLocaleString()}
          </div>
        </div>
      `;

      const footer = document.getElementById('expenseDetailsFooter');
      if (footer) {
        footer.innerHTML = `
          ${canEdit ? `
            <button class="btn btn-primary-custom btn-sm" onclick="App.editExpense('${e._id || e.id}'); bootstrap.Modal.getInstance(document.getElementById('expenseDetailsModal')).hide();">
              <i class="fa-solid fa-pen-to-square me-1"></i> Edit
            </button>
            <button class="btn btn-danger-custom btn-sm" onclick="App.deleteExpense('${e._id || e.id}'); bootstrap.Modal.getInstance(document.getElementById('expenseDetailsModal')).hide();">
              <i class="fa-solid fa-trash me-1"></i> Delete
            </button>
          ` : ''}
          <button class="btn btn-secondary-custom btn-sm" data-bs-dismiss="modal">Close</button>
        `;
      }

      new bootstrap.Modal(document.getElementById('expenseDetailsModal')).show();
    }
  },

  // ==========================================================================
  // 10. ADD / EDIT / DELETE EXPENSE
  // ==========================================================================
  async handleExpenseSubmit(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSaveExpense') || document.getElementById('expenseSubmitBtn');
    const originalText = btn ? btn.innerHTML : 'Save';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-1"></i> Saving expense...';
    }

    const form = document.getElementById('expenseForm');
    const formData = new FormData(form);

    let url = '/api/expenses';
    let method = 'POST';

    if (this.currentExpenseId) {
      url = `/api/expenses/${this.currentExpenseId}`;
      method = 'PUT';
    }

    const res = await this.apiRequest(url, method, formData, true);
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalText;
    }

    if (res.success) {
      this.showToast(res.message, 'success');
      this.resetExpenseForm();
      this.switchView('expense-list');
      this.loadDashboardData();
    } else {
      this.showToast(res.message || 'Error saving expense.', 'error');
    }
  },

  resetExpenseForm() {
    this.currentExpenseId = null;
    const form = document.getElementById('expenseForm');
    if (form) form.reset();
    const titleEl = document.getElementById('expenseFormTitle');
    if (titleEl) titleEl.textContent = 'Add New Expense Entry';
    const preview = document.getElementById('receiptPreviewContainer');
    if (preview) preview.innerHTML = '';
    this.initDateDefaults();
  },

  async editExpense(id) {
    const res = await this.apiRequest(`/api/expenses/${id}`);
    if (res.success && res.data) {
      const e = res.data;
      this.currentExpenseId = id;
      const titleEl = document.getElementById('expenseFormTitle');
      if (titleEl) titleEl.textContent = `Edit Expense (${e.expense_id})`;

      if (document.getElementById('expenseTitle')) document.getElementById('expenseTitle').value = e.title;
      if (document.getElementById('expenseAmount')) document.getElementById('expenseAmount').value = e.amount;
      if (document.getElementById('expenseCategory')) document.getElementById('expenseCategory').value = e.category;
      
      const pmSelect = document.getElementById('expensePaymentMethod') || document.getElementById('expensePayment');
      if (pmSelect) pmSelect.value = e.payment_method || 'UPI';

      if (document.getElementById('expenseDate')) document.getElementById('expenseDate').value = e.expense_date;
      if (document.getElementById('expenseTime')) document.getElementById('expenseTime').value = e.expense_time || '';
      if (document.getElementById('expenseVendor')) document.getElementById('expenseVendor').value = e.vendor || '';
      if (document.getElementById('expenseLocation')) document.getElementById('expenseLocation').value = e.location || '';
      if (document.getElementById('expenseDescription')) document.getElementById('expenseDescription').value = e.description || '';
      if (document.getElementById('expenseNotes')) document.getElementById('expenseNotes').value = e.notes || '';

      const preview = document.getElementById('receiptPreviewContainer');
      if (preview) {
        if (e.receipt) {
          preview.innerHTML = `<div class="mt-2 text-muted small">Current receipt: <a href="${e.receipt}" target="_blank">View File</a> (Upload new file to replace)</div>`;
        } else {
          preview.innerHTML = '';
        }
      }

      this.switchView('expense-entry');
    }
  },

  async deleteExpense(id, btnElement = null) {
    if (!id) return;
    const confirmMsg = "Delete Expense?\n\nThis action permanently deletes this expense record from the database.\nIt cannot be recovered.\n\nClick OK to confirm permanent deletion.";
    if (!confirm(confirmMsg)) return;

    // Double delete protection: disable button and show indicator
    const btn = btnElement || document.querySelector(`button[onclick*="deleteExpense('${id}')"]`);
    let originalHtml = '';
    if (btn) {
      originalHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm" role="status"></span> Deleting...';
    }

    try {
      const res = await this.apiRequest(`/api/expenses/${id}`, 'DELETE');
      if (res && res.success) {
        this.showToast(res.message || 'Expense deleted permanently.', 'success');
        await Promise.all([
          this.loadExpenses(),
          this.loadDashboardData()
        ]);
      } else {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = originalHtml;
        }
        this.showToast(res?.message || 'Unable to delete expense. Please try again.', 'error');
      }
    } catch (err) {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
      }
      this.showToast('Unable to delete expense. Please check connection and try again.', 'error');
    }
  },

  async eraseAllExpenses() {
    const confirmMsg = Auth.isAdmin() 
      ? '⚠️ PERMANENT ERASE: Are you sure you want to permanently delete ALL matching expense records in the database? This action cannot be undone!'
      : '⚠️ PERMANENT ERASE: Are you sure you want to permanently delete ALL of your expense records in the database? This action cannot be undone!';

    if (!confirm(confirmMsg)) return;

    try {
      const res = await this.apiRequest('/api/expenses/clear-all', 'DELETE');
      if (res && res.success) {
        this.showToast(res.message || 'All expenses permanently erased.', 'success');
        await Promise.all([
          this.loadExpenses(),
          this.loadDashboardData()
        ]);
      } else {
        this.showToast(res?.message || 'Unable to erase records.', 'error');
      }
    } catch (err) {
      this.showToast('Unable to erase records. Please try again.', 'error');
    }
  },

  updateBulkDeleteVisibility() {
    const selected = Array.from(document.querySelectorAll('.expense-checkbox:checked')).map(cb => cb.value);
    const btn = document.getElementById('btnBulkDelete');
    if (btn) {
      btn.style.display = selected.length > 0 ? '' : 'none';
      const countEl = document.getElementById('bulkDeleteCount');
      if (countEl) countEl.textContent = selected.length;
      btn.innerHTML = `<i class="fa-solid fa-trash me-1"></i> Bulk Delete (${selected.length})`;
    }
  },

  async executeBulkDelete() {
    const selected = Array.from(document.querySelectorAll('.expense-checkbox:checked')).map(cb => cb.value);
    if (selected.length === 0) return;

    const confirmMsg = `Delete ${selected.length} Expense Record(s)?\n\nThis action permanently deletes these ${selected.length} records from the database.\nIt cannot be recovered.\n\nClick OK to confirm permanent deletion.`;
    if (!confirm(confirmMsg)) return;

    const btn = document.getElementById('btnBulkDelete');
    let origHtml = '';
    if (btn) {
      origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Deleting...';
    }

    try {
      const res = await this.apiRequest('/api/expenses/bulk', 'DELETE', { ids: selected });
      if (res && res.success) {
        this.showToast(res.message || 'Records permanently deleted.', 'success');
        const selectAll = document.getElementById('selectAllExpenses');
        if (selectAll) selectAll.checked = false;
        await Promise.all([
          this.loadExpenses(),
          this.loadDashboardData()
        ]);
        this.updateBulkDeleteVisibility();
      } else {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = origHtml;
        }
        this.showToast(res?.message || 'Unable to bulk delete records.', 'error');
      }
    } catch (err) {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
      this.showToast('Unable to bulk delete records. Please try again.', 'error');
    }
  },

  viewReceipt(receiptUrl) {
    const container = document.getElementById('receiptModalContent');
    if (receiptUrl.endsWith('.pdf') || receiptUrl.includes('application/pdf')) {
      container.innerHTML = `
        <div class="py-4">
          <i class="fa-solid fa-file-pdf fs-1 text-danger mb-3 d-block"></i>
          <h6>PDF Receipt Document</h6>
          <a href="${receiptUrl}" target="_blank" class="btn btn-primary-custom mt-2">
            <i class="fa-solid fa-arrow-up-right-from-square me-1"></i> Open PDF in New Tab
          </a>
        </div>
      `;
    } else {
      container.innerHTML = `<img src="${receiptUrl}" class="img-fluid rounded border shadow-sm" style="max-height: 500px;" alt="Receipt">`;
    }
    new bootstrap.Modal(document.getElementById('receiptModal')).show();
  },

  // ==========================================================================
  // 11. BUDGET MANAGEMENT
  // ==========================================================================
  async loadBudgetData() {
    const monthPicker = document.getElementById('budgetMonthPicker');
    const selectedMonth = monthPicker ? monthPicker.value : new Date().toISOString().slice(0, 7);

    const res = await this.apiRequest(`/api/budgets?month=${encodeURIComponent(selectedMonth)}`);
    if (res.success) {
      document.getElementById('budgetAmountInput').value = res.budget_amount;
      document.getElementById('budgetViewTotal').textContent = this.formatINR(res.budget_amount);
      document.getElementById('budgetViewSpent').textContent = this.formatINR(res.total_spent);
      document.getElementById('budgetViewRemaining').textContent = this.formatINR(res.remaining_budget);

      const badge = document.getElementById('budgetViewStatusBadge');
      if (badge) {
        badge.textContent = res.status;
        badge.className = `badge ${res.status === 'Over Budget' ? 'bg-danger' : (res.status === 'Safe' ? 'bg-success' : 'bg-warning')}`;
      }

      const bar = document.getElementById('budgetViewProgressBar');
      if (bar) {
        bar.style.width = `${Math.min(100, res.budget_usage_percent)}%`;
        bar.className = `progress-glass-bar ${res.status === 'Over Budget' ? 'bg-danger' : (res.status === 'Safe' ? 'bg-primary' : 'bg-warning')}`;
      }

      document.getElementById('budgetViewPercentText').textContent = `${res.budget_usage_percent}% of budget spent for ${res.month}`;
    }
  },

  async saveBudget() {
    const monthPicker = document.getElementById('budgetMonthPicker');
    const month = monthPicker ? monthPicker.value : new Date().toISOString().slice(0, 7);
    const amount = document.getElementById('budgetAmountInput').value;
    const targetUser = document.getElementById('budgetTargetUser')?.value || 'global';

    if (!amount || parseFloat(amount) < 0) {
      this.showToast('Please enter a valid positive budget amount.', 'warning');
      return;
    }

    const res = await this.apiRequest('/api/budgets', 'POST', {
      month,
      budget_amount: amount,
      user_id: targetUser
    });

    if (res.success) {
      this.showToast(res.message, 'success');
      this.loadBudgetData();
      this.loadDashboardData();
    } else {
      this.showToast(res.message, 'error');
    }
  },

  // ==========================================================================
  // 12. REPORTS & SUMMARIES
  // ==========================================================================
  async loadReportsData() {
    const res = await this.apiRequest('/api/reports/metrics');
    if (res.success && res.summary) {
      const s = res.summary;
      document.getElementById('repTotalSpending').textContent = this.formatINR(s.totalExpense);
      document.getElementById('repTotalTx').textContent = `${s.totalTransactions} transactions`;
      document.getElementById('repAvgSpending').textContent = this.formatINR(s.averageExpense);
      document.getElementById('repHighestSpending').textContent = this.formatINR(s.highestExpense);
      document.getElementById('repLowestSpending').textContent = this.formatINR(s.lowestExpense);

      // Category breakdown table
      const catTable = document.getElementById('reportCategoryTable');
      if (catTable) {
        catTable.innerHTML = '';
        const total = s.totalExpense || 1;
        Object.entries(s.categoryTotals || {}).sort((a, b) => b[1] - a[1]).forEach(([cat, amt]) => {
          const pct = Math.round((amt / total) * 100);
          catTable.innerHTML += `
            <tr>
              <td class="fw-bold">${cat}</td>
              <td class="text-end fw-semibold">${this.formatINR(amt)}</td>
              <td class="text-end">${pct}%</td>
            </tr>
          `;
        });
      }

      // Monthly breakdown table
      const monthTable = document.getElementById('reportMonthlyTable');
      if (monthTable) {
        monthTable.innerHTML = '';
        Object.entries(s.monthlyTrend || {}).sort().reverse().forEach(([m, amt]) => {
          monthTable.innerHTML += `
            <tr>
              <td class="fw-bold">${m}</td>
              <td class="text-end fw-semibold text-primary">${this.formatINR(amt)}</td>
            </tr>
          `;
        });
      }
    }
  },

  // ==========================================================================
  // 13. USER MANAGEMENT (ADMIN)
  // ==========================================================================
  async loadUsers() {
    const res = await this.apiRequest('/api/users');
    if (res.success && Array.isArray(res.data)) {
      const tbody = document.getElementById('userManagementTable');
      if (tbody) {
        tbody.innerHTML = '';
        res.data.forEach(u => {
          const roleBadge = u.role === 'admin' 
            ? '<span class="badge-custom badge-admin">Admin</span>' 
            : '<span class="badge-custom badge-user">User</span>';

          const statusBadge = u.status === 'active' 
            ? '<span class="badge bg-success">Active</span>' 
            : '<span class="badge bg-danger">Disabled</span>';

          const toggleBtn = u.status === 'active'
            ? `<button class="btn btn-sm btn-outline-warning me-1" onclick="App.toggleUserStatus('${u._id || u.id}', 'disabled')">Disable</button>`
            : `<button class="btn btn-sm btn-outline-success me-1" onclick="App.toggleUserStatus('${u._id || u.id}', 'active')">Enable</button>`;

          tbody.innerHTML += `
            <tr>
              <td>
                <div class="fw-bold">${u.name}</div>
                <small class="text-muted">@${u.username}</small>
              </td>
              <td>${u.email}</td>
              <td>${u.mobile || '-'}</td>
              <td>${roleBadge}</td>
              <td>${statusBadge}</td>
              <td class="text-center">${u.totalExpenses || 0}</td>
              <td class="text-end fw-bold">${this.formatINR(u.totalSpending || 0)}</td>
              <td class="text-center text-nowrap">
                <button class="btn btn-sm btn-outline-secondary me-1" title="Edit Information" onclick="App.openEditUserModal('${u._id || u.id}', '${u.name}', '${u.email}', '${u.mobile || ''}', '${u.role}')">
                  <i class="fa-solid fa-pen"></i>
                </button>
                ${toggleBtn}
                <button class="btn btn-sm btn-outline-info" title="Reset Password" onclick="App.openResetPasswordModal('${u._id || u.id}')">
                  <i class="fa-solid fa-key"></i>
                </button>
              </td>
            </tr>
          `;
        });
      }

      // Populate filter person select for admin
      const filterPerson = document.getElementById('filterPerson');
      if (filterPerson) {
        const cur = filterPerson.value;
        filterPerson.innerHTML = '<option value="all">All Users</option>';
        res.data.forEach(u => {
          filterPerson.innerHTML += `<option value="${u._id || u.id}">${u.name} (@${u.username})</option>`;
        });
        filterPerson.value = cur || 'all';
      }
    }
  },

  openAddUserModal() {
    const form = document.getElementById('addUserForm');
    if (form) form.reset();
    const modalEl = document.getElementById('addUserModal');
    if (modalEl) new bootstrap.Modal(modalEl).show();
  },

  async submitNewUser() {
    const name = document.getElementById('newUserName').value.trim();
    const email = document.getElementById('newUserEmail').value.trim();
    const mobile = document.getElementById('newUserMobile').value.trim();
    const username = document.getElementById('newUserUsername').value.trim();
    const password = document.getElementById('newUserPassword').value;
    const role = document.getElementById('newUserRole').value;

    const res = await this.apiRequest('/api/users', 'POST', { name, email, mobile, username, password, role });
    if (res.success) {
      this.showToast(res.message, 'success');
      bootstrap.Modal.getInstance(document.getElementById('addUserModal'))?.hide();
      document.getElementById('addUserForm').reset();
      this.loadUsers();
    } else {
      this.showToast(res.message, 'error');
    }
  },

  openEditUserModal(id, name, email, mobile, role) {
    document.getElementById('editUserId').value = id;
    document.getElementById('editUserName').value = name;
    document.getElementById('editUserEmail').value = email;
    document.getElementById('editUserMobile').value = mobile;
    document.getElementById('editUserRole').value = role;
    new bootstrap.Modal(document.getElementById('editUserModal')).show();
  },

  async submitEditUser() {
    const id = document.getElementById('editUserId').value;
    const name = document.getElementById('editUserName').value.trim();
    const email = document.getElementById('editUserEmail').value.trim();
    const mobile = document.getElementById('editUserMobile').value.trim();
    const role = document.getElementById('editUserRole').value;

    const res = await this.apiRequest(`/api/users/${id}`, 'PUT', { name, email, mobile, role });
    if (res.success) {
      this.showToast(res.message, 'success');
      bootstrap.Modal.getInstance(document.getElementById('editUserModal'))?.hide();
      this.loadUsers();
    } else {
      this.showToast(res.message, 'error');
    }
  },

  async toggleUserStatus(userId, status) {
    const res = await this.apiRequest(`/api/users/${userId}/status`, 'PATCH', { status });
    if (res.success) {
      this.showToast(res.message, 'success');
      this.loadUsers();
    } else {
      this.showToast(res.message, 'error');
    }
  },

  openResetPasswordModal(userId) {
    document.getElementById('resetUserId').value = userId;
    document.getElementById('resetNewPassword').value = '';
    new bootstrap.Modal(document.getElementById('resetPasswordModal')).show();
  },

  async submitResetPassword() {
    const id = document.getElementById('resetUserId').value;
    const newPassword = document.getElementById('resetNewPassword').value;

    if (!newPassword || newPassword.length < 4) {
      this.showToast('Password must be at least 4 characters long.', 'warning');
      return;
    }

    const res = await this.apiRequest(`/api/users/${id}/reset-password`, 'POST', { newPassword });
    if (res.success) {
      this.showToast(res.message, 'success');
      bootstrap.Modal.getInstance(document.getElementById('resetPasswordModal'))?.hide();
    } else {
      this.showToast(res.message, 'error');
    }
  },

  // ==========================================================================
  // 14. PROFILE & SECURITY
  // ==========================================================================
  loadProfile() {
    const user = Auth.getUser();
    if (!user) return;
    document.getElementById('profileName').value = user.name || '';
    document.getElementById('profileUsername').value = user.username || '';
    document.getElementById('profileEmail').value = user.email || '';
    document.getElementById('profileMobile').value = user.mobile || '';
    document.getElementById('profileRole').value = user.role === 'admin' ? 'Main Admin' : 'Sub-Account (User)';
  },

  async submitProfileUpdate() {
    const name = document.getElementById('profileName').value.trim();
    const email = document.getElementById('profileEmail').value.trim();
    const mobile = document.getElementById('profileMobile').value.trim();

    const res = await this.apiRequest('/api/auth/profile', 'PUT', { name, email, mobile });
    if (res.success && res.user) {
      this.showToast(res.message, 'success');
      Auth.updateLocalUser(res.user);
      this.loadProfile();
    } else {
      this.showToast(res.message, 'error');
    }
  },

  async submitChangePassword() {
    const oldPassword = document.getElementById('pwdCurrent').value;
    const newPassword = document.getElementById('pwdNew').value;
    const confirmPassword = document.getElementById('pwdConfirm').value;

    if (newPassword !== confirmPassword) {
      this.showToast('New passwords do not match.', 'warning');
      return;
    }

    const res = await this.apiRequest('/api/auth/change-password', 'POST', {
      oldPassword,
      newPassword,
      confirmPassword
    });

    if (res.success) {
      this.showToast(res.message, 'success');
      document.getElementById('changePasswordForm').reset();
    } else {
      this.showToast(res.message, 'error');
    }
  },

  // ==========================================================================
  // FUNDS / MONEY IN ENGINE
  // ==========================================================================
  allFundsCache: [],

  openAddFundModal(fund = null) {
    const editIdEl = document.getElementById('fundEditId');
    const amtEl = document.getElementById('fundAmountInput');
    const personEl = document.getElementById('fundPersonInput');
    const dateEl = document.getElementById('fundDateInput');
    const notesEl = document.getElementById('fundNotesInput');
    const titleEl = document.getElementById('fundModalTitle');
    const submitBtn = document.getElementById('fundSubmitBtn');

    if (fund) {
      if (editIdEl) editIdEl.value = fund._id || fund.id || fund.fund_id;
      if (amtEl) amtEl.value = fund.amount || '';
      if (personEl) personEl.value = fund.person_name || '';
      if (dateEl) dateEl.value = fund.fund_date || new Date().toISOString().slice(0, 10);
      if (notesEl) notesEl.value = fund.notes || '';
      if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-pen-to-square text-success me-2"></i>Edit Fund Entry (${fund.fund_id || ''})`;
      if (submitBtn) submitBtn.innerHTML = `<i class="fa-solid fa-check me-1"></i> Update Fund`;
    } else {
      if (editIdEl) editIdEl.value = '';
      if (amtEl) amtEl.value = '';
      if (personEl) personEl.value = '';
      if (dateEl) dateEl.value = new Date().toISOString().slice(0, 10);
      if (notesEl) notesEl.value = '';
      if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-arrow-down-left text-success me-2"></i>Add Fund (Money In)`;
      if (submitBtn) submitBtn.innerHTML = `<i class="fa-solid fa-plus me-1"></i> Save Fund Entry`;
    }

    const modalEl = document.getElementById('addFundModal');
    if (modalEl && window.bootstrap) {
      const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
      modal.show();
    }
  },

  async submitFundForm() {
    const editId = document.getElementById('fundEditId')?.value;
    const amount = parseFloat(document.getElementById('fundAmountInput')?.value);
    const person_name = document.getElementById('fundPersonInput')?.value.trim();
    const fund_date = document.getElementById('fundDateInput')?.value;
    const notes = document.getElementById('fundNotesInput')?.value.trim();

    if (isNaN(amount) || amount <= 0) {
      this.showToast('Please enter a valid positive fund amount.', 'warning');
      return;
    }
    if (!person_name) {
      this.showToast('Please enter the person name.', 'warning');
      return;
    }
    if (!fund_date) {
      this.showToast('Please select a valid date.', 'warning');
      return;
    }

    const payload = { amount, person_name, fund_date, notes };
    let res;
    if (editId) {
      res = await this.apiRequest(`/api/funds/${editId}`, 'PUT', payload);
    } else {
      res = await this.apiRequest('/api/funds', 'POST', payload);
    }

    if (res.success) {
      this.showToast(res.message || 'Fund entry saved successfully in MongoDB Atlas.', 'success');
      const modalEl = document.getElementById('addFundModal');
      if (modalEl && window.bootstrap) {
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
      }
      this.loadDashboardData();
      if (this.currentView === 'funds') this.loadFunds();
    } else {
      this.showToast(res.message || 'Failed to save fund record.', 'error');
    }
  },

  debounceFundsSearch() {
    clearTimeout(this.fundsSearchDebounce);
    this.fundsSearchDebounce = setTimeout(() => this.loadFunds(), 300);
  },

  resetFundsFilters() {
    const sInput = document.getElementById('fundsSearchInput');
    const dStart = document.getElementById('fundsStartDate');
    const dEnd = document.getElementById('fundsEndDate');
    if (sInput) sInput.value = '';
    if (dStart) dStart.value = '';
    if (dEnd) dEnd.value = '';
    this.loadFunds();
  },

  async loadFunds() {
    let url = '/api/funds?limit=100';
    const search = document.getElementById('fundsSearchInput')?.value.trim();
    const startDate = document.getElementById('fundsStartDate')?.value;
    const endDate = document.getElementById('fundsEndDate')?.value;

    if (search) url += `&search=${encodeURIComponent(search)}`;
    if (startDate) url += `&startDate=${startDate}`;
    if (endDate) url += `&endDate=${endDate}`;

    const res = await this.apiRequest(url);
    const tbody = document.getElementById('fundsTableBody');
    const totalEl = document.getElementById('fundsViewTotalAmt');
    const countEl = document.getElementById('fundsViewCount');

    if (res.success && Array.isArray(res.funds)) {
      this.allFundsCache = res.funds;
      if (totalEl) totalEl.textContent = `+${this.formatINR(res.totalAmount || 0)}`;
      if (countEl) countEl.textContent = (res.totalCount || 0).toLocaleString('en-IN');

      if (!tbody) return;
      if (res.funds.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center py-5 text-muted">No fund records found. Click "+ Add Fund" to record incoming funds.</td></tr>`;
        return;
      }

      tbody.innerHTML = res.funds.map(f => `
        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
          <td class="py-3 px-4 fw-semibold text-muted small">${f.fund_id || f.id}</td>
          <td class="py-3"><div class="fw-semibold text-white">${this.escapeHTML(f.person_name)}</div></td>
          <td class="py-3 text-muted small">${this.formatDate(f.fund_date)}</td>
          <td class="py-3"><span class="badge py-2 px-3 rounded-pill" style="background: rgba(16, 185, 129, 0.2); color: #10b981; font-weight: 700;">+${this.formatINR(f.amount)}</span></td>
          <td class="py-3 text-muted small" style="max-width: 200px;">${this.escapeHTML(f.notes || 'None')}</td>
          <td class="py-3 text-muted small"><i class="fa-solid fa-user-circle me-1"></i>${this.escapeHTML(f.created_by || f.user_name || 'Admin')}</td>
          <td class="py-3 px-4 text-end">
            <div class="btn-group btn-group-sm">
              <button class="btn btn-outline-secondary border-0" title="Edit Fund" onclick="App.editFund('${f._id || f.id}')">
                <i class="fa-solid fa-pen-to-square"></i>
              </button>
              <button class="btn btn-outline-danger border-0" title="Delete Fund" onclick="App.deleteFund('${f._id || f.id}', '${f.fund_id}', '${f.amount}', '${this.escapeHTML(f.person_name)}')">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </div>
          </td>
        </tr>
      `).join('');
    } else {
      if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-danger">Failed to load funds.</td></tr>`;
    }
  },

  editFund(id) {
    const fund = this.allFundsCache.find(f => (f._id === id || f.id === id || f.fund_id === id));
    if (fund) {
      this.openAddFundModal(fund);
    }
  },

  async deleteFund(id, fundId, amount, person) {
    const confirmMsg = `Permanently delete Fund "${fundId}"?\n\nAmount: +₹${parseFloat(amount).toLocaleString('en-IN')}\nPerson: ${person}\n\nThis deletion is permanent in MongoDB Atlas and cannot be recovered.\n\nClick OK to confirm permanent deletion.`;
    if (!window.confirm(confirmMsg)) return;

    const res = await this.apiRequest(`/api/funds/${id}`, 'DELETE');
    if (res.success) {
      this.showToast(res.message || 'Fund permanently deleted.', 'success');
      this.loadDashboardData();
      this.loadFunds();
    } else {
      this.showToast(res.message || 'Failed to delete fund.', 'error');
    }
  },

  // ==========================================================================
  // SETTLE UP ENGINE
  // ==========================================================================
  allSettlementsCache: [],

  openSettlementModal(settle = null) {
    const editIdEl = document.getElementById('settleEditId');
    const personEl = document.getElementById('settlePersonInput');
    const amtEl = document.getElementById('settleAmountInput');
    const typeEl = document.getElementById('settleTypeInput');
    const dateEl = document.getElementById('settleDateInput');
    const statusEl = document.getElementById('settleStatusInput');
    const notesEl = document.getElementById('settleNotesInput');
    const titleEl = document.getElementById('settleModalTitle');
    const submitBtn = document.getElementById('settleSubmitBtn');

    if (settle) {
      if (editIdEl) editIdEl.value = settle._id || settle.id || settle.settlement_id;
      if (personEl) personEl.value = settle.person_name || '';
      if (amtEl) amtEl.value = settle.amount || '';
      if (typeEl) typeEl.value = settle.settlement_type || 'Paid';
      if (dateEl) dateEl.value = settle.settlement_date || new Date().toISOString().slice(0, 10);
      if (statusEl) statusEl.value = settle.status || 'Settled';
      if (notesEl) notesEl.value = settle.notes || '';
      if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-pen-to-square text-primary me-2"></i>Edit Settlement (${settle.settlement_id || ''})`;
      if (submitBtn) submitBtn.innerHTML = `<i class="fa-solid fa-check me-1"></i> Update Settlement`;
    } else {
      if (editIdEl) editIdEl.value = '';
      if (personEl) personEl.value = '';
      if (amtEl) amtEl.value = '';
      if (typeEl) typeEl.value = 'Paid';
      if (dateEl) dateEl.value = new Date().toISOString().slice(0, 10);
      if (statusEl) statusEl.value = 'Settled';
      if (notesEl) notesEl.value = '';
      if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-handshake text-primary me-2"></i>New Settlement (Settle Up)`;
      if (submitBtn) submitBtn.innerHTML = `<i class="fa-solid fa-handshake me-1"></i> Save Settlement`;
    }

    const modalEl = document.getElementById('settlementModal');
    if (modalEl && window.bootstrap) {
      const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
      modal.show();
    }
  },

  async submitSettlementForm() {
    const editId = document.getElementById('settleEditId')?.value;
    const person_name = document.getElementById('settlePersonInput')?.value.trim();
    const amount = parseFloat(document.getElementById('settleAmountInput')?.value);
    const settlement_type = document.getElementById('settleTypeInput')?.value;
    const settlement_date = document.getElementById('settleDateInput')?.value;
    const status = document.getElementById('settleStatusInput')?.value;
    const notes = document.getElementById('settleNotesInput')?.value.trim();

    if (!person_name) {
      this.showToast('Please enter the person name.', 'warning');
      return;
    }
    if (isNaN(amount) || amount <= 0) {
      this.showToast('Please enter a valid positive amount.', 'warning');
      return;
    }
    if (!settlement_date) {
      this.showToast('Please select a valid date.', 'warning');
      return;
    }

    const payload = { person_name, amount, settlement_type, settlement_date, status, notes };
    let res;
    if (editId) {
      res = await this.apiRequest(`/api/settlements/${editId}`, 'PUT', payload);
    } else {
      res = await this.apiRequest('/api/settlements', 'POST', payload);
    }

    if (res.success) {
      this.showToast(res.message || 'Settlement saved successfully.', 'success');
      const modalEl = document.getElementById('settlementModal');
      if (modalEl && window.bootstrap) {
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
      }
      this.loadDashboardData();
      if (this.currentView === 'settlements') this.loadSettlements();
    } else {
      this.showToast(res.message || 'Failed to save settlement.', 'error');
    }
  },

  debounceSettlementsSearch() {
    clearTimeout(this.settleSearchDebounce);
    this.settleSearchDebounce = setTimeout(() => this.loadSettlements(), 300);
  },

  resetSettlementsFilters() {
    const sInput = document.getElementById('settleSearchInput');
    const sStat = document.getElementById('settleStatusFilter');
    const sType = document.getElementById('settleTypeFilter');
    if (sInput) sInput.value = '';
    if (sStat) sStat.value = 'all';
    if (sType) sType.value = 'all';
    this.loadSettlements();
  },

  async loadSettlements() {
    let url = '/api/settlements?';
    const search = document.getElementById('settleSearchInput')?.value.trim();
    const status = document.getElementById('settleStatusFilter')?.value;
    const type = document.getElementById('settleTypeFilter')?.value;

    if (search) url += `&search=${encodeURIComponent(search)}`;
    if (status && status !== 'all') url += `&status=${encodeURIComponent(status)}`;
    if (type && type !== 'all') url += `&settlement_type=${encodeURIComponent(type)}`;

    const res = await this.apiRequest(url);
    const tbody = document.getElementById('settlementsTableBody');
    const ledgerEl = document.getElementById('settlementsPersonLedger');

    if (res.success && Array.isArray(res.settlements)) {
      this.allSettlementsCache = res.settlements;

      // Render Person Breakdown Ledger
      if (ledgerEl && Array.isArray(res.personBreakdown) && res.personBreakdown.length > 0) {
        ledgerEl.innerHTML = `
          <h5 class="fw-bold mb-3 d-flex align-items-center gap-2" style="color: #f8fafc;">
            <i class="fa-solid fa-users text-primary"></i>
            <span>Person-Wise Settlement Ledger</span>
          </h5>
          <div class="row g-3">
            ${res.personBreakdown.map(p => `
              <div class="col-md-6 col-xl-4">
                <div class="glass-card p-3 h-100">
                  <div class="d-flex align-items-center justify-content-between mb-2">
                    <div class="d-flex align-items-center gap-2">
                      <div class="rounded-circle d-flex align-items-center justify-content-center" style="width: 34px; height: 34px; background: rgba(99, 102, 241, 0.2); color: #818cf8; font-weight: bold;">
                        ${p.person_name.charAt(0).toUpperCase()}
                      </div>
                      <h6 class="mb-0 fw-bold text-white">${this.escapeHTML(p.person_name)}</h6>
                    </div>
                    ${p.pendingCount > 0 ? `<span class="badge bg-warning-subtle text-warning border border-warning-subtle rounded-pill">${p.pendingCount} Pending</span>` : `<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill">Settled</span>`}
                  </div>
                  <div class="p-2 rounded mt-2" style="background: rgba(15, 23, 42, 0.4); font-size: 0.825rem;">
                    <div class="d-flex justify-content-between py-1"><span class="text-muted">Total Received:</span><span class="fw-semibold text-success">+${this.formatINR(p.totalReceived)}</span></div>
                    <div class="d-flex justify-content-between py-1"><span class="text-muted">Total Paid:</span><span class="fw-semibold text-danger">-${this.formatINR(p.totalPaid)}</span></div>
                    <div class="d-flex justify-content-between py-1 border-top" style="border-color: rgba(255,255,255,0.08) !important;"><span class="fw-bold text-white">Net Position:</span><span class="fw-bold ${p.net >= 0 ? 'text-primary' : 'text-danger'}">${p.net >= 0 ? `+${this.formatINR(p.net)}` : this.formatINR(p.net)}</span></div>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      } else if (ledgerEl) {
        ledgerEl.innerHTML = '';
      }

      if (!tbody) return;
      if (res.settlements.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center py-5 text-muted">No settlement records found. Click "+ New Settlement" to record one.</td></tr>`;
        return;
      }

      tbody.innerHTML = res.settlements.map(s => `
        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
          <td class="py-3 px-4 fw-semibold text-muted small">${s.settlement_id || s.id}</td>
          <td class="py-3"><div class="fw-semibold text-white">${this.escapeHTML(s.person_name)}</div></td>
          <td class="py-3"><span class="badge py-1 px-2 rounded-pill ${s.settlement_type === 'Paid' ? 'bg-danger-subtle text-danger' : 'bg-success-subtle text-success'}">${s.settlement_type === 'Paid' ? 'Paid (Out)' : 'Received (In)'}</span></td>
          <td class="py-3 fw-bold ${s.settlement_type === 'Paid' ? 'text-danger' : 'text-success'}">${s.settlement_type === 'Paid' ? `-${this.formatINR(s.amount)}` : `+${this.formatINR(s.amount)}`}</td>
          <td class="py-3 text-muted small">${this.formatDate(s.settlement_date)}</td>
          <td class="py-3">
            <button class="badge border-0 py-1 px-2 rounded-pill ${s.status === 'Settled' ? 'bg-success text-white' : 'bg-warning text-dark'}" title="Click to toggle status" onclick="App.toggleSettlementStatus('${s._id || s.id}', '${s.status}')">
              <i class="fa-solid ${s.status === 'Settled' ? 'fa-check-circle' : 'fa-clock'} me-1"></i>${s.status}
            </button>
          </td>
          <td class="py-3 text-muted small" style="max-width: 180px;">${this.escapeHTML(s.notes || 'None')}</td>
          <td class="py-3 px-4 text-end">
            <div class="btn-group btn-group-sm">
              <button class="btn btn-outline-secondary border-0" title="Edit Settlement" onclick="App.editSettlement('${s._id || s.id}')">
                <i class="fa-solid fa-pen-to-square"></i>
              </button>
              <button class="btn btn-outline-danger border-0" title="Delete Settlement" onclick="App.deleteSettlement('${s._id || s.id}', '${s.settlement_id}', '${s.amount}', '${this.escapeHTML(s.person_name)}')">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </div>
          </td>
        </tr>
      `).join('');
    } else {
      if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="text-center py-4 text-danger">Failed to load settlements.</td></tr>`;
    }
  },

  async toggleSettlementStatus(id, currentStatus) {
    const nextStatus = currentStatus === 'Pending' ? 'Settled' : 'Pending';
    const res = await this.apiRequest(`/api/settlements/${id}/status`, 'PATCH', { status: nextStatus });
    if (res.success) {
      this.showToast(`Settlement marked as ${nextStatus}.`, 'success');
      this.loadDashboardData();
      this.loadSettlements();
    } else {
      this.showToast(res.message || 'Failed to update status.', 'error');
    }
  },

  editSettlement(id) {
    const settle = this.allSettlementsCache.find(s => (s._id === id || s.id === id || s.settlement_id === id));
    if (settle) {
      this.openSettlementModal(settle);
    }
  },

  async deleteSettlement(id, settleId, amount, person) {
    const confirmMsg = `Permanently delete Settlement "${settleId}"?\n\nPerson: ${person}\nAmount: ₹${parseFloat(amount).toLocaleString('en-IN')}\n\nThis deletion is permanent in MongoDB Atlas.\n\nClick OK to confirm.`;
    if (!window.confirm(confirmMsg)) return;

    const res = await this.apiRequest(`/api/settlements/${id}`, 'DELETE');
    if (res.success) {
      this.showToast(res.message || 'Settlement deleted.', 'success');
      this.loadDashboardData();
      this.loadSettlements();
    } else {
      this.showToast(res.message || 'Failed to delete settlement.', 'error');
    }
  },

  // ==========================================================================
  // BULK IMPORT & EXPORT MODULE
  // ==========================================================================
  bulkFile: null,
  bulkSessionToken: null,

  initBulkImportExport() {
    this.populateBulkExportCategories();
  },

  populateBulkExportCategories() {
    const sel = document.getElementById('bulkExportCategory');
    if (!sel || !this.allCategories) return;
    sel.innerHTML = '<option value="all">All Categories</option>';
    this.allCategories.forEach(c => {
      const name = c.category_name || c;
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      sel.appendChild(opt);
    });
  },

  switchBulkSubTab(tab) {
    ['import', 'export', 'history'].forEach(t => {
      const btn = document.getElementById(`tabBulk${t.charAt(0).toUpperCase() + t.slice(1)}Btn`);
      const pane = document.getElementById(`bulkSubTab${t.charAt(0).toUpperCase() + t.slice(1)}`);
      if (btn) btn.classList.toggle('active', t === tab);
      if (pane) {
        if (t === tab) {
          pane.classList.remove('d-none');
          pane.classList.add('fade', 'show');
        } else {
          pane.classList.add('d-none');
          pane.classList.remove('fade', 'show');
        }
      }
    });

    if (tab === 'history') {
      this.loadBulkImportHistory();
    }
  },

  handleBulkFileSelect(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const ext = file.name.split('.').pop().toLowerCase();
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      this.showToast('Please upload .xlsx, .xls, or .csv', 'error');
      return;
    }

    this.bulkFile = file;
    this.bulkSessionToken = null;

    const info = document.getElementById('bulkSelectedFileInfo');
    const nameEl = document.getElementById('bulkFileName');
    const sizeEl = document.getElementById('bulkFileSize');
    if (info) info.classList.remove('d-none');
    if (info) info.classList.add('d-flex');
    if (nameEl) nameEl.textContent = file.name;
    if (sizeEl) sizeEl.textContent = `${(file.size / 1024).toFixed(1)} KB`;

    const confirmBtn = document.getElementById('btnConfirmBulkImport');
    if (confirmBtn) confirmBtn.disabled = true;

    this.showToast(`Selected "${file.name}". Click "Validate File" to inspect.`, 'info');
  },

  clearBulkFile() {
    this.bulkFile = null;
    this.bulkSessionToken = null;
    const fileInput = document.getElementById('bulkFileInput');
    if (fileInput) fileInput.value = '';

    const info = document.getElementById('bulkSelectedFileInfo');
    if (info) {
      info.classList.add('d-none');
      info.classList.remove('d-flex');
    }

    const previewCard = document.getElementById('bulkPreviewCard');
    if (previewCard) previewCard.classList.add('d-none');

    const confirmBtn = document.getElementById('btnConfirmBulkImport');
    if (confirmBtn) confirmBtn.disabled = true;

    ['statBulkDetected', 'statBulkValid', 'statBulkInvalid', 'statBulkDuplicate'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = '0';
    });
    const amtEl = document.getElementById('statBulkValidAmount');
    if (amtEl) amtEl.textContent = '₹0.00 valid';
  },

  async downloadExcelTemplate() {
    ExportManager.downloadWithAuth('/api/expenses/import/template', 'Expense_Import_Template.xlsx');
  },

  async downloadCsvTemplate() {
    ExportManager.downloadWithAuth('/api/expenses/import/template.csv', 'Expense_Import_Template.csv');
  },

  async validateBulkImportFile() {
    if (!this.bulkFile) {
      this.showToast('Please choose an Excel or CSV file first.', 'warning');
      return;
    }

    const btn = document.getElementById('btnValidateBulkFile');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2" role="status"></span> Validating...';
    }

    try {
      const formData = new FormData();
      formData.append('file', this.bulkFile);

      const token = Auth.getToken();
      const res = await fetch('/api/expenses/import/validate', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });

      const data = await res.json();
      if (data.success && data.data) {
        const d = data.data;
        this.bulkSessionToken = d.sessionToken;

        document.getElementById('statBulkDetected').textContent = d.totalRows;
        document.getElementById('statBulkValid').textContent = d.validRows;
        document.getElementById('statBulkInvalid').textContent = d.invalidRows;
        document.getElementById('statBulkDuplicate').textContent = d.duplicateRows;
        document.getElementById('statBulkValidAmount').textContent = `₹${(d.totalValidAmount || 0).toLocaleString('en-IN')}`;

        // Render preview table
        const tbody = document.getElementById('bulkPreviewTableBody');
        if (tbody) {
          tbody.innerHTML = '';
          (d.preview || []).forEach((row, i) => {
            const tr = document.createElement('tr');
            if (row.status === 'invalid') tr.className = 'table-danger';
            if (row.status === 'duplicate') tr.className = 'table-warning';

            tr.innerHTML = `
              <td>${row.rowNumber || i + 1}</td>
              <td>${row.date || 'Undated'}</td>
              <td class="fw-semibold">${row.title}</td>
              <td><span class="badge bg-info-subtle text-info-emphasis">${row.category}</span></td>
              <td class="text-end fw-bold">₹${(parseFloat(row.amount) || 0).toLocaleString('en-IN')}</td>
              <td><span class="badge bg-light text-dark border">${row.payment_method}</span></td>
              <td class="text-center">
                <span class="badge bg-${row.status === 'valid' ? 'success' : (row.status === 'duplicate' ? 'warning text-dark' : 'danger')}">
                  ${row.status}
                </span>
              </td>
            `;
            tbody.appendChild(tr);
          });
        }

        const previewCard = document.getElementById('bulkPreviewCard');
        if (previewCard) previewCard.classList.remove('d-none');

        const confirmBtn = document.getElementById('btnConfirmBulkImport');
        if (confirmBtn) confirmBtn.disabled = d.validRows === 0;

        this.showToast(`Validation complete: ${d.validRows} valid rows found.`, 'success');
      } else {
        this.showToast(data.message || 'Validation failed.', 'error');
      }
    } catch (err) {
      this.showToast('Error validating file: ' + err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-magnifying-glass-chart me-1"></i> Validate File';
      }
    }
  },

  async confirmBulkImport() {
    if (!this.bulkSessionToken) {
      this.showToast('Please validate your file first.', 'warning');
      return;
    }

    const skipDup = document.getElementById('bulkSkipDuplicatesCheck')?.checked ?? true;
    const btn = document.getElementById('btnConfirmBulkImport');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2" role="status"></span> Importing...';
    }

    try {
      const res = await this.apiRequest('/api/expenses/import/confirm', 'POST', {
        sessionToken: this.bulkSessionToken,
        skipDuplicates: skipDup
      });

      if (res.success) {
        this.showToast('Import completed successfully! Redirecting to Expense Records...', 'success');
        this.clearBulkFile();
        setTimeout(() => {
          this.switchView('expense-list');
          this.loadExpenses();
          this.loadDashboardData();
        }, 1200);
      } else {
        this.showToast(res.message || 'Import failed.', 'error');
      }
    } catch (err) {
      this.showToast('Import error: ' + err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up me-1"></i> Import Valid Records';
      }
    }
  },

  async loadBulkImportHistory() {
    const tbody = document.getElementById('bulkHistoryTableBody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colSpan="8" class="text-center py-4"><span class="spinner-border spinner-border-sm me-2"></span> Loading batches...</td></tr>';

    try {
      const res = await this.apiRequest('/api/expenses/import/history?limit=10', 'GET');
      if (res.success && res.data && res.data.length > 0) {
        tbody.innerHTML = '';
        res.data.forEach(b => {
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td><code>${b.batch_id}</code></td>
            <td>${b.initiated_by_name}</td>
            <td class="text-truncate" style="max-width: 140px;">${b.original_filename}</td>
            <td><strong class="text-success">${b.imported_rows}</strong> / ${b.total_rows}</td>
            <td>${b.duplicate_rows || 0}</td>
            <td>${b.rejected_rows > 0 ? `<span class="badge bg-danger">${b.rejected_rows}</span>` : '0'}</td>
            <td class="text-end fw-bold">₹${(b.total_imported_amount || 0).toLocaleString('en-IN')}</td>
            <td class="text-center"><span class="badge bg-${b.status === 'completed' ? 'success' : 'warning text-dark'}">${b.status}</span></td>
          `;
          tbody.appendChild(tr);
        });
      } else {
        tbody.innerHTML = '<tr><td colSpan="8" class="text-center py-4 text-muted">No import history found.</td></tr>';
      }
    } catch (err) {
      tbody.innerHTML = '<tr><td colSpan="8" class="text-center py-4 text-danger">Failed to load history.</td></tr>';
    }
  },

  exportBulkExcel() {
    const params = new URLSearchParams();
    const start = document.getElementById('bulkExportStartDate')?.value;
    const end = document.getElementById('bulkExportEndDate')?.value;
    const cat = document.getElementById('bulkExportCategory')?.value;
    const pay = document.getElementById('bulkExportPayment')?.value;

    if (start) params.append('startDate', start);
    if (end) params.append('endDate', end);
    if (cat && cat !== 'all') params.append('category', cat);
    if (pay && pay !== 'all') params.append('payment_method', pay);

    ExportManager.downloadWithAuth(`/api/expenses/export/excel?${params.toString()}`, `Expense_Statement_${Date.now()}.xlsx`);
  },

  exportBulkCSV() {
    const params = new URLSearchParams();
    const start = document.getElementById('bulkExportStartDate')?.value;
    const end = document.getElementById('bulkExportEndDate')?.value;
    const cat = document.getElementById('bulkExportCategory')?.value;
    const pay = document.getElementById('bulkExportPayment')?.value;

    if (start) params.append('startDate', start);
    if (end) params.append('endDate', end);
    if (cat && cat !== 'all') params.append('category', cat);
    if (pay && pay !== 'all') params.append('payment_method', pay);

    ExportManager.downloadWithAuth(`/api/expenses/export/csv?${params.toString()}`, `Expense_Statement_${Date.now()}.csv`);
  }
};
