/* OXYGEN Transactions & Category Management Controller */
(function () {
  'use strict';

  const app = window.OxygenApp;
  const api = window.OxygenAPI;

  const AVAILABLE_ICONS = [
    'utensils', 'shopping-bag', 'car', 'film', 'zap', 'heart-pulse', 'graduation-cap',
    'plane', 'home', 'tag', 'briefcase', 'laptop', 'building-2', 'trending-up', 'gift',
    'coins', 'coffee', 'smartphone', 'wifi', 'shield', 'music', 'dumbbell', 'book',
    'wallet', 'credit-card', 'piggy-bank', 'landmark', 'award', 'wrench', 'sparkles'
  ];

  let currentPage = 1;
  let totalPages = 1;
  let searchTimer = null;
  let currentRows = [];

  function populateFilterCategories() {
    const select = document.getElementById('filter-category');
    if (!select) return;
    const prev = select.value;
    select.innerHTML = '<option value="">All Categories</option>' +
      app.state.categories
        .map((c) => `<option value="${c.id}">${app.escapeHtml(c.name)} (${c.type})</option>`)
        .join('');
    select.value = prev;
  }

  function populateTxFormCategories(type, selectedId = null) {
    const select = document.getElementById('tx-category');
    if (!select) return;
    const filtered = app.state.categories.filter((c) => c.type === type);
    select.innerHTML = filtered
      .map((c) => `<option value="${c.id}">${app.escapeHtml(c.name)}</option>`)
      .join('');
    if (selectedId) select.value = String(selectedId);
  }

  function buildQuery() {
    const params = new URLSearchParams({
      page: String(currentPage),
      limit: '15',
      sort: document.getElementById('filter-sort').value || 'newest'
    });
    const fields = {
      search: 'filter-search',
      type: 'filter-type',
      category_id: 'filter-category',
      start_date: 'filter-start',
      end_date: 'filter-end',
      min_amount: 'filter-min',
      max_amount: 'filter-max'
    };
    for (const [key, id] of Object.entries(fields)) {
      const val = document.getElementById(id)?.value.trim();
      if (val) params.set(key, val);
    }
    return params.toString();
  }

  async function loadTransactions() {
    const tbody = document.getElementById('tx-table-body');
    try {
      const res = await api.get(`/api/transactions?${buildQuery()}`);
      currentRows = res.data || [];
      const p = res.pagination;
      totalPages = p.totalPages;
      currentPage = p.page;

      document.getElementById('tx-summary-income').textContent = app.formatMoney(res.summary.filteredIncome);
      document.getElementById('tx-summary-expense').textContent = app.formatMoney(res.summary.filteredExpense);
      document.getElementById('tx-summary-net').textContent = app.formatMoney(res.summary.filteredNet);
      document.getElementById('tx-total-count').textContent = `${p.total} record${p.total === 1 ? '' : 's'}`;
      document.getElementById('page-indicator').textContent = `Page ${p.page} of ${p.totalPages}`;
      document.getElementById('btn-prev-page').disabled = p.page <= 1;
      document.getElementById('btn-next-page').disabled = p.page >= p.totalPages;

      if (currentRows.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" class="py-12 text-center">
              <div class="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-navy-800 text-slate-400 flex items-center justify-center mb-3">
                <i data-lucide="inbox" class="w-6 h-6"></i>
              </div>
              <p class="text-sm font-semibold text-slate-900 dark:text-white">No transactions match your filters</p>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Try adjusting your search criteria or add a new transaction.</p>
            </td>
          </tr>
        `;
        app.refreshIcons();
        return;
      }

      tbody.innerHTML = currentRows.map((tx) => `
        <tr class="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50 dark:hover:bg-navy-800/40 transition">
          <td class="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">${app.escapeHtml(app.formatDisplayDate(tx.transaction_date))}</td>
          <td class="py-3.5 px-4">
            <div class="flex items-center gap-3">
              <div class="w-8 h-8 rounded-lg ${tx.type === 'income' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'} flex items-center justify-center shrink-0">
                <i data-lucide="${app.escapeHtml(tx.category_icon)}" class="w-4 h-4"></i>
              </div>
              <div class="min-w-0">
                <button type="button" data-action="view" data-id="${tx.id}" class="text-sm font-semibold text-slate-900 dark:text-white hover:text-emerald-500 transition text-left truncate max-w-[200px] block">${app.escapeHtml(tx.title)}</button>
                ${tx.description ? `<p class="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[220px]">${app.escapeHtml(tx.description)}</p>` : ''}
              </div>
            </div>
          </td>
          <td class="py-3.5 px-4">
            <span class="text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-navy-800 px-2.5 py-1 rounded-lg whitespace-nowrap">${app.escapeHtml(tx.category_name)}</span>
          </td>
          <td class="py-3.5 px-4">
            <span class="${tx.type === 'income' ? 'oxy-badge-income' : 'oxy-badge-expense'} capitalize">${tx.type}</span>
          </td>
          <td class="py-3.5 px-4 text-right font-bold text-sm whitespace-nowrap ${tx.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">
            ${tx.type === 'income' ? '+' : '-'}${app.formatMoney(tx.amount)}
          </td>
          <td class="py-3.5 px-4 text-right whitespace-nowrap">
            <div class="inline-flex items-center gap-1">
              <button type="button" data-action="view" data-id="${tx.id}" class="p-1.5 rounded-lg text-slate-500 hover:text-sky-500 hover:bg-sky-500/10 transition" title="View details" aria-label="View transaction details">
                <i data-lucide="eye" class="w-4 h-4"></i>
              </button>
              <button type="button" data-action="edit" data-id="${tx.id}" class="p-1.5 rounded-lg text-slate-500 hover:text-emerald-500 hover:bg-emerald-500/10 transition" title="Edit" aria-label="Edit transaction">
                <i data-lucide="pencil" class="w-4 h-4"></i>
              </button>
              <button type="button" data-action="delete" data-id="${tx.id}" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-rose-500/10 transition" title="Delete" aria-label="Delete transaction">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            </div>
          </td>
        </tr>
      `).join('');

      app.refreshIcons();
    } catch (err) {
      app.showToast(err.message || 'Failed to load transactions.', 'error');
    }
  }

  function openTxModal(tx = null) {
    const modal = document.getElementById('tx-modal');
    const titleEl = document.getElementById('tx-modal-title');
    const form = document.getElementById('tx-form');
    form.reset();

    if (tx) {
      titleEl.textContent = 'Edit Transaction';
      document.getElementById('tx-id').value = tx.id;
      document.getElementById('tx-title').value = tx.title;
      document.getElementById('tx-amount').value = app.minorToInputValue(tx.amount);
      document.getElementById('tx-type').value = tx.type;
      populateTxFormCategories(tx.type, tx.category_id);
      document.getElementById('tx-date').value = tx.transaction_date;
      document.getElementById('tx-description').value = tx.description || '';
      document.getElementById('tx-notes').value = tx.notes || '';
      document.getElementById('tx-submit').textContent = 'Save Changes';
    } else {
      titleEl.textContent = 'Add Transaction';
      document.getElementById('tx-id').value = '';
      document.getElementById('tx-type').value = 'expense';
      populateTxFormCategories('expense');
      document.getElementById('tx-date').value = app.todayISO();
      document.getElementById('tx-submit').textContent = 'Add Transaction';
    }
    modal.classList.remove('hidden');
  }

  function openDetailModal(tx) {
    const body = document.getElementById('tx-detail-body');
    body.innerHTML = `
      <div class="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
        <div class="flex items-center gap-3">
          <div class="w-11 h-11 rounded-xl ${tx.type === 'income' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'} flex items-center justify-center">
            <i data-lucide="${app.escapeHtml(tx.category_icon)}" class="w-5 h-5"></i>
          </div>
          <div>
            <h4 class="text-base font-bold text-slate-900 dark:text-white">${app.escapeHtml(tx.title)}</h4>
            <span class="${tx.type === 'income' ? 'oxy-badge-income' : 'oxy-badge-expense'} capitalize mt-0.5">${tx.type}</span>
          </div>
        </div>
        <p class="text-xl font-extrabold ${tx.type === 'income' ? 'text-emerald-500' : 'text-rose-500'}">
          ${tx.type === 'income' ? '+' : '-'}${app.formatMoney(tx.amount)}
        </p>
      </div>
      <dl class="grid grid-cols-2 gap-4 py-4 text-sm">
        <div>
          <dt class="text-xs font-semibold uppercase text-slate-400">Category</dt>
          <dd class="font-medium text-slate-900 dark:text-white mt-0.5">${app.escapeHtml(tx.category_name)}</dd>
        </div>
        <div>
          <dt class="text-xs font-semibold uppercase text-slate-400">Date</dt>
          <dd class="font-medium text-slate-900 dark:text-white mt-0.5">${app.escapeHtml(app.formatDisplayDate(tx.transaction_date))}</dd>
        </div>
        <div class="col-span-2">
          <dt class="text-xs font-semibold uppercase text-slate-400">Description</dt>
          <dd class="text-slate-700 dark:text-slate-300 mt-0.5">${app.escapeHtml(tx.description || '—')}</dd>
        </div>
        <div class="col-span-2">
          <dt class="text-xs font-semibold uppercase text-slate-400">Notes</dt>
          <dd class="text-slate-700 dark:text-slate-300 mt-0.5 whitespace-pre-wrap">${app.escapeHtml(tx.notes || '—')}</dd>
        </div>
        <div>
          <dt class="text-xs font-semibold uppercase text-slate-400">Created</dt>
          <dd class="text-xs text-slate-500 mt-0.5">${app.escapeHtml(tx.created_at)}</dd>
        </div>
        <div>
          <dt class="text-xs font-semibold uppercase text-slate-400">Updated</dt>
          <dd class="text-xs text-slate-500 mt-0.5">${app.escapeHtml(tx.updated_at)}</dd>
        </div>
      </dl>
    `;
    document.getElementById('tx-detail-edit').onclick = () => {
      document.getElementById('tx-detail-modal').classList.add('hidden');
      openTxModal(tx);
    };
    document.getElementById('tx-detail-modal').classList.remove('hidden');
    app.refreshIcons();
  }

  /* Category Manager */
  async function refreshCategories() {
    const res = await api.get('/api/categories');
    app.state.categories = res.data || [];
    populateFilterCategories();
    renderCategoriesList();
  }

  function renderCategoriesList() {
    const list = document.getElementById('categories-list');
    if (!list) return;
    const cats = app.state.categories;
    if (cats.length === 0) {
      list.innerHTML = '<p class="text-sm text-slate-500 py-4 text-center">No categories found.</p>';
      return;
    }

    list.innerHTML = cats.map((cat) => `
      <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-navy-950/60 border border-slate-200/80 dark:border-slate-800/80">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-8 h-8 rounded-lg ${cat.type === 'income' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'} flex items-center justify-center shrink-0">
            <i data-lucide="${app.escapeHtml(cat.icon)}" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0">
            <p class="text-sm font-semibold text-slate-900 dark:text-white truncate">${app.escapeHtml(cat.name)}</p>
            <p class="text-xs text-slate-500 capitalize">${cat.type} • ${cat.transaction_count} txn${cat.transaction_count === 1 ? '' : 's'}</p>
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" data-cat-edit="${cat.id}" class="p-1.5 rounded-lg text-slate-500 hover:text-emerald-500 hover:bg-emerald-500/10" title="Edit category">
            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
          </button>
          <button type="button" data-cat-delete="${cat.id}" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-rose-500/10" title="Delete category">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>
    `).join('');
    app.refreshIcons();
  }

  function resetCategoryForm() {
    document.getElementById('cat-id').value = '';
    document.getElementById('cat-name').value = '';
    document.getElementById('cat-type').value = 'expense';
    document.getElementById('cat-type').disabled = false;
    document.getElementById('cat-icon').value = 'tag';
    document.getElementById('cat-submit').textContent = 'Add Category';
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await app.bootstrapPage({
      pageId: 'transactions',
      title: 'Transactions',
      subtitle: 'Search, filter, manage transactions and custom categories'
    });
    if (!user) return;

    populateFilterCategories();

    // Populate icon picker
    const iconSel = document.getElementById('cat-icon');
    if (iconSel) {
      iconSel.innerHTML = AVAILABLE_ICONS.map((ic) => `<option value="${ic}">${ic}</option>`).join('');
    }

    // Buttons
    document.getElementById('btn-add-tx').addEventListener('click', () => openTxModal(null));
    document.getElementById('btn-manage-categories').addEventListener('click', async () => {
      resetCategoryForm();
      await refreshCategories();
      document.getElementById('categories-modal').classList.remove('hidden');
    });

    document.getElementById('btn-export-filtered').addEventListener('click', () => {
      const qs = new URLSearchParams();
      ['type', 'category_id', 'start_date', 'end_date'].forEach((k) => {
        const elId = {
          type: 'filter-type',
          category_id: 'filter-category',
          start_date: 'filter-start',
          end_date: 'filter-end'
        }[k];
        const v = document.getElementById(elId)?.value.trim();
        if (v) qs.set(k, v);
      });
      api.downloadUrl(`/api/export/csv?${qs.toString()}`);
    });

    // Close modals
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.closeModal)?.classList.add('hidden');
      });
    });

    // Transaction type change updates categories
    document.getElementById('tx-type').addEventListener('change', (e) => {
      populateTxFormCategories(e.target.value);
    });

    // Transaction form submit (create or update)
    document.getElementById('tx-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('tx-id').value;
      const submitBtn = document.getElementById('tx-submit');
      submitBtn.disabled = true;

      const payload = {
        title: document.getElementById('tx-title').value.trim(),
        amount: document.getElementById('tx-amount').value,
        type: document.getElementById('tx-type').value,
        category_id: document.getElementById('tx-category').value,
        transaction_date: document.getElementById('tx-date').value,
        description: document.getElementById('tx-description').value.trim(),
        notes: document.getElementById('tx-notes').value.trim()
      };

      try {
        if (id) {
          await api.put(`/api/transactions/${id}`, payload);
          app.showToast('Transaction updated!', 'success');
        } else {
          await api.post('/api/transactions', payload);
          app.showToast('Transaction added!', 'success');
        }
        document.getElementById('tx-modal').classList.add('hidden');
        await loadTransactions();
      } catch (err) {
        app.showToast(err.message || 'Could not save transaction.', 'error');
      } finally {
        submitBtn.disabled = false;
      }
    });

    // Table actions delegation
    document.getElementById('tx-table-body').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const id = Number(btn.dataset.id);
      const tx = currentRows.find((r) => r.id === id);
      if (!tx) return;

      if (btn.dataset.action === 'view') {
        openDetailModal(tx);
      } else if (btn.dataset.action === 'edit') {
        openTxModal(tx);
      } else if (btn.dataset.action === 'delete') {
        const ok = await app.confirmDialog({
          title: 'Delete Transaction?',
          message: `Are you sure you want to delete "${tx.title}" (${app.formatMoney(tx.amount)})? This action cannot be undone.`,
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await api.del(`/api/transactions/${id}`);
          app.showToast('Transaction deleted.', 'success');
          await loadTransactions();
        } catch (err) {
          app.showToast(err.message || 'Failed to delete transaction.', 'error');
        }
      }
    });

    // Category form submit
    document.getElementById('cat-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('cat-id').value;
      const payload = {
        name: document.getElementById('cat-name').value.trim(),
        type: document.getElementById('cat-type').value,
        icon: document.getElementById('cat-icon').value
      };
      try {
        if (id) {
          await api.put(`/api/categories/${id}`, payload);
          app.showToast('Category updated.', 'success');
        } else {
          await api.post('/api/categories', payload);
          app.showToast('Category created.', 'success');
        }
        resetCategoryForm();
        await refreshCategories();
        await loadTransactions();
      } catch (err) {
        app.showToast(err.message || 'Could not save category.', 'error');
      }
    });

    document.getElementById('cat-reset').addEventListener('click', resetCategoryForm);

    document.getElementById('categories-list').addEventListener('click', async (e) => {
      const editBtn = e.target.closest('[data-cat-edit]');
      const delBtn = e.target.closest('[data-cat-delete]');
      if (editBtn) {
        const id = Number(editBtn.dataset.catEdit);
        const cat = app.state.categories.find((c) => c.id === id);
        if (!cat) return;
        document.getElementById('cat-id').value = cat.id;
        document.getElementById('cat-name').value = cat.name;
        document.getElementById('cat-type').value = cat.type;
        document.getElementById('cat-type').disabled = true;
        document.getElementById('cat-icon').value = cat.icon;
        document.getElementById('cat-submit').textContent = 'Update Category';
      } else if (delBtn) {
        const id = Number(delBtn.dataset.catDelete);
        const cat = app.state.categories.find((c) => c.id === id);
        if (!cat) return;
        const ok = await app.confirmDialog({
          title: 'Delete Category?',
          message: `Delete category "${cat.name}"? Categories currently used by transactions or budgets cannot be deleted.`,
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await api.del(`/api/categories/${id}`);
          app.showToast('Category deleted.', 'success');
          await refreshCategories();
        } catch (err) {
          app.showToast(err.message || 'Cannot delete category.', 'error');
        }
      }
    });

    // Filters
    document.getElementById('filter-search').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        currentPage = 1;
        loadTransactions();
      }, 280);
    });

    ['filter-type', 'filter-category', 'filter-sort', 'filter-start', 'filter-end', 'filter-min', 'filter-max'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', () => {
        currentPage = 1;
        loadTransactions();
      });
    });

    document.getElementById('btn-clear-filters').addEventListener('click', () => {
      ['filter-search', 'filter-type', 'filter-category', 'filter-start', 'filter-end', 'filter-min', 'filter-max'].forEach((id) => {
        document.getElementById(id).value = '';
      });
      document.getElementById('filter-sort').value = 'newest';
      currentPage = 1;
      loadTransactions();
    });

    // Pagination
    document.getElementById('btn-prev-page').addEventListener('click', () => {
      if (currentPage > 1) {
        currentPage--;
        loadTransactions();
      }
    });
    document.getElementById('btn-next-page').addEventListener('click', () => {
      if (currentPage < totalPages) {
        currentPage++;
        loadTransactions();
      }
    });

    await loadTransactions();
  });
})();
