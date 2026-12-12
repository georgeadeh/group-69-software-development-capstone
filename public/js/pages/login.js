import { login, signup } from '../api.js';
import { homeForRole, saveSession, syncSession } from '../session.js';

const navEl = document.getElementById('nav');
const headingEl = document.getElementById('auth-heading');
const statusEl = document.getElementById('status');
const tabLogin = document.getElementById('tab-login');
const tabSignup = document.getElementById('tab-signup');
const loginForm = document.getElementById('login-form');
const loginBtn = document.getElementById('login-btn');
const signupForm = document.getElementById('signup-form');
const signupBtn = document.getElementById('signup-btn');

const params = new URLSearchParams(window.location.search);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function safeNextUrl() {
  const next = params.get('next');
  if (!next || next.includes('\\')) return null;
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    if (url.pathname === '/login.html' || url.pathname === '/login') return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

function showStatus(message, tone = 'muted') {
  statusEl.textContent = message;
  statusEl.className = tone;
}

function setMode(mode) {
  const isSignup = mode === 'signup';
  headingEl.textContent = isSignup ? 'Create an account' : 'Log in';
  document.title = `${isSignup ? 'Sign up' : 'Log in'} · Event Ticketing`;

  tabLogin.classList.toggle('active', !isSignup);
  tabLogin.setAttribute('aria-selected', String(!isSignup));
  tabLogin.tabIndex = isSignup ? -1 : 0;

  tabSignup.classList.toggle('active', isSignup);
  tabSignup.setAttribute('aria-selected', String(isSignup));
  tabSignup.tabIndex = isSignup ? 0 : -1;

  loginForm.hidden = isSignup;
  signupForm.hidden = !isSignup;
  showStatus('');
}

function redirectAfterAuth(user) {
  const next = safeNextUrl();
  if (user?.role === 'attendee' && next) {
    window.location.href = next;
    return;
  }
  window.location.href = homeForRole(user?.role);
}

tabLogin.addEventListener('click', () => setMode('login'));
tabSignup.addEventListener('click', () => setMode('signup'));

for (const tab of [tabLogin, tabSignup]) {
  tab.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const nextTab = tab === tabLogin ? tabSignup : tabLogin;
    setMode(nextTab === tabSignup ? 'signup' : 'login');
    nextTab.focus();
  });
}

setMode(params.get('mode') === 'signup' ? 'signup' : 'login');

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(loginForm);
  const email = String(data.get('email') || '').trim();
  const password = String(data.get('password') || '');

  if (!EMAIL_RE.test(email)) {
    showStatus('Please enter a valid email address.', 'error');
    return;
  }
  if (!password) {
    showStatus('Please enter your password.', 'error');
    return;
  }

  loginBtn.disabled = true;
  showStatus('Logging in...');

  try {
    const result = await login({ email, password });
    saveSession(result);
    redirectAfterAuth(result.user);
  } catch (err) {
    showStatus(err.message || 'Login failed', 'error');
    loginBtn.disabled = false;
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(signupForm);
  const name = String(data.get('name') || '').trim();
  const email = String(data.get('email') || '').trim();
  const password = String(data.get('password') || '');
  const role = String(data.get('role') || 'attendee');

  if (!name) {
    showStatus('Please enter your full name.', 'error');
    return;
  }
  if (!EMAIL_RE.test(email)) {
    showStatus('Please enter a valid email address.', 'error');
    return;
  }
  if (password.length < 8) {
    showStatus('Password must be at least 8 characters.', 'error');
    return;
  }

  signupBtn.disabled = true;
  showStatus('Creating account...');

  try {
    const result = await signup({ name, email, password, role });
    saveSession(result);
    redirectAfterAuth(result.user);
  } catch (err) {
    showStatus(err.message || 'Sign up failed', 'error');
    signupBtn.disabled = false;
  }
});

// If already signed in with a valid token, skip login and route to role home.
const existingUser = await syncSession(navEl);
if (existingUser) {
  redirectAfterAuth(existingUser);
}
