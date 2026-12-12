import {
  addTier,
  createEvent,
  listMyEvents,
  publishEvent,
  unpublishEvent,
} from '../api.js';
import { loginUrl, syncSession } from '../session.js';
import { clear, el, formatDate, formatMoney } from '../ui.js';

const navEl = document.getElementById('nav');
const statusEl = document.getElementById('status');
const createSection = document.getElementById('create-event-section');
const myEventsSection = document.getElementById('my-events-section');
const eventsEl = document.getElementById('events-list');
const createForm = document.getElementById('create-event-form');
const createBtn = document.getElementById('create-event-btn');

function showStatus(message, tone = 'muted') {
  statusEl.textContent = message;
  statusEl.className = tone;
}

function buildTierForm(eventId) {
  const nameId = `tier-name-${eventId}`;
  const priceId = `tier-price-${eventId}`;
  const capId = `tier-cap-${eventId}`;

  const nameInput = el('input', { id: nameId, name: 'name', type: 'text', required: true });
  const priceInput = el('input', {
    id: priceId,
    name: 'priceNaira',
    type: 'number',
    min: '0',
    step: '0.01',
    required: true,
  });
  const capInput = el('input', {
    id: capId,
    name: 'capacity',
    type: 'number',
    min: '1',
    step: '1',
    required: true,
  });
  const submitBtn = el('button', { type: 'submit', class: 'secondary', text: 'Add tier' });

  const form = el('form', {
    class: 'tier-form',
    onsubmit: async (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      const priceCents = Math.round(Number(priceInput.value) * 100);
      const capacity = Number.parseInt(capInput.value, 10);

      if (!name) {
        showStatus('Tier name is required.', 'error');
        return;
      }
      if (!Number.isInteger(priceCents) || priceCents < 0) {
        showStatus('Price must be 0 or greater.', 'error');
        return;
      }
      if (!Number.isInteger(capacity) || capacity < 1) {
        showStatus('Capacity must be at least 1.', 'error');
        return;
      }

      submitBtn.disabled = true;
      showStatus('Adding ticket tier...');
      try {
        await addTier(eventId, { name, priceCents, capacity });
        await loadEvents('Ticket tier added.');
      } catch (err) {
        showStatus(err.message || 'Could not add tier', 'error');
      } finally {
        submitBtn.disabled = false;
      }
    },
  }, [
    el('div', { class: 'field' }, [el('label', { for: nameId, text: 'Tier name' }), nameInput]),
    el('div', { class: 'field' }, [el('label', { for: priceId, text: 'Price (₦)' }), priceInput]),
    el('div', { class: 'field' }, [el('label', { for: capId, text: 'Capacity' }), capInput]),
    submitBtn,
  ]);

  return el('div', {}, [
    el('h4', { class: 'tier-section-heading', text: 'Add ticket tier' }),
    form,
  ]);
}

function buildEventCard(event) {
  const isPublished = event.status === 'published';
  const tiers = event.tiers || [];

  const tierList = tiers.length
    ? el('ul', {}, tiers.map((t) =>
        el('li', {
          text: `${t.name} — ${formatMoney(t.priceCents)} (${t.seatsLeft ?? (t.capacity - (t.sold || 0))} / ${t.capacity} left)`,
        })
      ))
    : el('p', { class: 'muted', text: 'No ticket tiers yet. Add at least one tier before publishing.' });

  const toggleBtn = el('button', {
    type: 'button',
    class: isPublished ? 'secondary' : 'primary',
    text: isPublished ? 'Unpublish' : 'Publish',
    onclick: async () => {
      toggleBtn.disabled = true;
      showStatus(isPublished ? 'Unpublishing event...' : 'Publishing event...');
      try {
        if (isPublished) {
          await unpublishEvent(event.id);
          await loadEvents('Event unpublished.');
        } else {
          await publishEvent(event.id);
          await loadEvents('Event published.');
        }
      } catch (err) {
        showStatus(err.message || 'Action failed', 'error');
        toggleBtn.disabled = false;
      }
    },
  });

  return el('article', { class: 'card' }, [
    el('h3', { text: `${event.title} (${event.status})` }),
    el('p', { class: 'muted', text: `${event.city} · ${event.venue} · ${formatDate(event.startsAt)}` }),
    isPublished && el('p', {}, [
      el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, text: 'View public event page' }),
    ]),
    el('div', { class: 'btn-row' }, [toggleBtn]),
    el('h4', { text: 'Ticket tiers' }),
    tierList,
    buildTierForm(event.id),
  ]);
}

async function loadEvents(banner) {
  const user = await syncSession(navEl);

  if (!user) {
    clear(eventsEl);
    createSection.hidden = true;
    myEventsSection.hidden = true;
    showStatus('Please log in as an organizer to manage events.');
    statusEl.append(' ', el('a', { href: loginUrl(), text: 'Go to Log in' }));
    return;
  }

  if (user.role !== 'organizer') {
    clear(eventsEl);
    createSection.hidden = true;
    myEventsSection.hidden = true;
    showStatus(`Signed in as ${user.role}. Organizer access is required to manage events.`, 'error');
    return;
  }

  createSection.hidden = false;
  myEventsSection.hidden = false;
  showStatus(banner || 'Loading your events...');

  try {
    const data = await listMyEvents();
    const events = Array.isArray(data) ? data : (data.events || []);

    clear(eventsEl);
    if (events.length === 0) {
      showStatus(banner || 'You have not created any events yet.', banner ? 'success' : 'muted');
      return;
    }

    if (banner) {
      showStatus(banner, 'success');
    } else {
      showStatus(`${events.length} event(s) loaded.`);
    }
    for (const event of events) {
      eventsEl.append(buildEventCard(event));
    }
  } catch (err) {
    showStatus(err.message || 'Failed to load events', 'error');
  }
}

createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = new FormData(createForm);
  const title = String(data.get('title') || '').trim();
  const city = String(data.get('city') || '').trim();
  const venue = String(data.get('venue') || '').trim();
  const rawDate = String(data.get('startsAt') || '');
  const parsedDate = new Date(rawDate);

  if (!title || !city || !venue) {
    showStatus('Title, city, and venue are required.', 'error');
    return;
  }
  if (!rawDate || Number.isNaN(parsedDate.getTime())) {
    showStatus('Please choose a valid date and time.', 'error');
    return;
  }

  createBtn.disabled = true;
  showStatus('Creating event...');

  try {
    await createEvent({
      title,
      city,
      venue,
      startsAt: parsedDate.toISOString(),
    });
    createForm.reset();
    await loadEvents('Event created. Add a ticket tier and publish it when ready.');
  } catch (err) {
    showStatus(err.message || 'Could not create event', 'error');
  } finally {
    createBtn.disabled = false;
  }
});

loadEvents();
