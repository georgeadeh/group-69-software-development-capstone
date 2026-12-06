import { DomainError } from './errors.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// Refund policy (S09), checked from the best tier down.
// An exact boundary belongs to the better tier: exactly 7 days before is 100%.
export const REFUND_TIERS = Object.freeze([
  Object.freeze({ minimumMs: 7 * DAY_MS, percent: 100 }),
  Object.freeze({ minimumMs: 2 * DAY_MS, percent: 50 }),
  Object.freeze({ minimumMs: 0, percent: 0 }),
]);

function toTime(value, field) {
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  if (Number.isNaN(time)) {
    throw new DomainError('VALIDATION', `${field} must be a valid date`);
  }
  return time;
}

// Pure function: same input, same output, nothing outside it changes.
export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a whole number of cents, 0 or more');
  }

  const timeLeftMs = toTime(startsAt, 'startsAt') - toTime(now, 'now');
  if (timeLeftMs <= 0) {
    throw new DomainError('EVENT_STARTED', 'The event has already started, so it cannot be cancelled');
  }

  const { percent } = REFUND_TIERS.find(tier => timeLeftMs >= tier.minimumMs);
  // Money stays in whole cents. Math.floor means we never refund more than the policy allows.
  const refundCents = Math.floor((amountCents * percent) / 100);
  return { percent, refundCents };
}

export default calculateRefund;
