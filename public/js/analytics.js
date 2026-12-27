/* OXYGEN Analytics & Reports Controller */
(function () {
  'use strict';

  const app = window.OxygenApp;
  const api = window.OxygenAPI;

  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  let charts = [];
  let cachedMonthly = null;
  let cachedCats = null;

  function buildFilterParams() {
    const qs = new URLSearchParams();
    const year = document.getElementById('an-year').value;
    const month = document.getElementById('an-month').value;
    const cat = document.getElementById('an-category').value;
    const type = document.getElementById('an-type').value;
    const start = document.getElementById('an-start').value;
    const end = document.getElementById('an-end').value;

    if (year) qs.set('year', year);
    if (month) qs.set('month', month);
    if (cat) qs.set('category_id', cat);
    if (type) qs.set('type', type);
    if (start && end) {
      qs.set('start_date', start);
      qs.set('end_date', end);
    }
    return qs.toString();
  }

  function destroyCharts() {
    charts.forEach((c) => c.destroy());
    charts = [];
  }

  function renderSummary(monthlyData) {
    const s = monthlyData.summary;
    document.getElementById('an-income').textContent = app.formatMoney(s.totalIncome);
    document.getElementById('an-expenses').textContent = app.formatMoney(s.totalExpenses);
    document.getElementById('an-savings').textContent = app.formatMoney(s.netSavings);
    document.getElementById('an-savings').className = `text-2xl font-extrabold mt-1 ${
      s.netSavings >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
    }`;
    document.getElementById('an-avg-daily').textContent = app.formatMoney(s.averageDailySpending);
    document.getElementById('an-top-cat').textContent = s.highestSpendingCategory
      ? s.highestSpendingCategory.name
      : '—';
    document.getElementById('an-top-cat-amt').textContent = s.highestSpendingCategory
      ? app.formatMoney(s.highestSpendingCategory.total)
      : 'No expenses in range';

    const tbody = document.getElementById('an-monthly-table');
    tbody.innerHTML = monthlyData.monthly.map((m) => `
      <tr class="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50 dark:hover:bg-navy-800/40 transition">
        <td class="py-3 px-4 font-semibold text-sm text-slate-900 dark:text-white">${app.escapeHtml(m.label)} ${monthlyData.year}</td>
        <td class="py-3 px-4 text-right text-sm font-medium text-emerald-600 dark:text-emerald-400">${app.formatMoney(m.income)}</td>
        <td class="py-3 px-4 text-right text-sm font-medium text-rose-600 dark:text-rose-400">${app.formatMoney(m.expense)}</td>
        <td class="py-3 px-4 text-right text-sm font-bold ${m.savings >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}">${app.formatMoney(m.savings)}</td>
        <td class="py-3 px-4 text-right text-xs text-slate-500">${m.count}</td>
      </tr>
    `).join('');
  }

  function renderCharts(monthlyData, catData) {
    if (!window.Chart) return;
    destroyCharts();
    const colors = app.getChartColors();
    const labels = monthlyData.monthly.map((m) => m.label);

    const tooltipMoney = {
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

    // 1. Income vs Expense grouped bar
    charts.push(new Chart(document.getElementById('an-chart-ie'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Income',
            data: monthlyData.monthly.map((m) => m.income / 100),
            backgroundColor: colors.emerald,
            borderRadius: 6
          },
          {
            label: 'Expenses',
            data: monthlyData.monthly.map((m) => m.expense / 100),
            backgroundColor: colors.rose,
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: colors.text } }, tooltip: tooltipMoney },
        scales: {
          x: { ticks: { color: colors.text }, grid: { display: false } },
          y: {
            beginAtZero: true,
            ticks: { color: colors.text, callback: (v) => app.formatCompactMoney(Math.round(v * 100)) },
            grid: { color: colors.grid }
          }
        }
      }
    }));

    // 2. Monthly Spending Trends
    charts.push(new Chart(document.getElementById('an-chart-spending'), {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Monthly Spending',
          data: monthlyData.monthly.map((m) => m.expense / 100),
          borderColor: colors.rose,
          backgroundColor: colors.roseSoft,
          borderWidth: 2.5,
          fill: true,
          tension: 0.35
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: colors.text } }, tooltip: tooltipMoney },
        scales: {
          x: { ticks: { color: colors.text }, grid: { display: false } },
          y: {
            beginAtZero: true,
            ticks: { color: colors.text, callback: (v) => app.formatCompactMoney(Math.round(v * 100)) },
            grid: { color: colors.grid }
          }
        }
      }
    }));

    // 3. Category-wise Expenses
    const cats = catData.categories || [];
    const catCanvas = document.getElementById('an-chart-categories');
    const catEmpty = document.getElementById('an-cat-empty');
    if (cats.length === 0) {
      catCanvas.classList.add('hidden');
      catEmpty.classList.remove('hidden');
    } else {
      catCanvas.classList.remove('hidden');
      catEmpty.classList.add('hidden');
      charts.push(new Chart(catCanvas, {
        type: 'doughnut',
        data: {
          labels: cats.map((c) => `${c.name} (${c.percentage}%)`),
          datasets: [{
            data: cats.map((c) => c.total / 100),
            backgroundColor: cats.map((_, i) => colors.palette[i % colors.palette.length]),
            borderColor: colors.isDark ? '#0b1120' : '#ffffff',
            borderWidth: 2
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          plugins: {
            legend: { position: 'bottom', labels: { color: colors.text, boxWidth: 11, font: { size: 11 } } },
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
      }));
    }

    // 4. Savings Trends
    charts.push(new Chart(document.getElementById('an-chart-savings'), {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Net Savings',
          data: monthlyData.monthly.map((m) => m.savings / 100),
          borderColor: colors.emerald,
          backgroundColor: colors.emeraldSoft,
          borderWidth: 2.5,
          fill: true,
          tension: 0.35
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: colors.text } }, tooltip: tooltipMoney },
        scales: {
          x: { ticks: { color: colors.text }, grid: { display: false } },
          y: {
            ticks: { color: colors.text, callback: (v) => app.formatCompactMoney(Math.round(v * 100)) },
            grid: { color: colors.grid }
          }
        }
      }
    }));

    // 5. Budget Utilization
    const budCanvas = document.getElementById('an-chart-budgets');
    const budEmpty = document.getElementById('an-bud-empty');
    const budgets = monthlyData.budgets || [];
    if (budgets.length === 0) {
      budCanvas.classList.add('hidden');
      budEmpty.classList.remove('hidden');
    } else {
      budCanvas.classList.remove('hidden');
      budEmpty.classList.add('hidden');
      const topBudgets = budgets.slice(0, 10);
      charts.push(new Chart(budCanvas, {
        type: 'bar',
        data: {
          labels: topBudgets.map((b) => b.label),
          datasets: [{
            label: 'Utilization %',
            data: topBudgets.map((b) => b.utilizationPct),
            backgroundColor: topBudgets.map((b) =>
              b.status === 'exceeded' ? colors.rose : b.status === 'warning' ? colors.amber : colors.emerald
            ),
            borderRadius: 6
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: colors.tooltipBg,
              titleColor: colors.tooltipText,
              bodyColor: colors.tooltipText,
              borderColor: colors.tooltipBorder,
              borderWidth: 1,
              callbacks: { label: (ctx) => `${ctx.raw}% utilized` }
            }
          },
          scales: {
            x: { beginAtZero: true, ticks: { color: colors.text, callback: (v) => `${v}%` }, grid: { color: colors.grid } },
            y: { ticks: { color: colors.text, font: { size: 11 } }, grid: { display: false } }
          }
        }
      }));
    }
  }

  async function loadAnalytics() {
    const qs = buildFilterParams();
    try {
      const [mRes, cRes] = await Promise.all([
        api.get(`/api/analytics/monthly?${qs}`),
        api.get(`/api/analytics/categories?${qs}`)
      ]);
      cachedMonthly = mRes;
      cachedCats = cRes;
      renderSummary(mRes);
      renderCharts(mRes, cRes);
    } catch (err) {
      app.showToast(err.message || 'Failed to load analytics.', 'error');
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await app.bootstrapPage({
      pageId: 'analytics',
      title: 'Analytics & Reports',
      subtitle: 'Deep insights into your income, expenses, savings, and budget trends'
    });
    if (!user) return;

    const now = new Date();
    const yearSel = document.getElementById('an-year');
    for (let y = now.getFullYear(); y >= now.getFullYear() - 5; y--) {
      yearSel.innerHTML += `<option value="${y}">${y}</option>`;
    }
    yearSel.value = String(now.getFullYear());

    const monthSel = document.getElementById('an-month');
    monthSel.innerHTML = '<option value="">All Months</option>' +
      MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');

    const catSel = document.getElementById('an-category');
    catSel.innerHTML = '<option value="">All Categories</option>' +
      app.state.categories.map((c) => `<option value="${c.id}">${app.escapeHtml(c.name)} (${c.type})</option>`).join('');

    document.getElementById('an-apply').addEventListener('click', loadAnalytics);
    document.getElementById('an-reset').addEventListener('click', () => {
      yearSel.value = String(now.getFullYear());
      monthSel.value = '';
      catSel.value = '';
      document.getElementById('an-type').value = '';
      document.getElementById('an-start').value = '';
      document.getElementById('an-end').value = '';
      loadAnalytics();
    });

    document.getElementById('an-export-btn').addEventListener('click', () => {
      api.downloadUrl(`/api/analytics/export?${buildFilterParams()}`);
    });

    document.addEventListener('oxygen:themechange', () => {
      if (cachedMonthly && cachedCats) renderCharts(cachedMonthly, cachedCats);
    });

    await loadAnalytics();
  });
})();
