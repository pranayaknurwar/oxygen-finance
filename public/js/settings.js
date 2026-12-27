/* OXYGEN Settings Controller */
(function () {
  'use strict';

  const app = window.OxygenApp;
  const api = window.OxygenAPI;

  async function loadSettings() {
    try {
      const res = await api.get('/api/settings');
      const user = res.user;
      document.getElementById('set-name').value = user.name;
      document.getElementById('set-email').value = user.email;
      document.getElementById('set-theme').value = user.theme || 'dark';
      document.getElementById('set-date-format').value = user.date_format || 'YYYY-MM-DD';

      const currencySel = document.getElementById('set-currency');
      currencySel.innerHTML = (res.options.currencies || [])
        .map((c) => `<option value="${c.code}">${app.escapeHtml(c.name)}</option>`)
        .join('');
      currencySel.value = user.currency || 'INR';

      document.getElementById('set-created-at').textContent = user.created_at;
    } catch (err) {
      app.showToast(err.message || 'Failed to load settings.', 'error');
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await app.bootstrapPage({
      pageId: 'settings',
      title: 'Settings',
      subtitle: 'Manage your profile, preferences, security, and account'
    });
    if (!user) return;

    await loadSettings();

    // Profile & Email form
    document.getElementById('form-profile').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('btn-save-profile');
      btn.disabled = true;
      try {
        const res = await api.put('/api/settings', {
          name: document.getElementById('set-name').value.trim(),
          email: document.getElementById('set-email').value.trim(),
          current_password: document.getElementById('set-email-password').value || undefined
        });
        document.getElementById('set-email-password').value = '';
        app.updateSidebarUser(res.user);
        app.showToast('Profile updated successfully.', 'success');
      } catch (err) {
        app.showToast(err.message || 'Failed to update profile.', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Preferences form
    document.getElementById('form-preferences').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('btn-save-prefs');
      btn.disabled = true;
      const theme = document.getElementById('set-theme').value;
      try {
        const res = await api.put('/api/settings', {
          currency: document.getElementById('set-currency').value,
          theme,
          date_format: document.getElementById('set-date-format').value
        });
        app.updateSidebarUser(res.user);
        app.applyTheme(theme);
        app.showToast('Preferences saved!', 'success');
      } catch (err) {
        app.showToast(err.message || 'Failed to save preferences.', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Password change form
    document.getElementById('form-password').addEventListener('submit', async (e) => {
      e.preventDefault();
      const cur = document.getElementById('pw-current').value;
      const next = document.getElementById('pw-new').value;
      const confirm = document.getElementById('pw-confirm').value;

      if (next !== confirm) {
        app.showToast('New passwords do not match.', 'warning');
        return;
      }

      const btn = document.getElementById('btn-save-password');
      btn.disabled = true;
      try {
        await api.put('/api/settings', {
          current_password: cur,
          new_password: next
        });
        document.getElementById('form-password').reset();
        app.showToast('Password changed successfully!', 'success');
      } catch (err) {
        app.showToast(err.message || 'Failed to change password.', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Logout
    document.getElementById('btn-settings-logout').addEventListener('click', async () => {
      try {
        await api.post('/api/auth/logout');
        window.location.href = '/';
      } catch (err) {
        app.showToast(err.message || 'Logout failed.', 'error');
      }
    });

    // Delete account
    document.getElementById('btn-open-delete').addEventListener('click', () => {
      document.getElementById('delete-account-form').reset();
      document.getElementById('delete-account-modal').classList.remove('hidden');
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.closeModal)?.classList.add('hidden');
      });
    });

    document.getElementById('delete-account-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('btn-confirm-delete');
      btn.disabled = true;
      try {
        await api.del('/api/settings/account', {
          password: document.getElementById('del-password').value,
          confirmation: document.getElementById('del-confirm').value.trim()
        });
        app.showToast('Account deleted. Goodbye!', 'info');
        setTimeout(() => {
          window.location.href = '/';
        }, 700);
      } catch (err) {
        app.showToast(err.message || 'Could not delete account.', 'error');
        btn.disabled = false;
      }
    });
  });
})();
