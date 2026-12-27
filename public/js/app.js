(function (window) {
  'use strict';

  const CURRENCY_LOCALES = {
    INR: { locale: 'en-IN', code: 'INR' },
    USD: { locale: 'en-US', code: 'USD' },
    EUR: { locale: 'de-DE', code: 'EUR' },
    GBP: { locale: 'en-GB', code: 'GBP' },
    AUD: { locale: 'en-AU', code: 'AUD' },
    CAD: { locale: 'en-CA', code: 'CAD' },
    SGD: { locale: 'en-SG', code: 'SGD' },
    AED: { locale: 'en-AE', code: 'AED' },
    JPY: { locale: 'ja-JP', code: 'JPY' }
  };

  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', href: '/dashboard.html', icon: 'layout-dashboard' },
    { id: 'transactions', label: 'Transactions', href: '/transactions.html', icon: 'arrow-left-right' },
    { id: 'budgets', label: 'Budgets', href: '/budgets.html', icon: 'target' },
    { id: 'analytics', label: 'Analytics', href: '/analytics.html', icon: 'bar-chart-3' },
    { id: 'import-export', label: 'Import / Export', href: '/import-export.html', icon: 'file-spreadsheet' },
    { id: 'settings', label: 'Settings', href: '/settings.html', icon: 'settings' }
  ];

  const state = {
    user: null,
    categories: []
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function applyTheme(theme) {
    const mode = theme === 'light' ? 'light' : 'dark';
    const root = document.documentElement;
    if (mode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('oxygen_theme', mode);
    } catch (_) {
    }
    document.querySelectorAll('[data-theme-icon]').forEach((el) => {
      el.setAttribute('data-lucide', mode === 'dark' ? 'sun' : 'moon');
    });
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
    document.dispatchEvent(new CustomEvent('oxygen:themechange', { detail: { theme: mode } }));
  }

  function initThemeBeforeLoad() {
    let saved = 'dark';
    try {
      saved = localStorage.getItem('oxygen_theme') || 'dark';
    } catch (_) {
      saved = 'dark';
    }
    if (saved === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
  }

  function formatMoney(minorUnits, currencyOverride = null) {
    const code = currencyOverride || (state.user && state.user.currency) || 'INR';
    const meta = CURRENCY_LOCALES[code] || CURRENCY_LOCALES.INR;
    const value = (Number(minorUnits) || 0) / 100;
    try {
      return new Intl.NumberFormat(meta.locale, {
        style: 'currency',
        currency: meta.code,
        minimumFractionDigits: code === 'JPY' ? 0 : 2,
        maximumFractionDigits: code === 'JPY' ? 0 : 2
      }).format(value);
    } catch (_) {
      return `${code} ${value.toFixed(2)}`;
    }
  }

  function formatCompactMoney(minorUnits) {
    const code = (state.user && state.user.currency) || 'INR';
    const meta = CURRENCY_LOCALES[code] || CURRENCY_LOCALES.INR;
    const value = (Number(minorUnits) || 0) / 100;
    try {
      return new Intl.NumberFormat(meta.locale, {
        style: 'currency',
        currency: meta.code,
        notation: 'compact',
        maximumFractionDigits: 1
      }).format(value);
    } catch (_) {
      return formatMoney(minorUnits);
    }
  }

  function minorToInputValue(minorUnits) {
    return ((Number(minorUnits) || 0) / 100).toFixed(2);
  }

  function formatDisplayDate(isoDate, formatOverride = null) {
    if (!isoDate) return '';
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate));
    if (!match) return String(isoDate);
    const [, y, m, d] = match;
    const fmt = formatOverride || (state.user && state.user.date_format) || 'YYYY-MM-DD';
    if (fmt === 'DD/MM/YYYY') return `${d}/${m}/${y}`;
    if (fmt === 'MM/DD/YYYY') return `${m}/${d}/${y}`;
    return `${y}-${m}-${d}`;
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function showToast(message, type = 'success', duration = 3800) {
    let container = document.getElementById('oxygen-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'oxygen-toast-container';
      container.className = 'fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 max-w-sm w-full px-4 sm:px-0 pointer-events-none';
      document.body.appendChild(container);
    }

    const styles = {
      success: 'bg-emerald-950/95 border-emerald-500/40 text-emerald-100',
      error: 'bg-rose-950/95 border-rose-500/40 text-rose-100',
      warning: 'bg-amber-950/95 border-amber-500/40 text-amber-100',
      info: 'bg-navy-900/95 border-slate-600/60 text-slate-100'
    };
    const iconName = {
      success: 'check-circle-2',
      error: 'alert-circle',
      warning: 'alert-triangle',
      info: 'info'
    }[type] || 'info';

    const iconColor = {
      success: 'text-emerald-400',
      error: 'text-rose-400',
      warning: 'text-amber-400',
      info: 'text-sky-400'
    }[type] || 'text-emerald-400';

    const el = document.createElement('div');
    el.className = `pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl border shadow-2xl backdrop-blur-md transition-all duration-200 translate-y-2 opacity-0 ${styles[type] || styles.info}`;
    el.setAttribute('role', 'status');
    el.innerHTML = `
      <i data-lucide="${iconName}" class="w-5 h-5 mt-0.5 shrink-0 ${iconColor}"></i>
      <p class="text-sm font-medium leading-snug flex-1">${escapeHtml(message)}</p>
      <button type="button" class="text-slate-400 hover:text-white transition" aria-label="Close notification">
        <i data-lucide="x" class="w-4 h-4"></i>
      </button>
    `;

    const dismiss = () => {
      el.classList.add('opacity-0', 'translate-y-2');
      setTimeout(() => el.remove(), 200);
    };

    el.querySelector('button').addEventListener('click', dismiss);
    container.appendChild(el);
    refreshIcons();

    requestAnimationFrame(() => {
      el.classList.remove('translate-y-2', 'opacity-0');
    });

    setTimeout(dismiss, duration);
  }

  function confirmDialog({ title = 'Confirm action', message = 'Are you sure?', confirmText = 'Confirm', danger = false } = {}) {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'oxy-modal-backdrop';
      backdrop.innerHTML = `
        <div class="oxy-modal-panel max-w-md p-6" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div class="flex items-start gap-3 mb-4">
            <div class="w-10 h-10 rounded-xl ${danger ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'} flex items-center justify-center shrink-0">
              <i data-lucide="${danger ? 'alert-triangle' : 'help-circle'}" class="w-5 h-5"></i>
            </div>
            <div>
              <h3 id="confirm-title" class="text-base font-bold text-slate-900 dark:text-white">${escapeHtml(title)}</h3>
              <p class="text-sm text-slate-600 dark:text-slate-400 mt-1">${escapeHtml(message)}</p>
            </div>
          </div>
          <div class="flex items-center justify-end gap-2.5 mt-6">
            <button type="button" data-action="cancel" class="oxy-btn-secondary">Cancel</button>
            <button type="button" data-action="confirm" class="${danger ? 'oxy-btn-danger bg-rose-600 text-white hover:bg-rose-500 border-rose-600' : 'oxy-btn-primary'}">${escapeHtml(confirmText)}</button>
          </div>
        </div>
      `;

      const close = (result) => {
        backdrop.classList.add('oxy-closing');
        setTimeout(() => {
          backdrop.remove();
          resolve(result);
        }, 150);
      };

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close(false);
      });
      backdrop.querySelector('[data-action="cancel"]').addEventListener('click', () => close(false));
      backdrop.querySelector('[data-action="confirm"]').addEventListener('click', () => close(true));
      document.body.appendChild(backdrop);
      refreshIcons();
    });
  }

  const prefetchedUrls = new Set();

  function prefetchPage(href) {
    if (!href || prefetchedUrls.has(href)) return;
    if (!href.startsWith('/') || href.startsWith('/api/')) return;
    prefetchedUrls.add(href);
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.as = 'document';
    link.href = href;
    document.head.appendChild(link);
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function wireSmoothNavigation() {
    if (window.__oxyNavWired) return;
    window.__oxyNavWired = true;

    const onIntent = (e) => {
      const a = e.target.closest('a[href]');
      if (!a) return;
      const href = a.getAttribute('href');
      if (href && href.startsWith('/') && href.endsWith('.html')) {
        prefetchPage(href);
      }
    };
    document.addEventListener('pointerenter', onIntent, true);
    document.addEventListener('focusin', onIntent, true);
  }

  function resolveModalEl(target) {
    return typeof target === 'string' ? document.getElementById(target) : target;
  }

  function openModal(target) {
    const el = resolveModalEl(target);
    if (!el) return;
    if (el.__oxyCloseTimer) {
      clearTimeout(el.__oxyCloseTimer);
      el.__oxyCloseTimer = null;
    }
    el.classList.remove('oxy-closing', 'hidden');
  }

  function closeModal(target) {
    const el = resolveModalEl(target);
    if (!el || el.classList.contains('hidden')) return;
    if (prefersReducedMotion()) {
      el.classList.add('hidden');
      el.classList.remove('oxy-closing');
      return;
    }
    if (el.classList.contains('oxy-closing')) return;
    el.classList.add('oxy-closing');
    el.__oxyCloseTimer = setTimeout(() => {
      el.classList.add('hidden');
      el.classList.remove('oxy-closing');
      el.__oxyCloseTimer = null;
    }, 150);
  }

  function wireModalEnhancements() {
    if (window.__oxyModalWired) return;
    window.__oxyModalWired = true;
    document.addEventListener('click', (e) => {
      if (e.target && e.target.classList && e.target.classList.contains('oxy-modal-backdrop')) {
        if (!e.target.id) return;
        closeModal(e.target);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      document.querySelectorAll('.oxy-modal-backdrop:not(.hidden)').forEach((m) => {
        if (m.id) closeModal(m);
      });
    });
  }

  function renderAppShell(activePageId, pageTitle, pageSubtitle = '') {
    const sidebarMount = document.getElementById('oxy-sidebar-mount');
    const headerMount = document.getElementById('oxy-header-mount');
    const user = state.user || { name: 'User', email: '' };
    const initials = (user.name || 'U')
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('') || 'U';

    if (sidebarMount) {
      sidebarMount.innerHTML = `
        <div id="oxy-mobile-overlay" class="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-sm opacity-0 pointer-events-none lg:hidden"></div>
        <aside id="oxy-sidebar" class="fixed lg:sticky top-0 left-0 z-40 h-screen w-64 shrink-0 bg-white dark:bg-navy-900 border-r border-slate-200 dark:border-slate-800/80 flex flex-col transform -translate-x-full lg:translate-x-0">
          <div class="h-16 px-5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80">
            <a href="/dashboard.html" class="flex items-center gap-3 group">
              <img src="/assets/logo.svg" alt="OXYGEN" class="w-9 h-9 rounded-xl shadow-glow transition-transform duration-200 group-hover:scale-105" />
              <div>
                <span class="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">OXYGEN</span>
                <span class="block text-[10px] font-semibold uppercase tracking-widest text-emerald-500 -mt-1">Personal Finance</span>
              </div>
            </a>
            <button id="oxy-sidebar-close" type="button" class="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors" aria-label="Close navigation">
              <i data-lucide="x" class="w-5 h-5"></i>
            </button>
          </div>

          <nav class="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Main navigation">
            ${NAV_ITEMS.map((item) => `
              <a href="${item.href}" class="oxy-nav-link ${item.id === activePageId ? 'active' : ''}" ${item.id === activePageId ? 'aria-current="page"' : ''}>
                <i data-lucide="${item.icon}" class="w-5 h-5 shrink-0"></i>
                <span>${item.label}</span>
              </a>
            `).join('')}
          </nav>

          <div class="p-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
            <a href="/settings.html" class="flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-navy-800/80 transition-all duration-150 hover:translate-x-0.5">
              <div class="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold text-sm flex items-center justify-center shrink-0">
                ${escapeHtml(initials)}
              </div>
              <div class="min-w-0 flex-1">
                <p id="oxy-sidebar-username" class="text-sm font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(user.name)}</p>
                <p id="oxy-sidebar-email" class="text-xs text-slate-500 dark:text-slate-400 truncate">${escapeHtml(user.email)}</p>
              </div>
            </a>
            <button id="oxy-logout-btn" type="button" class="w-full oxy-nav-link text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-300">
              <i data-lucide="log-out" class="w-5 h-5 shrink-0"></i>
              <span>Logout</span>
            </button>
          </div>
        </aside>
      `;
    }

    if (headerMount) {
      const currentTheme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
      headerMount.innerHTML = `
        <header class="sticky top-0 z-20 h-16 bg-white/85 dark:bg-navy-950/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div class="flex items-center gap-3 min-w-0">
            <button id="oxy-sidebar-open" type="button" class="lg:hidden p-2 -ml-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-navy-800" aria-label="Open navigation">
              <i data-lucide="menu" class="w-5 h-5"></i>
            </button>
            <div class="min-w-0">
              <h1 class="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">${escapeHtml(pageTitle)}</h1>
              ${pageSubtitle ? `<p class="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">${escapeHtml(pageSubtitle)}</p>` : ''}
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button id="oxy-theme-toggle" type="button" class="p-2.5 rounded-xl bg-slate-100 dark:bg-navy-900 hover:bg-slate-200 dark:hover:bg-navy-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 transition" title="Toggle theme" aria-label="Toggle dark and light theme">
              <i data-lucide="${currentTheme === 'dark' ? 'sun' : 'moon'}" data-theme-icon class="w-4 h-4"></i>
            </button>

            <div class="relative">
              <button id="oxy-notif-btn" type="button" class="relative p-2.5 rounded-xl bg-slate-100 dark:bg-navy-900 hover:bg-slate-200 dark:hover:bg-navy-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 transition" title="Notifications" aria-label="View notifications">
                <i data-lucide="bell" class="w-4 h-4"></i>
                <span id="oxy-notif-dot" class="hidden absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-navy-900"></span>
              </button>
              <div id="oxy-notif-panel" class="hidden absolute right-0 mt-2 w-80 oxy-card shadow-2xl p-3 z-50">
                <div class="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-slate-800">
                  <span class="text-sm font-bold text-slate-900 dark:text-white">Alerts & Activity</span>
                  <span id="oxy-notif-count" class="text-xs text-slate-500">0</span>
                </div>
                <div id="oxy-notif-list" class="space-y-2 max-h-72 overflow-y-auto">
                  <p class="text-xs text-slate-500 py-4 text-center">Loading...</p>
                </div>
              </div>
            </div>
          </div>
        </header>
      `;
    }

    const sidebar = document.getElementById('oxy-sidebar');
    const overlay = document.getElementById('oxy-mobile-overlay');
    const openBtn = document.getElementById('oxy-sidebar-open');
    const closeBtn = document.getElementById('oxy-sidebar-close');

    const openSidebar = () => {
      sidebar?.classList.remove('-translate-x-full');
      overlay?.classList.remove('opacity-0', 'pointer-events-none');
      overlay?.classList.add('opacity-100');
    };
    const closeSidebar = () => {
      sidebar?.classList.add('-translate-x-full');
      overlay?.classList.add('opacity-0', 'pointer-events-none');
      overlay?.classList.remove('opacity-100');
    };

    openBtn?.addEventListener('click', openSidebar);
    closeBtn?.addEventListener('click', closeSidebar);
    overlay?.addEventListener('click', closeSidebar);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSidebar();
        notifPanel?.classList.add('hidden');
      }
    });

    document.getElementById('oxy-theme-toggle')?.addEventListener('click', async () => {
      const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
      applyTheme(next);
      try {
        await window.OxygenAPI.put('/api/settings', { theme: next });
        if (state.user) state.user.theme = next;
      } catch (_) {
      }
    });

    document.getElementById('oxy-logout-btn')?.addEventListener('click', async () => {
      try {
        await window.OxygenAPI.post('/api/auth/logout');
        try {
          sessionStorage.removeItem('oxygen_user_preview');
        } catch (_) {
        }
        window.location.href = '/';
      } catch (err) {
        showToast(err.message || 'Logout failed', 'error');
      }
    });

    const notifBtn = document.getElementById('oxy-notif-btn');
    const notifPanel = document.getElementById('oxy-notif-panel');
    notifBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = notifPanel.classList.contains('hidden');
      notifPanel.classList.toggle('hidden');
      if (willOpen) loadNotifications();
    });
    document.addEventListener('click', (e) => {
      if (notifPanel && !notifPanel.contains(e.target) && !notifBtn?.contains(e.target)) {
        notifPanel.classList.add('hidden');
      }
    });

    wireSmoothNavigation();
    wireModalEnhancements();
    refreshIcons();
    loadNotifications();
  }

  async function loadNotifications() {
    const listEl = document.getElementById('oxy-notif-list');
    const countEl = document.getElementById('oxy-notif-count');
    const dotEl = document.getElementById('oxy-notif-dot');
    try {
      const res = await window.OxygenAPI.get('/api/dashboard/notifications');
      const items = res.data || [];
      if (countEl) countEl.textContent = String(items.length);
      if (dotEl) {
        const hasAlert = items.some((n) => n.level === 'warning' || n.level === 'danger');
        dotEl.classList.toggle('hidden', !hasAlert);
      }
      if (!listEl) return;
      if (items.length === 0) {
        listEl.innerHTML = '<p class="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">You are all caught up. No active alerts.</p>';
        return;
      }
      listEl.innerHTML = items.map((n) => {
        const badgeColor =
          n.level === 'danger' ? 'text-rose-400 bg-rose-500/15'
          : n.level === 'warning' ? 'text-amber-400 bg-amber-500/15'
          : 'text-emerald-400 bg-emerald-500/15';
        const icon =
          n.level === 'danger' ? 'alert-octagon'
          : n.level === 'warning' ? 'alert-triangle'
          : 'check-circle-2';
        return `
          <a href="${escapeHtml(n.link || '/dashboard.html')}" class="flex items-start gap-2.5 p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-navy-800/80 transition">
            <span class="p-1.5 rounded-lg shrink-0 ${badgeColor}">
              <i data-lucide="${icon}" class="w-4 h-4"></i>
            </span>
            <div class="min-w-0">
              <p class="text-xs font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(n.title)}</p>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${escapeHtml(n.message)}</p>
            </div>
          </a>
        `;
      }).join('');
      refreshIcons();
    } catch (_) {
      if (listEl) listEl.innerHTML = '<p class="text-xs text-slate-500 py-4 text-center">Could not load alerts.</p>';
    }
  }

  function saveUserPreview(user) {
    try {
      sessionStorage.setItem(
        'oxygen_user_preview',
        JSON.stringify({
          name: user.name,
          email: user.email,
          currency: user.currency,
          theme: user.theme,
          date_format: user.date_format
        })
      );
    } catch (_) {
    }
  }

  function loadUserPreview() {
    try {
      const raw = sessionStorage.getItem('oxygen_user_preview');
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  async function bootstrapPage({ pageId, title, subtitle = '' }) {
    const cached = loadUserPreview();
    let shellRendered = false;

    if (cached && cached.email) {
      state.user = cached;
      applyTheme(cached.theme || 'dark');
      renderAppShell(pageId, title, subtitle);
      shellRendered = true;
    }

    const [meResult, catResult] = await Promise.allSettled([
      window.OxygenAPI.get('/api/auth/me', { skipAuthRedirect: true }),
      window.OxygenAPI.get('/api/categories', { skipAuthRedirect: true })
    ]);

    if (meResult.status !== 'fulfilled') {
      try {
        sessionStorage.removeItem('oxygen_user_preview');
      } catch (_) {
      }
      window.location.href = '/';
      return null;
    }

    const me = meResult.value;
    state.user = me.user;
    window.OxygenAPI.setCsrfToken(me.csrfToken);
    saveUserPreview(me.user);
    applyTheme(me.user.theme || 'dark');

    if (!shellRendered) {
      renderAppShell(pageId, title, subtitle);
    } else {
      updateSidebarUser(me.user);
    }

    state.categories =
      catResult.status === 'fulfilled' ? catResult.value.data || [] : [];

    return state.user;
  }

  function updateSidebarUser(user) {
    state.user = user;
    saveUserPreview(user);
    const nameEl = document.getElementById('oxy-sidebar-username');
    const emailEl = document.getElementById('oxy-sidebar-email');
    if (nameEl) nameEl.textContent = user.name;
    if (emailEl) emailEl.textContent = user.email;
  }

  function getChartColors() {
    const isDark = document.documentElement.classList.contains('dark');
    return {
      isDark,
      text: isDark ? '#94a3b8' : '#475569',
      grid: isDark ? 'rgba(51, 65, 85, 0.45)' : 'rgba(203, 213, 225, 0.7)',
      tooltipBg: isDark ? '#0f172a' : '#ffffff',
      tooltipText: isDark ? '#f8fafc' : '#0f172a',
      tooltipBorder: isDark ? '#334155' : '#e2e8f0',
      emerald: '#10b981',
      emeraldSoft: 'rgba(16, 185, 129, 0.18)',
      rose: '#f43f5e',
      roseSoft: 'rgba(244, 63, 94, 0.16)',
      sky: '#38bdf8',
      amber: '#f59e0b',
      palette: [
        '#10b981', '#38bdf8', '#f59e0b', '#f43f5e', '#8b5cf6',
        '#14b8a6', '#fb7185', '#6366f1', '#84cc16', '#f97316'
      ]
    };
  }

  initThemeBeforeLoad();

  window.OxygenApp = {
    state,
    escapeHtml,
    applyTheme,
    formatMoney,
    formatCompactMoney,
    minorToInputValue,
    formatDisplayDate,
    todayISO,
    refreshIcons,
    showToast,
    confirmDialog,
    openModal,
    closeModal,
    bootstrapPage,
    loadNotifications,
    updateSidebarUser,
    getChartColors
  };
})(window);
