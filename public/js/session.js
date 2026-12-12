import { getMe } from './api.js';
import { el, clear } from './ui.js';

const TOKEN_KEY = 'ticketing_token';
const USER_KEY = 'ticketing_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser() {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveSession({ token, user }) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function homeForRole(role) {
  if (role === 'organizer') return '/organizer.html';
  if (role === 'staff') return '/checkin.html';
  return '/index.html';
}

export function loginUrl(nextPath = `${window.location.pathname}${window.location.search}`) {
  if (!nextPath || nextPath === '/login.html' || nextPath === '/login') {
    return '/login.html';
  }
  return `/login.html?next=${encodeURIComponent(nextPath)}`;
}

function isCurrentPage(href) {
  const path = window.location.pathname;
  if (href === '/index.html') return path === '/' || path === '/index.html';
  return path === href || path === href.replace(/\.html$/, '');
}

function navLink(href, text) {
  const props = { href, text };
  if (isCurrentPage(href)) props['aria-current'] = 'page';
  return el('a', props);
}

let activeNavContainer = null;
let expiryListenerAttached = false;

// Renders a clean, role-appropriate top navigation bar (no developer clutter).
export function renderNav(container) {
  if (!container) return;
  activeNavContainer = container;
  if (!expiryListenerAttached) {
    expiryListenerAttached = true;
    window.addEventListener('session:expired', () => {
      if (activeNavContainer) renderNav(activeNavContainer);
    });
  }
  clear(container);

  const user = getUser();
  const navLinks = [navLink('/index.html', 'Events')];

  if (user) {
    if (user.role === 'attendee') {
      navLinks.push(navLink('/tickets.html', 'My tickets'));
    } else if (user.role === 'organizer') {
      navLinks.push(navLink('/organizer.html', 'My events'));
    } else if (user.role === 'staff') {
      navLinks.push(navLink('/checkin.html', 'Check-In'));
    }

    navLinks.push(el('span', { class: 'user-pill', text: `${user.name || user.email} · ${user.role}` }));
    navLinks.push(
      el('button', {
        type: 'button',
        class: 'secondary',
        text: 'Log out',
        onclick: () => {
          clearSession();
          window.location.href = '/index.html';
        },
      })
    );
  } else {
    navLinks.push(navLink(loginUrl(), 'Log in / Sign up'));
  }

  container.append(
    el('nav', { class: 'nav-bar', 'aria-label': 'Main navigation' }, navLinks)
  );
  ensureFooter();
}

function ensureFooter() {
  if (document.querySelector('.site-footer')) return;
  document.body.append(
    el('footer', { class: 'site-footer' }, [
      el('div', { class: 'site-footer-inner' }, [
        el('span', { text: 'Event Ticketing · Group 69 Capstone' }),
        el('a', { href: '/docs', text: 'Developer API Docs' }),
      ]),
    ])
  );
}

// Verifies any stored token with /api/auth/me so stale sessions after server restart are cleared.
// On transient network/5xx failures, keeps the cached user instead of falsely logging out.
export async function syncSession(navContainer) {
  renderNav(navContainer);
  if (!getToken()) return null;

  try {
    const freshUser = await getMe();
    const user = freshUser?.user ?? freshUser;
    if (user) {
      saveSession({ user });
      renderNav(navContainer);
    }
    return user;
  } catch (err) {
    if (err.status === 401) {
      clearSession();
      renderNav(navContainer);
      return null;
    }
    return getUser();
  }
}
