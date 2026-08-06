/* ============================================================
   WatchWise — Auth JS (Login / Register / Session Guard)
   ============================================================ */

const TOKEN_KEY = 'ww_token';
const USER_KEY  = 'ww_user';

/* ── Token helpers ──────────────────────────────────────────── */
function getToken()    { return localStorage.getItem(TOKEN_KEY); }
function getUser()     { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; } }
function isLoggedIn()  { return !!getToken(); }

function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

/* ── Auth fetch helper ──────────────────────────────────────── */
async function authFetch(path, options = {}) {
  const token = getToken();
  if (token) {
    options.headers = options.headers || {};
    options.headers['Authorization'] = `Bearer ${token}`;
  }
  return fetch(path, options);
}

/* ── Logout ─────────────────────────────────────────────────── */
function logoutUser() {
  clearSession();
  window.location.href = '/login';
}

/* ── Show Alert ─────────────────────────────────────────────── */
function showAlert(el, msg, type = 'error') {
  if (!el) return;
  el.textContent = msg;
  el.className = `auth-alert ${type} visible`;
}

/* ── Password Strength ──────────────────────────────────────── */
function checkPasswordStrength(pw) {
  let score = 0;
  if (pw.length >= 8)  score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return 'weak';
  if (score <= 2) return 'medium';
  return 'strong';
}

/* ── REGISTER ─────────────────────────────────────────────────── */
const registerForm = document.getElementById('register-form');
if (registerForm) {
  const pwInput    = document.getElementById('reg-password');
  const pw2Input   = document.getElementById('reg-confirm');
  const fillBar    = document.getElementById('pw-strength-fill');
  const fillLabel  = document.getElementById('pw-strength-label');
  const submitBtn  = document.getElementById('reg-submit');
  const alertEl    = document.getElementById('reg-alert');

  pwInput && pwInput.addEventListener('input', () => {
    const strength = checkPasswordStrength(pwInput.value);
    if (fillBar)  { fillBar.className = `pw-strength-fill ${strength}`; }
    if (fillLabel){ fillLabel.textContent = strength.charAt(0).toUpperCase() + strength.slice(1); }
  });

  // Toggle password visibility
  document.querySelectorAll('.pw-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.target);
      if (!target) return;
      target.type = target.type === 'password' ? 'text' : 'password';
      btn.textContent = target.type === 'password' ? '👁' : '🙈';
    });
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('reg-username').value.trim();
    const email    = document.getElementById('reg-email').value.trim();
    const password = pwInput.value;
    const confirm  = pw2Input.value;

    if (!username || !email || !password) {
      return showAlert(alertEl, 'All fields are required.');
    }
    if (password.length < 6) {
      return showAlert(alertEl, 'Password must be at least 6 characters.');
    }
    if (password !== confirm) {
      return showAlert(alertEl, 'Passwords do not match.');
    }

    submitBtn.classList.add('loading');
    submitBtn.disabled = true;
    alertEl.className = 'auth-alert';

    try {
      const res = await fetch('/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password })
      });
      const data = await res.json();

      if (!res.ok) {
        showAlert(alertEl, data.detail || 'Registration failed.');
      } else {
        // Auto-login after registration
        const loginRes = await fetch('/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const loginData = await loginRes.json();
        if (loginRes.ok) {
          saveSession(loginData.access_token, loginData.user);
          showAlert(alertEl, 'Account created! Redirecting…', 'success');
          setTimeout(() => { window.location.href = '/'; }, 1000);
        } else {
          showAlert(alertEl, 'Registered! Please log in.', 'success');
          setTimeout(() => { window.location.href = '/login'; }, 1200);
        }
      }
    } catch (err) {
      showAlert(alertEl, 'Network error. Please try again.');
    } finally {
      submitBtn.classList.remove('loading');
      submitBtn.disabled = false;
    }
  });
}

/* ── LOGIN ─────────────────────────────────────────────────────── */
const loginForm = document.getElementById('login-form');
if (loginForm) {
  const submitBtn = document.getElementById('login-submit');
  const alertEl   = document.getElementById('login-alert');

  // Toggle password visibility
  document.querySelectorAll('.pw-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.target);
      if (!target) return;
      target.type = target.type === 'password' ? 'text' : 'password';
      btn.textContent = target.type === 'password' ? '👁' : '🙈';
    });
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email    = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;

    if (!email || !password) {
      return showAlert(alertEl, 'Email and password required.');
    }

    submitBtn.classList.add('loading');
    submitBtn.disabled = true;
    alertEl.className = 'auth-alert';

    try {
      const res = await fetch('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();

      if (!res.ok) {
        showAlert(alertEl, data.detail || 'Invalid credentials.');
      } else {
        saveSession(data.access_token, data.user);
        showAlert(alertEl, 'Login successful! Redirecting…', 'success');
        setTimeout(() => { window.location.href = '/'; }, 800);
      }
    } catch (err) {
      showAlert(alertEl, 'Network error. Please try again.');
    } finally {
      submitBtn.classList.remove('loading');
      submitBtn.disabled = false;
    }
  });
}

/* ── Navbar state update ────────────────────────────────────── */
function updateNavbar() {
  const user = getUser();
  const navGuest    = document.getElementById('nav-guest');
  const navLoggedIn = document.getElementById('nav-loggedin');
  const navUsername = document.getElementById('nav-username');

  if (user && isLoggedIn()) {
    if (navGuest)    navGuest.style.display    = 'none';
    if (navLoggedIn) navLoggedIn.style.display = 'flex';
    if (navUsername) navUsername.textContent   = user.username || user.email;
  } else {
    if (navGuest)    navGuest.style.display    = 'flex';
    if (navLoggedIn) navLoggedIn.style.display = 'none';
  }
}

/* Logout button */
const logoutBtn = document.getElementById('nav-logout');
if (logoutBtn) logoutBtn.addEventListener('click', logoutUser);

/* Run navbar update on every page */
updateNavbar();
