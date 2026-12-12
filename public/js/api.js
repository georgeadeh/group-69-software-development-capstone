import { getToken, clearSession } from './session.js';

function apiError(status, code, message) {
  return Object.assign(new Error(message || 'Request failed'), { status, code });
}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const err = data?.error || data;
    if (response.status === 401 && auth && getToken()) {
      clearSession();
      window.dispatchEvent(new CustomEvent('session:expired'));
    }
    throw apiError(
      response.status,
      err?.code || 'REQUEST_FAILED',
      err?.message || `Request failed (${response.status})`
    );
  }

  return data;
}

// --- Auth ---
export function signup({ name, email, password, role = 'attendee' }) {
  return request('/api/auth/signup', {
    method: 'POST',
    body: { name, email, password, role },
    auth: false,
  });
}

export function login({ email, password }) {
  return request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
    auth: false,
  });
}

export function getMe() {
  return request('/api/auth/me');
}

// --- Events (Public & Organizer) ---
export function listEvents({ q = '', city = '', maxPriceCents, onlyAvailable = false, sort = 'date', limit, offset } = {}) {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (city) params.set('city', city);
  if (Number.isFinite(maxPriceCents)) params.set('maxPriceCents', String(maxPriceCents));
  if (onlyAvailable) params.set('onlyAvailable', 'true');
  if (sort) params.set('sort', sort);
  if (Number.isInteger(limit) && limit > 0) params.set('limit', String(limit));
  if (Number.isInteger(offset) && offset >= 0) params.set('offset', String(offset));

  const query = params.toString();
  return request(`/api/events${query ? `?${query}` : ''}`);
}

export function getEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}`);
}

export function listMyEvents() {
  return request('/api/my/events');
}

export function createEvent({ title, city, venue, startsAt }) {
  return request('/api/events', {
    method: 'POST',
    body: { title, city, venue, startsAt },
  });
}

export function addTier(eventId, { name, priceCents, capacity }) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: { name, priceCents, capacity },
  });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST',
  });
}

export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: 'POST',
  });
}

// --- Bookings & Payments ---
export function createBooking({ tierId, quantity }) {
  return request('/api/bookings', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

export function listMyBookings() {
  return request('/api/bookings');
}

export function getBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}`);
}

export function pay(reference, paymentToken) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { paymentToken },
  });
}

export function previewRefund(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund-preview`);
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
  });
}

// --- Waitlist ---
export function joinWaitlist({ tierId, quantity = 1 }) {
  return request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

export function listMyWaitlist() {
  return request('/api/waitlist');
}

export function acceptWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/accept`, {
    method: 'POST',
  });
}

// --- Staff Check-In ---
export function checkIn({ eventId, token }) {
  return request('/api/checkin', {
    method: 'POST',
    body: { eventId, token },
  });
}
