import * as api from '../api.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';
import { syncSession } from '../session.js';

syncSession(document.getElementById('nav'));

const form = document.querySelector('#filters');
const list = document.querySelector('#events');
const status = document.querySelector('#status');
const citySelect = document.querySelector('#city');
let latestRequest = 0;

function readFilters() {
  const data = new FormData(form);
  const rawMax = String(data.get('maxPrice') ?? '').trim();
  const parsedMax = rawMax === '' ? undefined : Number(rawMax);
  const maxPriceCents =
    parsedMax !== undefined && Number.isFinite(parsedMax) && parsedMax >= 0
      ? Math.round(parsedMax * 100)
      : undefined;

  return {
    q: String(data.get('q') ?? ''),
    city: String(data.get('city') ?? ''),
    sort: String(data.get('sort') ?? 'date'),
    maxPriceCents,
  };
}

function card(event) {
  const minPrice =
    event.minPriceCents ??
    (event.tiers?.length ? Math.min(...event.tiers.map((t) => t.priceCents)) : null);
  const left = event.seatsLeft ?? (event.tiers ? event.tiers.reduce((sum, t) => sum + t.seatsLeft, 0) : 0);

  return el('li', { class: 'card event-card' }, [
    el('div', {}, [
      el('h2', {}, [el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, text: event.title })]),
      el('p', { class: 'meta', text: `${event.city} · ${event.venue}` }),
      el('p', { class: 'meta', text: formatDate(event.startsAt) }),
    ]),
    el('div', { class: 'event-card-footer' }, [
      minPrice !== null
        ? el('p', { class: 'price', text: `From ${formatMoney(minPrice)}` })
        : el('p', { class: 'meta', text: 'Pricing TBA' }),
      left === 0
        ? el('span', { class: 'badge badge-soldout', text: 'Sold out' })
        : el('span', { class: 'badge badge-seats', text: `${left} left` }),
    ]),
  ]);
}

async function load() {
  const seq = ++latestRequest;
  status.textContent = 'Loading events…';
  try {
    const { events } = await api.listEvents(readFilters());
    if (seq !== latestRequest) return;
    clear(list);
    if (events.length === 0) {
      status.textContent = 'No events match. Try changing the filters.';
      return;
    }
    status.textContent = `${events.length} event(s) found`;
    list.append(...events.map(card));
  } catch (error) {
    if (seq !== latestRequest) return;
    clear(list);
    status.textContent = `Could not load events: ${error.message}`;
  }
}

async function fillCities() {
  try {
    const { events } = await api.listEvents({ limit: 100 });
    const cities = [...new Set(events.map((e) => e.city).filter(Boolean))].sort();
    citySelect.append(...cities.map((city) => el('option', { value: city, text: city })));
  } catch {
    // Keep the default "All cities" option if city list fails to preload.
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  load();
});
for (const id of ['city', 'sort']) {
  document.querySelector(`#${id}`).addEventListener('change', load);
}

fillCities();
load();
