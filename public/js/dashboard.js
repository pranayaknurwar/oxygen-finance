/* OXYGEN Dashboard Controller */
(function () {
  'use strict';

  const app = window.OxygenApp;
  const api = window.OxygenAPI;

  let currentPeriod = 'this_month';
  let customStart = '';
  let customEnd = '';

  let incomeExpenseChart = null;
  let trendChart = null;
  let categoryChart = null;
  let lastChartData = null;

  function buildPeriodQuery() {
    const params = new URLSearchParams({ period: currentPeriod });
    if (currentPeriod === 'custom' && customStart && customEnd) {
      params.set('start_date', customStart);
      params.set('end_date', customEnd);
    }
    return params.toString();
  }

  function renderSummary(data) {
    const c = data.cards;
    document.getElementById('stat-balance').textContent = app.formatMoney(c.totalBalance);
    document.getElementById('stat-income').textContent = app.formatMoney(c.totalIncome);
    document.getElementById('stat-expenses').textContent = app.formatMoney(c.totalExpenses);
    document.getElementById('stat-savings').textContent = app.formatMoney(c.monthlySavings);

    const savingsBadge = document.getElementById('stat-savings-rate');
    if (savingsBadge) {
      savingsBadge.textContent = `${c.savingsRate}% rate`;
      savingsBadge.className = `text-xs font-semibold px-2 py-0.5 rounded-full ${
        c.monthlySavings >= 0
          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
          : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
      }`;
    }

    const periodLabel = document.getElementById('dashboard-range-label');
    if (periodLabel && data.range) {
      periodLabel.textContent = `${app.formatDisplayDate(data.range.startDate)} – ${app.formatDisplayDate(data.range.endDate)}`;
    }

    const txCountEl = document.getElementById('stat-tx-count');
    if (txCountEl) {
      txCountEl.textContent = `${c.transactionCount} transaction${c.transactionCount === 1 ? '' : 's'}`;
    }

    renderBudgetProgress(data.budgetProgress);
    renderRecentTransactions(data.recentTransactions || []);
    renderInsights(data.insights || []);
  }

  function renderBudgetProgress(bp) {
    const mount = document.getElementById('dashboard-budget-widget');
    if (!mount) return;

    if (!bp || bp.budgetAmount <= 0) {
      mount.innerHTML = `
        <div class="text-center py-6">
          <div class="w-11 h-11 mx-auto rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center mb-3">
            <i data-lucide="target" class="w-5 h-5"></i>
          </div>
          <p class="text-sm font-semibold text-slate-900 dark:text-white">No budget set for ${app.escapeHtml(bp ? bp.monthLabel : 'this month')}</p>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">Create a monthly or category budget to track your spending limits.</p>
          <a href="/budgets.html" class="oxy-btn-secondary text-xs py-2 px-3">Set Budget</a>
        </div>
      `;
      app.refreshIcons();
      return;
    }

    const barColor =
      bp.status === 'exceeded' ? 'bg-rose-500'
      : bp.status === 'warning' ? 'bg-amber-400'
      : 'bg-emerald-500';
    const textColor =
      bp.status === 'exceeded' ? 'text-rose-500'
      : bp.status === 'warning' ? 'text-amber-500'
      : 'text-emerald-500';
    const clampedPct = Math.min(bp.utilizationPct, 100);

    const catItems = (bp.categories || []).map((cat) => {
      const cc = cat.status === 'exceeded' ? 'bg-rose-500' : cat.status === 'warning' ? 'bg-amber-400' : 'bg-emerald-500';
      return `
        <div>
          <div class="flex items-center justify-between text-xs mb-1">
            <span class="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <i data-lucide="${app.escapeHtml(cat.category_icon)}" class="w-3.5 h-3.5 text-slate-400"></i>
              ${app.escapeHtml(cat.category_name)}
            </span>
            <span class="text-slate-500 dark:text-slate-400">${app.formatMoney(cat.spent_amount)} / ${app.formatMoney(cat.budget_amount)}</span>
          </div>
          <div class="h-1.5 w-full rounded-full bg-slate-200 dark:bg-navy-800 overflow-hidden">
            <div class="h-full ${cc} rounded-full transition-all duration-500" style="width:${Math.min(cat.utilizationPct, 100)}%"></div>
          </div>
        </div>
      `;
    }).join('');

    mount.innerHTML = `
      <div class="flex items-end justify-between gap-3 mb-2">
        <div>
          <p class="text-xs font-medium text-slate-500 dark:text-slate-400">${app.escapeHtml(bp.monthLabel)} ${bp.year} Spent</p>
          <p class="text-xl font-bold text-slate-900 dark:text-white">${app.formatMoney(bp.spentAmount)}</p>
        </div>
        <div class="text-right">
          <p class="text-lg font-bold ${textColor}">${bp.utilizationPct}%</p>
          <p class="text-xs text-slate-500 dark:text-slate-400">of ${app.formatMoney(bp.budgetAmount)}</p>
        </div>
      </div>
      <div class="h-3 w-full rounded-full bg-slate-200 dark:bg-navy-800 overflow-hidden mb-2">
        <div class="h-full ${barColor} rounded-full transition-all duration-500" style="width:${clampedPct}%"></div>
      </div>
      <p class="text-xs ${bp.remainingAmount < 0 ? 'text-rose-500 font-semibold' : 'text-slate-500 dark:text-slate-400'} mb-4">
        ${bp.remainingAmount >= 0
          ? `${app.formatMoney(bp.remainingAmount)} remaining in budget`
          : `Exceeded by ${app.formatMoney(Math.abs(bp.remainingAmount))}`}
      </p>
      ${catItems ? `<div class="space-y-3 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">${catItems}</div>` : ''}
    `;
    app.refreshIcons();
  }

  function renderRecentTransactions(rows) {
    const tbody = document.getElementById('dashboard-recent-tx');
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No transactions found for this period. Click <strong>Quick Add</strong> or <a href="/import-export.html" class="text-emerald-500 hover:underline">import a CSV</a>.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = rows.map((tx) => `
      <tr class="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50 dark:hover:bg-navy-800/40 transition">
        <td class="py-3 pr-3">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl ${tx.type === 'income' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'} flex items-center justify-center shrink-0">
              <i data-lucide="${app.escapeHtml(tx.category_icon)}" class="w-4 h-4"></i>
            </div>
            <div class="min-w-0">
              <p class="text-sm font-semibold text-slate-900 dark:text-white truncate max-w-[180px]">${app.escapeHtml(tx.title)}</p>
              <p class="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[180px]">${app.escapeHtml(tx.description || tx.category_name)}</p>
            </div>
          </div>
        </td>
        <td class="py-3 px-2 hidden sm:table-cell">
          <span class="text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-navy-800 px-2.5 py-1 rounded-lg">${app.escapeHtml(tx.category_name)}</span>
        </td>
        <td class="py-3 px-2 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">${app.escapeHtml(app.formatDisplayDate(tx.transaction_date))}</td>
        <td class="py-3 pl-2 text-right font-semibold text-sm whitespace-nowrap ${tx.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">
          ${tx.type === 'income' ? '+' : '-'}${app.formatMoney(tx.amount)}
        </td>
      </tr>
    `).join('');
    app.refreshIcons();
  }

  function renderInsights(insights) {
    const mount = document.getElementById('dashboard-insights');
    if (!mount) return;
    if (insights.length === 0) {
      mount.innerHTML = '<p class="text-sm text-slate-500">No insights yet.</p>';
      return;
    }

    mount.innerHTML = insights.map((ins) => {
      const tone =
        ins.level === 'danger' ? 'border-rose-500/30 bg-rose-500/10 text-rose-500'
        : ins.level === 'warning' ? 'border-amber-500/30 bg-amber-500/10 text-amber-500'
        : ins.level === 'success' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
        : 'border-sky-500/30 bg-sky-500/10 text-sky-500';
      const icon =
        ins.level === 'danger' ? 'alert-octagon'
        : ins.level === 'warning' ? 'alert-triangle'
        : ins.level === 'success' ? 'trending-up'
        : 'sparkles';
      const amountLine = ins.amount !== undefined
        ? `<p class="text-base font-bold text-slate-900 dark:text-white mt-1">${app.formatMoney(ins.amount)} / day</p>`
        : '';
      return `
        <div class="p-3.5 rounded-xl border ${tone} flex items-start gap-3">
          <i data-lucide="${icon}" class="w-4 h-4 mt-0.5 shrink-0"></i>
          <div class="min-w-0">
            <p class="text-sm font-semibold text-slate-900 dark:text-white">${app.escapeHtml(ins.title)}</p>
            <p class="text-xs text-slate-600 dark:text-slate-300 mt-0.5">${app.escapeHtml(ins.message)}</p>
            ${amountLine}
          </div>
        </div>
      `;
    }).join('');
    app.refreshIcons();
  }

  function destroyCharts() {
    [incomeExpenseChart, trendChart, categoryChart].forEach((c) => {
      if (c) c.destroy();
    });
    incomeExpenseChart = null;
    trendChart = null;
    categoryChart = null;
  }

  function renderCharts(data) {
    lastChartData = data;
    if (!window.Chart) return;
    destroyCharts();

    const colors = app.getChartColors();
    const commonTooltip = {
      backgroundColor: colors.tooltipBg,
      titleColor: colors.tooltipText,
      bodyColor: colors.tooltipText,
      borderColor: colors.tooltipBorder,
      borderWidth: 1,
      padding: 10,
      cornerRadius: 10,
      callbacks: {
        label: (ctx) => `${ctx.dataset.label || ctx.label}: ${app.formatMoney(Math.round(ctx.raw * 100))}`
      }
    };

    // 1. Income vs Expense Bar Chart
    const ieCanvas = document.getElementById('chart-income-expense');
    if (ieCanvas) {
      const inc = (data.totals.income || 0) / 100;
      const exp = (data.totals.expense || 0) / 100;
      incomeExpenseChart = new Chart(ieCanvas, {
        type: 'bar',
        data: {
          labels: ['Income', 'Expenses'],
          datasets: [{
            label: 'Amount',
            data: [inc, exp],
            backgroundColor: [colors.emerald, colors.rose],
            borderRadius: 10,
            barThickness: 48
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: commonTooltip
          },
          scales: {
            x: { ticks: { color: colors.text }, grid: { display: false } },
            y: {
              beginAtZero: true,
              ticks: {
                color: colors.text,
                callback: (v) => app.formatCompactMoney(Math.round(v * 100))
              },
              grid: { color: colors.grid }
            }
          }
        }
      });
    }

    // 2. Expense Trend Line Chart
    const trendCanvas = document.getElementById('chart-expense-trend');
    if (trendCanvas) {
      const trend = data.trend || [];
      const labels = trend.length ? trend.map((t) => t.bucket) : ['No data'];
      const expSeries = trend.length ? trend.map((t) => t.expense / 100) : [0];
      const incSeries = trend.length ? trend.map((t) => t.income / 100) : [0];
      trendChart = new Chart(trendCanvas, {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: 'Income',
              data: incSeries,
              borderColor: colors.emerald,
              backgroundColor: colors.emeraldSoft,
              borderWidth: 2.5,
              tension: 0.35,
              fill: true,
              pointRadius: 3
            },
            {
              label: 'Expenses',
              data: expSeries,
              borderColor: colors.rose,
              backgroundColor: colors.roseSoft,
              borderWidth: 2.5,
              tension: 0.35,
              fill: true,
              pointRadius: 3
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { labels: { color: colors.text, usePointStyle: true } },
            tooltip: commonTooltip
          },
          scales: {
            x: { ticks: { color: colors.text, maxRotation: 40 }, grid: { display: false } },
            y: {
              beginAtZero: true,
              ticks: {
                color: colors.text,
                callback: (v) => app.formatCompactMoney(Math.round(v * 100))
              },
              grid: { color: colors.grid }
            }
          }
        }
      });
    }

    // 3. Category Breakdown Doughnut
    const catCanvas = document.getElementById('chart-category-breakdown');
    const emptyEl = document.getElementById('chart-category-empty');
    if (catCanvas) {
      const cats = data.categories || [];
      if (cats.length === 0) {
        catCanvas.classList.add('hidden');
        emptyEl?.classList.remove('hidden');
      } else {
        catCanvas.classList.remove('hidden');
        emptyEl?.classList.add('hidden');
        categoryChart = new Chart(catCanvas, {
          type: 'doughnut',
          data: {
            labels: cats.map((c) => c.name),
            datasets: [{
              data: cats.map((c) => c.total / 100),
              backgroundColor: cats.map((_, i) => colors.palette[i % colors.palette.length]),
              borderWidth: 2,
              borderColor: colors.isDark ? '#0b1120' : '#ffffff'
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '66%',
            plugins: {
              legend: {
                position: 'bottom',
                labels: { color: colors.text, boxWidth: 12, padding: 12, font: { size: 11 } }
              },
              tooltip: {
                backgroundColor: colors.tooltipBg,
                titleColor: colors.tooltipText,
                bodyColor: colors.tooltipText,
                borderColor: colors.tooltipBorder,
                borderWidth: 1,
                callbacks: {
                  label: (ctx) => `${ctx.label}: ${app.formatMoney(Math.round(ctx.raw * 100))}`
                }
              }
            }
          }
        });
      }
    }
  }

  async function loadDashboard() {
    const qs = buildPeriodQuery();
    try {
      const [summaryRes, chartsRes] = await Promise.all([
        api.get(`/api/dashboard/summary?${qs}`),
        api.get(`/api/dashboard/charts?${qs}`)
      ]);
      renderSummary(summaryRes);
      renderCharts(chartsRes);
      app.loadNotifications();
    } catch (err) {
      app.showToast(err.message || 'Failed to load dashboard data.', 'error');
    }
  }

  function populateQuickCategories(type) {
    const select = document.getElementById('quick-category');
    if (!select) return;
    const filtered = app.state.categories.filter((c) => c.type === type);
    select.innerHTML = filtered
      .map((c) => `<option value="${c.id}">${app.escapeHtml(c.name)}</option>`)
      .join('');
  }

  function openQuickAddModal() {
    const modal = document.getElementById('quick-add-modal');
    const form = document.getElementById('quick-add-form');
    if (!modal || !form) return;
    form.reset();
    document.getElementById('quick-type').value = 'expense';
    document.getElementById('quick-date').value = app.todayISO();
    populateQuickCategories('expense');
    modal.classList.remove('hidden');
  }

  function closeQuickAddModal() {
    document.getElementById('quick-add-modal')?.classList.add('hidden');
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await app.bootstrapPage({
      pageId: 'dashboard',
      title: 'Financial Dashboard',
      subtitle: 'Live overview of your balances, spending, and budgets'
    });
    if (!user) return;

    const welcomeEl = document.getElementById('dashboard-greeting');
    if (welcomeEl) {
      const hour = new Date().getHours();
      const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
      welcomeEl.textContent = `${greet}, ${user.name.split(' ')[0]}`;
    }

    // Period filter buttons
    const periodBtns = document.querySelectorAll('[data-period]');
    const customBar = document.getElementById('custom-range-bar');

    periodBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        currentPeriod = btn.dataset.period;
        periodBtns.forEach((b) => {
          const active = b.dataset.period === currentPeriod;
          b.className = active
            ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-emerald-950 transition'
            : 'px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-navy-800 transition';
        });
        if (currentPeriod === 'custom') {
          customBar?.classList.remove('hidden');
          const endEl = document.getElementById('custom-end');
          const startEl = document.getElementById('custom-start');
          if (!endEl.value) endEl.value = app.todayISO();
          if (!startEl.value) {
            const d = new Date();
            d.setDate(1);
            startEl.value = d.toISOString().slice(0, 10);
          }
        } else {
          customBar?.classList.add('hidden');
          loadDashboard();
        }
      });
    });

    document.getElementById('apply-custom-range')?.addEventListener('click', () => {
      const s = document.getElementById('custom-start').value;
      const e = document.getElementById('custom-end').value;
      if (!s || !e || s > e) {
        app.showToast('Please select a valid date range.', 'warning');
        return;
      }
      customStart = s;
      customEnd = e;
      loadDashboard();
    });

    // Quick add modal
    document.getElementById('btn-quick-add')?.addEventListener('click', openQuickAddModal);
    document.querySelectorAll('[data-close-quick]').forEach((el) => {
      el.addEventListener('click', closeQuickAddModal);
    });
    document.getElementById('quick-add-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'quick-add-modal') closeQuickAddModal();
    });
    document.getElementById('quick-type')?.addEventListener('change', (e) => {
      populateQuickCategories(e.target.value);
    });

    document.getElementById('quick-add-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = document.getElementById('quick-submit');
      submitBtn.disabled = true;
      try {
        await api.post('/api/transactions', {
          title: document.getElementById('quick-title').value.trim(),
          amount: document.getElementById('quick-amount').value,
          type: document.getElementById('quick-type').value,
          category_id: document.getElementById('quick-category').value,
          transaction_date: document.getElementById('quick-date').value,
          description: document.getElementById('quick-desc').value.trim(),
          notes: document.getElementById('quick-notes').value.trim()
        });
        closeQuickAddModal();
        app.showToast('Transaction added successfully!', 'success');
        await loadDashboard();
      } catch (err) {
        app.showToast(err.message || 'Could not add transaction.', 'error');
      } finally {
        submitBtn.disabled = false;
      }
    });

    // Re-render charts on theme toggle
    document.addEventListener('oxygen:themechange', () => {
      if (lastChartData) renderCharts(lastChartData);
    });

    await loadDashboard();
  });
})();
