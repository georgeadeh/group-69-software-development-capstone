import {
  acceptWaitlistOffer,
  cancelBooking,
  listMyBookings,
  listMyWaitlist,
  pay,
  previewRefund,
} from '../api.js';
import { loginUrl, syncSession } from '../session.js';
import { clear, el, formatCountdown, formatDate, formatMoney } from '../ui.js';
import { qrToDataUrl } from '../qr.js';

const navEl = document.getElementById('nav');
const statusEl = document.getElementById('status');
const bookingsEl = document.getElementById('bookings-list');
const waitlistEl = document.getElementById('waitlist-list');
const HOLD_DURATION_MS = 15 * 60 * 1000;
let activeTimer = null;

function showStatus(message, tone = 'muted') {
  statusEl.textContent = message;
  statusEl.className = tone;
}

function statusBadge(status) {
  const map = {
    paid: 'badge-paid',
    checked_in: 'badge-paid',
    pending: 'badge-pending',
    offered: 'badge-paid',
    waiting: 'badge-pending',
    cancelled: 'badge-cancelled',
    refunded: 'badge-cancelled',
    expired: 'badge-cancelled',
  };
  const label = String(status || '').replace(/_/g, ' ');
  return el('span', { class: `badge ${map[status] || 'badge-cancelled'}`, text: label });
}

function renderPendingPayment(booking, countdownTargets) {
  const selectId = `card-${booking.reference}`;
  const select = el('select', { id: selectId, name: 'card' }, [
    el('option', { value: 'tok_success', text: 'Test card that works' }),
    el('option', { value: 'tok_declined', text: 'Test card that is declined' }),
  ]);
  const payBtn = el('button', { type: 'submit', class: 'primary', text: `Pay ${formatMoney(booking.amountCents)}` });
  const msgEl = el('p', { role: 'alert', class: 'error', text: '' });

  const holdExpiry = booking.holdUntil
    ? new Date(booking.holdUntil).getTime()
    : new Date(booking.createdAt).getTime() + HOLD_DURATION_MS;
  const holdNode = Number.isFinite(holdExpiry)
    ? el('p', { class: 'countdown', role: 'timer', text: '' })
    : null;

  if (holdNode) {
    countdownTargets.push({
      node: holdNode,
      btn: payBtn,
      expiresAt: holdExpiry,
      prefix: 'Hold expires in ',
      expiredText: 'Seat hold expired.',
    });
  }

  const form = el('form', {
    class: 'pay-form',
    onsubmit: async (e) => {
      e.preventDefault();
      msgEl.textContent = '';
      payBtn.disabled = true;
      try {
        await pay(booking.reference, select.value);
        await loadAll(`Booking ${booking.reference} paid!`);
      } catch (err) {
        msgEl.textContent =
          err.code === 'PAYMENT_DECLINED' ? 'Your card was declined. Try again.' : (err.message || 'Payment failed');
        if (err.code !== 'BOOKING_EXPIRED') {
          payBtn.disabled = false;
        }
      }
    },
  }, [
    el('div', { class: 'field' }, [
      el('label', { for: selectId, text: 'Complete payment' }),
      select,
    ]),
    payBtn,
  ]);

  return el('div', {}, [holdNode, form, msgEl]);
}

function renderCancelSection(booking) {
  const wrapper = el('div', { class: 'tier-form' });
  const cancelBtn = el('button', {
    type: 'button',
    class: 'secondary',
    text: 'Cancel booking',
    onclick: async () => {
      cancelBtn.disabled = true;
      clear(wrapper);
      try {
        const preview = await previewRefund(booking.reference);
        let promptText;
        if (booking.status === 'pending') {
          promptText = 'This booking is unpaid. Cancel and release seats?';
        } else if (booking.amountCents === 0) {
          promptText = 'This is a free booking. Cancel and release seats?';
        } else if (preview.refundCents > 0) {
          promptText = `Cancelling now gives a ${preview.percent}% refund (${formatMoney(preview.refundCents)}).`;
        } else {
          promptText = 'Event is less than 2 days away: 0% refund applies, but seats will be released.';
        }

        const confirmBtn = el('button', {
          type: 'button',
          class: 'primary',
          text: 'Confirm cancel',
          onclick: async () => {
            confirmBtn.disabled = true;
            try {
              await cancelBooking(booking.reference);
              await loadAll(`Booking ${booking.reference} cancelled.`);
            } catch (err) {
              showStatus(err.message || 'Could not cancel booking', 'error');
              confirmBtn.disabled = false;
            }
          },
        });

        const keepBtn = el('button', {
          type: 'button',
          class: 'secondary',
          text: 'Keep booking',
          onclick: () => {
            clear(wrapper);
            cancelBtn.disabled = false;
            wrapper.append(cancelBtn);
          },
        });

        wrapper.append(el('p', { class: 'meta form-feedback-full', text: promptText }), confirmBtn, keepBtn);
      } catch (err) {
        showStatus(err.message || 'Could not check refund policy', 'error');
        cancelBtn.disabled = false;
        wrapper.append(cancelBtn);
      }
    },
  });

  wrapper.append(cancelBtn);
  return wrapper;
}

function renderBookings(bookings, countdownTargets) {
  clear(bookingsEl);
  if (bookings.length === 0) {
    bookingsEl.append(
      el('p', { class: 'muted', text: 'You have no bookings yet. ' }),
      el('a', { href: '/index.html', text: 'Browse events' }),
    );
    return;
  }

  for (const booking of bookings) {
    const canCancel = booking.status === 'pending' || booking.status === 'paid';
    const isActiveTicket = booking.status === 'paid' || booking.status === 'checked_in';
    const copyMsg = el('span', { class: 'muted', text: '' });

    const qrBlock = isActiveTicket && booking.ticketToken
      ? el('div', { class: 'qr-block' }, [
          el('img', {
            src: qrToDataUrl(booking.ticketToken),
            alt: `QR code for booking ${booking.reference}`,
            width: 180,
            height: 180,
          }),
          el('p', { class: 'muted', text: booking.ticketToken }),
          el('div', { class: 'btn-row' }, [
            el('button', {
              type: 'button',
              class: 'secondary',
              text: 'Copy ticket code',
              onclick: async () => {
                try {
                  await navigator.clipboard.writeText(booking.ticketToken);
                  copyMsg.textContent = 'Copied!';
                } catch {
                  copyMsg.textContent = 'Copy manually from the token text above.';
                }
              },
            }),
            copyMsg,
          ]),
        ])
      : null;

    const card = el('article', { class: 'card' }, [
      el('h3', { text: `${booking.event?.title || 'Event'} · ${booking.reference}` }),
      booking.event && el('p', { class: 'meta', text: `${booking.event.city} · ${formatDate(booking.event.startsAt)}` }),
      el('p', { class: 'meta', text: `${booking.tierName || 'Ticket'} × ${booking.quantity} · ${formatMoney(booking.amountCents)}` }),
      el('p', {}, [statusBadge(booking.status)]),
      booking.status === 'refunded' && booking.refundCents > 0
        && el('p', { class: 'success', text: `Refunded: ${formatMoney(booking.refundCents)}` }),
      qrBlock,
      booking.status === 'pending' && renderPendingPayment(booking, countdownTargets),
      canCancel && renderCancelSection(booking),
    ]);

    bookingsEl.append(card);
  }
}

function renderWaitlist(entries, countdownTargets) {
  clear(waitlistEl);

  if (entries.length === 0) {
    waitlistEl.append(el('p', { class: 'muted', text: 'You are not on any waitlists.' }));
    return;
  }

  for (const entry of entries) {
    const isOffered = entry.status === 'offered';
    const expiresAt = entry.offerExpiresAt ? new Date(entry.offerExpiresAt).getTime() : NaN;
    const countdownEl = isOffered && Number.isFinite(expiresAt)
      ? el('p', { class: 'countdown', role: 'timer', text: '' })
      : null;

    const acceptBtn = isOffered
      ? el('button', {
          type: 'button',
          class: 'primary',
          text: 'Accept offer & book',
          onclick: async () => {
            acceptBtn.disabled = true;
            try {
              const booking = await acceptWaitlistOffer(entry.id);
              await loadAll(`Offer accepted! Complete payment for ${booking.reference} below.`);
            } catch (err) {
              showStatus(err.message || 'Could not accept offer', 'error');
              acceptBtn.disabled = false;
            }
          },
        })
      : null;

    if (countdownEl) {
      countdownTargets.push({
        node: countdownEl,
        btn: acceptBtn,
        expiresAt,
        prefix: 'Offer expires in ',
        expiredText: 'Offer expired.',
      });
    }

    waitlistEl.append(
      el('article', { class: 'card' }, [
        el('h3', { text: `${entry.event?.title || 'Event'} — ${entry.tierName || 'Tier'}` }),
        entry.event && el('p', { class: 'meta', text: `${entry.event.city} · ${formatDate(entry.event.startsAt)}` }),
        el('p', { class: 'meta', text: `Quantity: ${entry.quantity}` }),
        el('p', {}, [statusBadge(entry.status)]),
        countdownEl,
        acceptBtn && el('div', { class: 'btn-row' }, [acceptBtn]),
      ])
    );
  }
}

function startCountdownLoop(targets) {
  clearInterval(activeTimer);
  if (targets.length === 0) return;

  const update = () => {
    const now = Date.now();
    let anyActive = false;
    for (const item of targets) {
      const seconds = Math.ceil((item.expiresAt - now) / 1000);
      if (seconds <= 0) {
        item.node.textContent = item.expiredText;
        if (item.btn) item.btn.disabled = true;
      } else {
        anyActive = true;
        item.node.textContent = `${item.prefix}${formatCountdown(seconds)}`;
      }
    }
    if (!anyActive) {
      clearInterval(activeTimer);
    }
  };

  update();
  activeTimer = setInterval(update, 1000);
}

async function loadAll(banner) {
  const user = await syncSession(navEl);
  if (!user) {
    clearInterval(activeTimer);
    clear(bookingsEl);
    clear(waitlistEl);
    showStatus('Please log in as an attendee to view your tickets.');
    bookingsEl.append(el('a', { href: loginUrl(), text: 'Go to Log in' }));
    return;
  }

  if (user.role !== 'attendee') {
    clearInterval(activeTimer);
    clear(bookingsEl);
    clear(waitlistEl);
    showStatus(`Signed in as ${user.role}. Only attendee accounts have tickets.`, 'error');
    return;
  }

  showStatus(banner || 'Loading your tickets and waitlists...');
  try {
    const [bookingsData, waitlistData] = await Promise.all([
      listMyBookings(),
      listMyWaitlist(),
    ]);
    const bookings = Array.isArray(bookingsData) ? bookingsData : (bookingsData.bookings || []);
    const entries = Array.isArray(waitlistData) ? waitlistData : (waitlistData.entries || []);

    if (banner) {
      showStatus(banner, 'success');
    } else {
      showStatus(`${bookings.length} booking(s) · ${entries.length} waitlist entry(ies).`);
    }

    const countdownTargets = [];
    renderBookings(bookings, countdownTargets);
    renderWaitlist(entries, countdownTargets);
    startCountdownLoop(countdownTargets);
  } catch (err) {
    showStatus(err.message || 'Failed to load tickets', 'error');
  }
}

loadAll();
