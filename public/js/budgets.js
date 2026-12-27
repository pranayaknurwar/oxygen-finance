/* OXYGEN Budget Management Controller */
(function () {
  'use strict';

  const app = window.OxygenApp;
  const api = window.OxygenAPI;

  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  let activeMonth = new Date().getMonth() + 1;
  let activeYear = new Date().getFullYear();
  let currentBudgets = [];

  function populatePeriodSelectors() {
    const monthSel = document.getElementById('budget-month');
    const yearSel = document.getElementById('budget-year');
    monthSel.innerHTML = MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
    monthSel.value = String(activeMonth);

    const years = [];
    for (let y = activeYear - 2; y <= activeYear + 2; y++) years.push(y);
    yearSel.innerHTML = years.map((y) => `<option value="${y}">${y}</option>`).join('');
    yearSel.value = String(activeYear);
  }

  function populateBudgetCategorySelect() {
    const sel = document.getElementById('b-category');
    const expenseCats = app.state.categories.filter((c) => c.type === 'expense');
    sel.innerHTML =
      '<option value="">Overall Monthly Budget (All Expenses)</option>' +
      expenseCats.map((c) => `<option value="${c.id}">${app.escapeHtml(c.name)}</option>`).join('');
  }

  async function loadBudgets() {
    try {
      const res = await api.get(`/api/budgets?month=${activeMonth}&year=${activeYear}`);
      currentBudgets = res.data || [];
      const s = res.summary;

      document.getElementById('b-stat-total').textContent = app.formatMoney(s.totalMonthlyBudget);
      document.getElementById('b-stat-spent').textContent = app.formatMoney(s.totalSpent);
      document.getElementById('b-stat-remaining').textContent = app.formatMoney(s.remainingBudget);
      document.getElementById('b-stat-remaining').className = `text-2xl font-extrabold mt-1 ${
        s.remainingBudget < 0 ? 'text-rose-500' : 'text-slate-900 dark:text-white'
      }`;
      document.getElementById('b-stat-util').textContent = `${s.utilizationPct}%`;

      const statusBadge = document.getElementById('b-stat-badge');
      if (s.totalMonthlyBudget <= 0) {
        statusBadge.textContent = 'Not configured';
        statusBadge.className = 'text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-200 dark:bg-navy-800 text-slate-500';
      } else if (s.status === 'exceeded') {
        statusBadge.textContent = 'Budget Exceeded';
        statusBadge.className = 'text-xs font-semibold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-500';
      } else if (s.status === 'warning') {
        statusBadge.textContent = 'Approaching Limit';
        statusBadge.className = 'text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-500';
      } else {
        statusBadge.textContent = 'On Track';
        statusBadge.className = 'text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500';
      }

      const overallBar = document.getElementById('b-overall-bar');
      overallBar.style.width = `${Math.min(s.utilizationPct, 100)}%`;
      overallBar.className = `h-full rounded-full transition-all duration-500 ${
        s.status === 'exceeded' ? 'bg-rose-500' : s.status === 'warning' ? 'bg-amber-400' : 'bg-emerald-500'
      }`;

      renderBudgetCards(currentBudgets);
      renderWarningsBanner(currentBudgets);
      app.loadNotifications();
    } catch (err) {
      app.showToast(err.message || 'Failed to load budgets.', 'error');
    }
  }

  function renderWarningsBanner(rows) {
    const banner = document.getElementById('budget-warnings-banner');
    const alerts = rows.filter((r) => r.status === 'exceeded' || r.status === 'warning');
    if (alerts.length === 0) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }
    const exceeded = alerts.filter((a) => a.status === 'exceeded');
    const warnings = alerts.filter((a) => a.status === 'warning');
    banner.className = `rounded-2xl border p-4 flex items-start gap-3 ${
      exceeded.length > 0
        ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
        : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
    }`;
    banner.innerHTML = `
      <i data-lucide="${exceeded.length > 0 ? 'alert-octagon' : 'alert-triangle'}" class="w-5 h-5 mt-0.5 shrink-0"></i>
      <div class="text-sm">
        <p class="font-bold">
          ${exceeded.length > 0
            ? `${exceeded.length} budget${exceeded.length === 1 ? '' : 's'} exceeded in ${MONTHS[activeMonth - 1]} ${activeYear}`
            : `${warnings.length} budget${warnings.length === 1 ? '' : 's'} approaching limit`}
        </p>
        <p class="text-xs mt-1 opacity-90">
          ${alerts.map((a) => `${app.escapeHtml(a.category_name)} (${a.utilizationPct}%)`).join(' • ')}
        </p>
      </div>
    `;
    app.refreshIcons();
  }

  function renderBudgetCards(rows) {
    const grid = document.getElementById('budgets-grid');
    if (rows.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full oxy-card p-10 text-center">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center mb-3">
            <i data-lucide="target" class="w-6 h-6"></i>
          </div>
          <h3 class="text-base font-bold text-slate-900 dark:text-white">No budgets set for ${MONTHS[activeMonth - 1]} ${activeYear}</h3>
          <p class="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-5">Set an overall monthly limit or individual category budgets to keep spending on track.</p>
          <button type="button" id="empty-add-budget" class="oxy-btn-primary">
            <i data-lucide="plus" class="w-4 h-4"></i>
            Create First Budget
          </button>
        </div>
      `;
      document.getElementById('empty-add-budget')?.addEventListener('click', () => openModal(null));
      app.refreshIcons();
      return;
    }

    grid.innerHTML = rows.map((b) => {
      const barColor =
        b.status === 'exceeded' ? 'bg-rose-500'
        : b.status === 'warning' ? 'bg-amber-400'
        : 'bg-emerald-500';
      const badgeClass =
        b.status === 'exceeded' ? 'bg-rose-500/15 text-rose-500'
        : b.status === 'warning' ? 'bg-amber-500/15 text-amber-500'
        : 'bg-emerald-500/15 text-emerald-500';
      const statusLabel =
        b.status === 'exceeded' ? 'Exceeded'
        : b.status === 'warning' ? 'Near Limit'
        : 'Within Budget';
      const isOverall = b.category_id === null;

      return `
        <div class="oxy-card-hover p-5 flex flex-col justify-between ${isOverall ? 'ring-1 ring-emerald-500/40' : ''}">
          <div>
            <div class="flex items-start justify-between gap-2 mb-4">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-10 h-10 rounded-xl ${isOverall ? 'bg-emerald-500 text-emerald-950' : 'bg-slate-100 dark:bg-navy-800 text-emerald-500'} flex items-center justify-center shrink-0">
                  <i data-lucide="${app.escapeHtml(b.category_icon)}" class="w-5 h-5"></i>
                </div>
                <div class="min-w-0">
                  <h3 class="text-sm font-bold text-slate-900 dark:text-white truncate">${app.escapeHtml(b.category_name)}</h3>
                  <span class="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full mt-0.5 ${badgeClass}">${statusLabel}</span>
                </div>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" data-action="edit" data-id="${b.id}" class="p-1.5 rounded-lg text-slate-400 hover:text-emerald-500 hover:bg-emerald-500/10 transition" title="Edit budget">
                  <i data-lucide="pencil" class="w-4 h-4"></i>
                </button>
                <button type="button" data-action="delete" data-id="${b.id}" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition" title="Delete budget">
                  <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
              </div>
            </div>

            <div class="flex items-baseline justify-between mb-2">
              <span class="text-lg font-extrabold text-slate-900 dark:text-white">${app.formatMoney(b.spent_amount)}</span>
              <span class="text-xs font-medium text-slate-500 dark:text-slate-400">of ${app.formatMoney(b.budget_amount)}</span>
            </div>

            <div class="h-2.5 w-full rounded-full bg-slate-200 dark:bg-navy-800 overflow-hidden mb-3">
              <div class="h-full ${barColor} rounded-full transition-all duration-500" style="width:${Math.min(b.utilizationPct, 100)}%"></div>
            </div>
          </div>

          <div class="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800/70">
            <span class="${b.remaining_amount < 0 ? 'text-rose-500 font-semibold' : 'text-slate-500 dark:text-slate-400'}">
              ${b.remaining_amount >= 0
                ? `${app.formatMoney(b.remaining_amount)} left`
                : `Over by ${app.formatMoney(Math.abs(b.remaining_amount))}`}
            </span>
            <span class="font-bold text-slate-700 dark:text-slate-300">${b.utilizationPct}%</span>
          </div>
        </div>
      `;
    }).join('');
    app.refreshIcons();
  }

  function openModal(budget = null) {
    const modal = document.getElementById('budget-modal');
    const titleEl = document.getElementById('budget-modal-title');
    const form = document.getElementById('budget-form');
    form.reset();
    populateBudgetCategorySelect();

    if (budget) {
      titleEl.textContent = `Edit ${budget.category_name}`;
      document.getElementById('b-id').value = budget.id;
      document.getElementById('b-category').value = budget.category_id === null ? '' : String(budget.category_id);
      document.getElementById('b-category').disabled = true;
      document.getElementById('b-amount').value = app.minorToInputValue(budget.budget_amount);
      document.getElementById('b-submit').textContent = 'Save Changes';
    } else {
      titleEl.textContent = `Set Budget (${MONTHS[activeMonth - 1]} ${activeYear})`;
      document.getElementById('b-id').value = '';
      document.getElementById('b-category').disabled = false;
      document.getElementById('b-submit').textContent = 'Save Budget';
    }
    modal.classList.remove('hidden');
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await app.bootstrapPage({
      pageId: 'budgets',
      title: 'Budgets',
      subtitle: 'Set monthly targets and monitor category spending limits'
    });
    if (!user) return;

    populatePeriodSelectors();

    document.getElementById('budget-month').addEventListener('change', (e) => {
      activeMonth = Number(e.target.value);
      loadBudgets();
    });
    document.getElementById('budget-year').addEventListener('change', (e) => {
      activeYear = Number(e.target.value);
      loadBudgets();
    });
    document.getElementById('btn-add-budget').addEventListener('click', () => openModal(null));

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.closeModal)?.classList.add('hidden');
      });
    });

    document.getElementById('budget-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('b-id').value;
      const amount = document.getElementById('b-amount').value;
      const catVal = document.getElementById('b-category').value;
      const submitBtn = document.getElementById('b-submit');
      submitBtn.disabled = true;

      try {
        if (id) {
          await api.put(`/api/budgets/${id}`, { amount });
          app.showToast('Budget updated!', 'success');
        } else {
          await api.post('/api/budgets', {
            category_id: catVal === '' ? null : Number(catVal),
            amount,
            month: activeMonth,
            year: activeYear
          });
          app.showToast('Budget created!', 'success');
        }
        document.getElementById('budget-modal').classList.add('hidden');
        await loadBudgets();
      } catch (err) {
        app.showToast(err.message || 'Could not save budget.', 'error');
      } finally {
        submitBtn.disabled = false;
      }
    });

    document.getElementById('budgets-grid').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const id = Number(btn.dataset.id);
      const b = currentBudgets.find((r) => r.id === id);
      if (!b) return;

      if (btn.dataset.action === 'edit') {
        openModal(b);
      } else if (btn.dataset.action === 'delete') {
        const ok = await app.confirmDialog({
          title: 'Delete Budget?',
          message: `Remove the budget for "${b.category_name}" in ${MONTHS[activeMonth - 1]} ${activeYear}?`,
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await api.del(`/api/budgets/${id}`);
          app.showToast('Budget deleted.', 'success');
          await loadBudgets();
        } catch (err) {
          app.showToast(err.message || 'Failed to delete budget.', 'error');
        }
      }
    });

    await loadBudgets();
  });
})();
