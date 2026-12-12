import { listEvents, checkIn } from '../api.js';
import { loginUrl, syncSession } from '../session.js';
import { el, clear, formatDate } from '../ui.js';

const navEl = document.getElementById('nav');
const statusEl = document.getElementById('status');
const formEl = document.getElementById('checkin-form');
const submitBtn = formEl.querySelector('button[type="submit"]');
const eventSelect = document.getElementById('event-select');
const tokenInput = document.getElementById('ticket-token');
const resultEl = document.getElementById('result');

function showStatus(message, tone = 'muted') {
  statusEl.textContent = message;
  statusEl.className = tone;
}

async function init() {
  const user = await syncSession(navEl);
  if (!user) {
    showStatus('Staff login required to scan tickets.', 'error');
    formEl.hidden = true;
    resultEl.append(el('a', { href: loginUrl(), text: 'Go to Log in' }));
    return;
  }

  if (user.role !== 'staff') {
    showStatus(`Signed in as ${user.role}. Please log out and sign in with a staff account to scan tickets.`, 'error');
    formEl.hidden = true;
    return;
  }

  try {
    const data = await listEvents({ limit: 100 });
    const events = Array.isArray(data) ? data : (data.events || data.items || []);
    clear(eventSelect);
    if (events.length === 0) {
      formEl.hidden = true;
      showStatus('No published events available for check-in.', 'muted');
      return;
    }
    for (const ev of events) {
      eventSelect.append(el('option', { value: ev.id, text: `${ev.title} (${ev.city})` }));
    }
    formEl.hidden = false;
    showStatus('Ready to scan.');
    tokenInput.focus();
  } catch (err) {
    formEl.hidden = true;
    showStatus(err.message || 'Could not load events', 'error');
  }
}

formEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  clear(resultEl);

  const eventId = eventSelect.value;
  const token = tokenInput.value.trim();
  if (!eventId || !token) return;

  submitBtn.disabled = true;
  showStatus('Checking ticket...');
  try {
    const res = await checkIn({ eventId, token });
    const booking = res.booking || res;
    showStatus('Admitted!', 'success');
    resultEl.append(
      el('article', { class: 'card' }, [
        el('h2', { text: `Checked in: ${booking.reference}` }),
        el('p', { text: `Quantity: ${booking.quantity}` }),
        booking.checkedInAt && el('p', { text: `Time: ${formatDate(booking.checkedInAt)}` }),
      ])
    );
    tokenInput.value = '';
  } catch (err) {
    showStatus(`${err.code || 'REJECTED'}: ${err.message}`, 'error');
  } finally {
    submitBtn.disabled = false;
    tokenInput.focus();
  }
});

init();
