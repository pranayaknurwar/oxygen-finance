/* OXYGEN Authentication Page Controller (Login & Register) */
(function () {
  'use strict';

  function showAuthAlert(message, type = 'error') {
    const el = document.getElementById('auth-alert');
    if (!el) return;
    el.className = `mb-4 rounded-xl px-4 py-3 text-sm font-medium border flex items-start gap-2.5 ${
      type === 'success'
        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
        : 'bg-rose-500/15 border-rose-500/30 text-rose-700 dark:text-rose-300'
    }`;
    el.innerHTML = `<i data-lucide="${type === 'success' ? 'check-circle-2' : 'alert-circle'}" class="w-4 h-4 mt-0.5 shrink-0"></i><span>${escapeText(message)}</span>`;
    el.classList.remove('hidden');
    if (window.lucide) window.lucide.createIcons();
  }

  function escapeText(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function hideAuthAlert() {
    const el = document.getElementById('auth-alert');
    if (el) el.classList.add('hidden');
  }

  function setLoading(btn, loading, defaultLabel) {
    if (!btn) return;
    btn.disabled = loading;
    btn.innerHTML = loading
      ? '<span class="inline-block w-4 h-4 border-2 border-emerald-950/30 border-t-emerald-950 rounded-full animate-spin"></span><span>Please wait...</span>'
      : defaultLabel;
  }

  // Theme toggle on auth pages
  function initAuthTheme() {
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
    const toggleBtn = document.getElementById('auth-theme-toggle');
    const syncIcon = () => {
      const icon = toggleBtn?.querySelector('i');
      if (icon) {
        icon.setAttribute(
          'data-lucide',
          document.documentElement.classList.contains('dark') ? 'sun' : 'moon'
        );
      }
      if (window.lucide) window.lucide.createIcons();
    };
    syncIcon();
    toggleBtn?.addEventListener('click', () => {
      const isDark = document.documentElement.classList.toggle('dark');
      try {
        localStorage.setItem('oxygen_theme', isDark ? 'dark' : 'light');
      } catch (_) {
        // ignore
      }
      syncIcon();
    });
  }

  // Password visibility toggles
  function initPasswordToggles() {
    document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.togglePassword);
        if (!target) return;
        const isPassword = target.type === 'password';
        target.type = isPassword ? 'text' : 'password';
        const icon = btn.querySelector('i');
        if (icon) icon.setAttribute('data-lucide', isPassword ? 'eye-off' : 'eye');
        if (window.lucide) window.lucide.createIcons();
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initAuthTheme();
    initPasswordToggles();
    if (window.lucide) window.lucide.createIcons();

    const loginForm = document.getElementById('login-form');
    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideAuthAlert();
        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;
        const btn = document.getElementById('login-submit');
        const origHtml = btn.innerHTML;

        if (!email || !password) {
          showAuthAlert('Please enter both your email and password.');
          return;
        }

        setLoading(btn, true, origHtml);
        try {
          const res = await window.OxygenAPI.post(
            '/api/auth/login',
            { email, password },
            { skipAuthRedirect: true }
          );
          if (res.csrfToken) window.OxygenAPI.setCsrfToken(res.csrfToken);
          showAuthAlert('Signed in! Redirecting to your dashboard...', 'success');
          window.location.href = '/dashboard.html';
        } catch (err) {
          showAuthAlert(err.message || 'Invalid email or password.');
          setLoading(btn, false, origHtml);
        }
      });
    }

    const registerForm = document.getElementById('register-form');
    if (registerForm) {
      registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideAuthAlert();
        const name = document.getElementById('name').value.trim();
        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;
        const confirmPassword = document.getElementById('confirm-password').value;
        const btn = document.getElementById('register-submit');
        const origHtml = btn.innerHTML;

        if (name.length < 2) {
          showAuthAlert('Please enter your full name (at least 2 characters).');
          return;
        }
        if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
          showAuthAlert('Password must be at least 8 characters and include a letter and a number.');
          return;
        }
        if (password !== confirmPassword) {
          showAuthAlert('Passwords do not match.');
          return;
        }

        setLoading(btn, true, origHtml);
        try {
          const res = await window.OxygenAPI.post(
            '/api/auth/register',
            { name, email, password },
            { skipAuthRedirect: true }
          );
          if (res.csrfToken) window.OxygenAPI.setCsrfToken(res.csrfToken);
          showAuthAlert('Account created! Setting up your dashboard...', 'success');
          window.location.href = '/dashboard.html';
        } catch (err) {
          showAuthAlert(err.message || 'Registration failed.');
          setLoading(btn, false, origHtml);
        }
      });
    }
  });
})();
