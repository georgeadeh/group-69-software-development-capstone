import * as api from '../api.js';
import { el, clear, formatMoney, formatDate, formatCountdown } from '../ui.js';
import { getUser, loginUrl, syncSession } from '../session.js';

const navEl = document.getElementById('nav');
const page = document.querySelector('#page');
const eventId = new URLSearchParams(location.search).get('id');
const HOLD_DURATION_MS = 15 * 60 * 1000;
let countdownTimer = null;

function showError(message) {
  clear(page);
  page.append(
    el('a', { href: '/index.html', class: 'breadcrumb', text: '← Back to all events' }),
    el('section', { class: 'card' }, [
      el('p', { role: 'alert', class: 'error', text: message }),
    ]),
  );
}

function showAuthPrompt(messageNode, text) {
  clear(messageNode);
  messageNode.className = 'error';
  messageNode.append(
    text,
    ' ',
    el('a', { href: loginUrl(), text: 'Log in or sign up' }),
  );
}

async function showEvent(notice) {
  clearInterval(countdownTimer);
  clear(page);
  page.append(el('p', { role: 'status', class: 'status', text: 'Loading…' }));
  let event;
  try {
    event = await api.getEvent(eventId);
  } catch (error) {
    showError(error.code === 'NOT_FOUND' ? 'We could not find that event.' : `Could not load the event: ${error.message}`);
    return;
  }
  document.title = `${event.title} · Event Ticketing`;
  clear(page);
  page.append(
    el('a', { href: '/index.html', class: 'breadcrumb', text: '← Back to all events' }),
    el('section', { class: 'card event-hero' }, [
      el('h1', { text: event.title }),
      el('div', { class: 'meta-row' }, [
        el('span', { text: `${event.city} · ${event.venue}` }),
        el('span', { text: formatDate(event.startsAt) }),
      ]),
    ]),
    notice ? el('p', { role: 'alert', class: 'error', id: 'notice', text: notice }) : null,
    el('section', {}, [
      el('h2', { text: 'Select tickets' }),
      el('ul', { class: 'tier-list' }, event.tiers.map((tier) => tierRow(event, tier))),
    ]),
    el('section', { id: 'checkout' }),
  );
}

function tierRow(event, tier) {
  const soldOut = tier.seatsLeft === 0;
  const max = soldOut ? 10 : Math.min(10, tier.seatsLeft);
  const inputId = `qty-${tier.id}`;
  const message = el('p', { role: 'alert', class: 'error', text: '' });

  const input = el('input', {
    id: inputId,
    class: 'qty-input',
    name: 'quantity',
    type: 'number',
    min: 1,
    max,
    value: 1,
  });

  const button = el('button', {
    type: 'submit',
    class: soldOut ? 'secondary' : 'primary',
    text: soldOut ? 'Join waitlist' : 'Book tickets',
  });

  const form = el('form', { class: 'tier-form' }, [
    el('div', { class: 'field' }, [
      el('label', { for: inputId, text: 'Quantity' }),
      input,
    ]),
    button,
  ]);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    const user = getUser();
    if (!user) {
      showAuthPrompt(message, `Please log in as an attendee to ${soldOut ? 'join the waitlist' : 'book tickets'}.`);
      return;
    }
    if (user.role !== 'attendee') {
      clear(message);
      message.className = 'error';
      message.textContent = `Signed in as ${user.role}. Only attendee accounts can ${soldOut ? 'join waitlists' : 'book tickets'}.`;
      return;
    }

    const quantity = Number(input.value);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > max) {
      message.className = 'error';
      message.textContent = `Choose between 1 and ${max} tickets.`;
      return;
    }

    clear(message);
    button.disabled = true;

    if (soldOut) {
      try {
        await api.joinWaitlist({ tierId: tier.id, quantity });
        message.className = 'success';
        message.append(
          `Joined waitlist for ${quantity} ticket(s). `,
          el('a', { href: '/tickets.html', text: 'View my waitlist' }),
        );
      } catch (error) {
        if (error.status === 401) {
          showAuthPrompt(message, 'Your session ended.');
        } else {
          message.className = 'error';
          message.textContent = error.message;
        }
        button.disabled = false;
      }
      return;
    }

    try {
      const booking = await api.createBooking({ tierId: tier.id, quantity });
      button.disabled = false;
      showCheckout(event, tier, booking);
    } catch (error) {
      if (error.code === 'SOLD_OUT') {
        showEvent(`${error.message}. The page has been refreshed.`);
      } else if (error.status === 401) {
        showAuthPrompt(message, 'Your session ended.');
        button.disabled = false;
      } else {
        message.className = 'error';
        message.textContent = error.message;
        button.disabled = false;
      }
    }
  });

  return el('li', { class: 'tier' }, [
    el('div', { class: 'tier-top' }, [
      el('div', {}, [
        el('h3', { text: tier.name }),
        el('p', { class: 'price', text: formatMoney(tier.priceCents) }),
      ]),
      soldOut
        ? el('span', { class: 'badge badge-soldout', text: 'Sold out' })
        : el('span', { class: 'badge badge-seats', text: `${tier.seatsLeft} seats left` }),
    ]),
    form,
    message,
  ]);
}

function showCheckout(event, tier, booking) {
  clearInterval(countdownTimer);
  const checkout = document.querySelector('#checkout');
  clear(checkout);

  const timer = el('p', { class: 'countdown', role: 'timer', text: '' });
  const errorBox = el('p', { role: 'alert', class: 'error', text: '' });
  const select = el('select', { id: 'card', name: 'card' }, [
    el('option', { value: 'tok_success', text: 'Test card that works' }),
    el('option', { value: 'tok_declined', text: 'Test card that is declined' }),
  ]);
  const payButton = el('button', { type: 'submit', class: 'primary', text: `Pay ${formatMoney(booking.amountCents)}` });

  const form = el('form', { class: 'pay-form' }, [
    el('div', { class: 'field' }, [
      el('label', { for: 'card', text: 'Payment method (test only, no real cards)' }),
      select,
    ]),
    payButton,
  ]);

  const parsedHold = booking.holdUntil
    ? new Date(booking.holdUntil).getTime()
    : new Date(booking.createdAt).getTime() + HOLD_DURATION_MS;
  const holdUntil = Number.isFinite(parsedHold) ? parsedHold : Date.now() + HOLD_DURATION_MS;
  let expired = false;

  function tick() {
    const seconds = Math.ceil((holdUntil - Date.now()) / 1000);
    if (seconds <= 0) {
      expired = true;
      clearInterval(countdownTimer);
      timer.textContent = 'Your hold has ended.';
      payButton.disabled = true;
      errorBox.textContent = 'The seats are no longer held. Please start again.';
      checkout.append(el('p', {}, [el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, text: 'Start again' })]));
      return;
    }
    timer.textContent = `Seats held for ${formatCountdown(seconds)}`;
  }
  tick();
  countdownTimer = setInterval(tick, 1000);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    if (expired) return;
    errorBox.textContent = '';
    payButton.disabled = true;
    try {
      const paid = await api.pay(booking.reference, select.value);
      clearInterval(countdownTimer);
      showConfirmation(event, tier, paid);
    } catch (error) {
      if (error.status === 401) {
        clearInterval(countdownTimer);
        showAuthPrompt(errorBox, 'Your session ended.');
      } else {
        errorBox.textContent =
          error.code === 'PAYMENT_DECLINED' ? 'Your card was declined. You can try again.' : `Payment failed: ${error.message}`;
      }
      payButton.disabled = false;
    }
  });

  checkout.append(
    el('h2', { text: 'Checkout' }),
    el('p', { text: `${booking.quantity} × ${tier.name} for ${event.title}` }),
    el('p', { class: 'price', text: `Total ${formatMoney(booking.amountCents)}` }),
    el('p', { class: 'meta', text: `Booking reference: ${booking.reference}` }),
    timer,
    form,
    errorBox,
  );
  checkout.scrollIntoView({ behavior: 'smooth' });
}

function showConfirmation(event, tier, booking) {
  clear(page);
  page.append(
    el('a', { href: '/index.html', class: 'breadcrumb', text: '← Back to all events' }),
    el('section', { class: 'card event-hero' }, [
      el('span', { class: 'badge badge-paid', text: 'Confirmed' }),
      el('h1', { text: 'You are booked!' }),
      el('p', { text: `${booking.quantity} × ${tier.name} for ${event.title}` }),
      el('p', { class: 'price', text: `Paid ${formatMoney(booking.amountCents)}` }),
      el('p', { class: 'meta', text: `Reference: ${booking.reference}` }),
      el('div', { class: 'btn-row' }, [
        el('a', { href: '/tickets.html', text: 'View my QR tickets' }),
        el('a', { href: '/index.html', text: 'Browse more events' }),
      ]),
    ]),
  );
}

await syncSession(navEl);
if (!eventId) {
  showError('No event was chosen.');
} else {
  showEvent();
}
