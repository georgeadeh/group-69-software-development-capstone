import { DomainError } from '../domain/errors.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import {
  bookTickets as bookTicketsRule,
  cancelBooking as cancelBookingRule,
  createStore,
} from '../domain/inventory.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { systemClock } from '../lib/clock.js';

export function createBookingService({ repository, paymentGateway, clock = systemClock }) {
  if (!repository) {
    throw new TypeError('A booking service requires a repository');
  }
  if (!paymentGateway) {
    throw new TypeError('A booking service requires a payment gateway');
  }

  return {
    async bookTickets({ tierId, userId, quantity }) {
      const tier = await repository.getTier(tierId);
      const store = createStore();
      if (tier) store.tiers.set(tierId, { ...tier });
      const booking = bookTicketsRule(store, tierId, userId, quantity);
      const reserved = await repository.createBookingWithReservation(booking);
      if (!reserved) {
        const currentTier = await repository.getTier(tierId);
        const seatsLeft = currentTier ? currentTier.capacity - currentTier.sold : 0;
        const message = seatsLeft === 0
          ? `${tier.name} is sold out`
          : `Only ${seatsLeft} ticket(s) left in ${tier.name}`;
        throw new DomainError('SOLD_OUT', message, { seatsLeft });
      }
      return booking;
    },

    async payBooking(reference, { userId, shouldDecline = false } = {}) {
      const booking = await repository.getBookingByReference(reference);
      if (!booking) {
        throw new DomainError('NOT_FOUND', 'Booking not found');
      }
      if (booking.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'You can only pay your own booking');
      }
      assertTransition(booking.status, 'paid');
      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        shouldDecline,
      });
      if (!charge?.ok) {
        throw new DomainError('PAYMENT_DECLINED', 'Payment was declined');
      }
      const paidBooking = await repository.markBookingPaid(reference);
      if (!paidBooking) {
        throw new DomainError('INVALID_TRANSITION', 'Booking status changed before payment');
      }
      return paidBooking;
    },

    async cancelBooking(reference, { userId } = {}) {
      const booking = await getOwnBooking(reference, userId, 'cancel');
      if (booking.status === 'paid') {
        return refundPaidBooking(booking);
      }
      if (booking.status !== 'pending') {
        throw new DomainError('INVALID_TRANSITION', `A ${booking.status} booking cannot be cancelled again`);
      }
      assertTransition(booking.status, 'cancelled');

      const tier = await repository.getTier(booking.tierId);
      const store = createStore();
      if (tier) store.tiers.set(tier.id, { ...tier });
      const domainBooking = { ...booking };
      store.bookings.set(domainBooking.id, domainBooking);
      store.bookingsByReference.set(reference, domainBooking);
      cancelBookingRule(store, reference);

      const cancelled = await repository.cancelBooking(reference, booking.status);
      if (!cancelled) {
        throw new DomainError('INVALID_TRANSITION', 'Booking status changed before cancellation');
      }
      return cancelled;
    },

    // What the attendee would get back if they cancelled now.
    // The website shows this before the attendee confirms (Build 8).
    async getRefundQuote(reference, { userId } = {}) {
      const booking = await getOwnBooking(reference, userId, 'view');
      if (booking.status !== 'paid') {
        throw new DomainError('INVALID_TRANSITION', `A ${booking.status} booking has no refund to quote`);
      }
      const { percent, refundCents } = await quoteFor(booking);
      return { reference, amountCents: booking.amountCents, percent, refundCents };
    },
  };

  async function getOwnBooking(reference, userId, action) {
    const booking = await repository.getBookingByReference(reference);
    if (!booking) {
      throw new DomainError('NOT_FOUND', 'Booking not found');
    }
    if (booking.userId !== userId) {
      throw new DomainError('FORBIDDEN', `You can only ${action} your own booking`);
    }
    return booking;
  }

  async function quoteFor(booking) {
    const tier = await repository.getTier(booking.tierId);
    const event = tier ? await repository.getEvent(tier.eventId) : undefined;
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event for this booking not found');
    }
    return calculateRefund({
      amountCents: booking.amountCents,
      startsAt: event.startsAt,
      now: clock.now(),
    });
  }

  async function refundPaidBooking(booking) {
    const { refundCents } = await quoteFor(booking);
    // With money back the booking is 'refunded'; with nothing back it is 'cancelled'.
    const status = refundCents > 0 ? 'refunded' : 'cancelled';
    assertTransition(booking.status, status);

    // Change the status and release the seats first. Only the request that wins
    // this compare-and-set goes on to refund, so money is never refunded twice.
    const updated = await repository.refundBooking(booking.reference, { refundCents, status });
    if (!updated) {
      throw new DomainError('INVALID_TRANSITION', 'Booking was already cancelled or refunded');
    }

    if (refundCents > 0) {
      const result = await paymentGateway.refund({ amountCents: refundCents });
      if (!result?.ok) {
        // The mock never fails. A real gateway failure would need a retry job.
        throw new DomainError('REFUND_FAILED', 'The refund could not be sent');
      }
    }
    return updated;
  }
}

export default createBookingService;
