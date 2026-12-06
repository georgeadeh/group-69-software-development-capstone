// Build 8, story S09: cancel a paid booking and get a refund by the policy.
// Policy: 7 days or more before the start = 100%, 2 days or more = 50%,
// under 2 days = 0%. An exact boundary gets the better refund.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { createFixedClock } from '../src/lib/clock.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createDatabase } from '../src/db/connection.js';
import { createMockPaymentGateway } from '../src/gateways/mockPaymentGateway.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createApp } from '../src/http/app.js';
import { createApiRouter } from '../src/http/api.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const EVENT_START = '2027-03-20T18:00:00.000Z';
const startMs = Date.parse(EVENT_START);
const before = (ms) => new Date(startMs - ms);

describe('refund policy (pure function)', () => {
  const cases = [
    { label: '10 days before', now: before(10 * DAY), percent: 100, refundCents: 10000 },
    { label: 'exactly 7 days before', now: before(7 * DAY), percent: 100, refundCents: 10000 },
    { label: '6 days 23 hours before', now: before(6 * DAY + 23 * HOUR), percent: 50, refundCents: 5000 },
    { label: '3 days before', now: before(3 * DAY), percent: 50, refundCents: 5000 },
    { label: 'exactly 2 days before', now: before(2 * DAY), percent: 50, refundCents: 5000 },
    { label: '1 day 23 hours before', now: before(DAY + 23 * HOUR), percent: 0, refundCents: 0 },
    { label: '1 day before', now: before(DAY), percent: 0, refundCents: 0 },
    { label: '1 minute before', now: before(60 * 1000), percent: 0, refundCents: 0 },
  ];

  for (const { label, now, percent, refundCents } of cases) {
    it(`${label}: ${percent}%`, () => {
      assert.deepEqual(
        calculateRefund({ amountCents: 10000, startsAt: EVENT_START, now }),
        { percent, refundCents },
      );
    });
  }

  it('rounds half of an odd amount down to whole cents', () => {
    const result = calculateRefund({ amountCents: 999, startsAt: EVENT_START, now: before(3 * DAY) });
    assert.equal(result.refundCents, 499);
    assert.ok(Number.isInteger(result.refundCents));
  });

  it('rejects cancelling once the event has started (or at the exact start time)', () => {
    for (const now of [new Date(startMs), new Date(startMs + HOUR)]) {
      assert.throws(
        () => calculateRefund({ amountCents: 10000, startsAt: EVENT_START, now }),
        { code: 'EVENT_STARTED' },
      );
    }
  });

  it('rejects money that is not whole cents', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 10.5, startsAt: EVENT_START, now: before(10 * DAY) }),
      { code: 'VALIDATION' },
    );
  });

  it('is pure: the same input gives the same output', () => {
    const input = { amountCents: 4000, startsAt: EVENT_START, now: before(3 * DAY) };
    assert.deepEqual(calculateRefund(input), calculateRefund(input));
  });
});

// The same service tests run against both storage types.
const repositoryKinds = {
  memory: () => createMemoryRepository(),
  sqlite: () => createSqliteRepository(createDatabase(':memory:')),
};

async function setUp(makeRepository, { now, capacity = 5, quantity = 2, priceCents = 5000 } = {}) {
  const repository = makeRepository();
  const clock = createFixedClock(now);
  const refunds = [];
  const mockGateway = createMockPaymentGateway();
  const paymentGateway = {
    charge: mockGateway.charge,
    async refund(input) {
      refunds.push(input);
      return mockGateway.refund(input);
    },
  };
  const eventService = createEventService({ repository });
  const bookingService = createBookingService({ repository, paymentGateway, clock });

  const event = await eventService.createEvent({
    title: 'Refund Test Concert',
    city: 'Lagos',
    venue: 'Test Hall',
    startsAt: EVENT_START,
    organizerId: 'refund-organizer',
  });
  const tier = await eventService.addTier(event.id, { name: 'General', priceCents, capacity });
  await eventService.publishEvent(event.id);

  const userId = 'refund-attendee';
  const booking = await bookingService.bookTickets({ tierId: tier.id, userId, quantity });
  await bookingService.payBooking(booking.reference, { userId });

  const seatsSold = async () => (await repository.getTier(tier.id)).sold;
  return { repository, clock, refunds, bookingService, booking, userId, tier, seatsSold };
}

for (const [kind, makeRepository] of Object.entries(repositoryKinds)) {
  describe(`cancelling a paid booking (${kind} repository)`, () => {
    it('10 days before: 100% refunded and the seats are released once', async () => {
      const t = await setUp(makeRepository, { now: before(10 * DAY) });
      assert.equal(await t.seatsSold(), 2);

      const result = await t.bookingService.cancelBooking(t.booking.reference, { userId: t.userId });

      assert.equal(result.status, 'refunded');
      assert.equal(result.refundCents, 10000);
      assert.deepEqual(t.refunds, [{ amountCents: 10000 }]);
      assert.equal(await t.seatsSold(), 0);
    });

    it('3 days before: 50% refunded', async () => {
      const t = await setUp(makeRepository, { now: before(3 * DAY) });
      const result = await t.bookingService.cancelBooking(t.booking.reference, { userId: t.userId });
      assert.equal(result.status, 'refunded');
      assert.equal(result.refundCents, 5000);
      assert.equal(await t.seatsSold(), 0);
    });

    it('1 day before: nothing refunded, but the seats are still released', async () => {
      const t = await setUp(makeRepository, { now: before(DAY) });
      const result = await t.bookingService.cancelBooking(t.booking.reference, { userId: t.userId });
      assert.equal(result.status, 'cancelled');
      assert.equal(result.refundCents, 0);
      assert.deepEqual(t.refunds, [], 'the gateway is not called for a zero refund');
      assert.equal(await t.seatsSold(), 0);
    });

    it('cancelling twice is rejected and the seats are not released a second time', async () => {
      const t = await setUp(makeRepository, { now: before(10 * DAY), capacity: 5, quantity: 2 });
      // Someone else books, so a second release would wrongly drop "sold" below their seats.
      await t.bookingService.bookTickets({ tierId: t.tier.id, userId: 'other-attendee', quantity: 1 });
      assert.equal(await t.seatsSold(), 3);

      await t.bookingService.cancelBooking(t.booking.reference, { userId: t.userId });
      assert.equal(await t.seatsSold(), 1);

      await assert.rejects(
        t.bookingService.cancelBooking(t.booking.reference, { userId: t.userId }),
        { code: 'INVALID_TRANSITION' },
      );
      assert.equal(await t.seatsSold(), 1);
      assert.equal(t.refunds.length, 1);
    });

    it('two cancels at the same moment: exactly one succeeds and money is refunded once', async () => {
      const t = await setUp(makeRepository, { now: before(10 * DAY), capacity: 5, quantity: 2 });
      await t.bookingService.bookTickets({ tierId: t.tier.id, userId: 'other-attendee', quantity: 3 });
      assert.equal(await t.seatsSold(), 5);
      const results = await Promise.allSettled(Array.from({ length: 5 }, () =>
        t.bookingService.cancelBooking(t.booking.reference, { userId: t.userId })
      ));
      assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
      assert.equal(results.filter(r => r.status === 'rejected').length, 4);
      assert.equal(t.refunds.length, 1);
      assert.equal(await t.seatsSold(), 3, 'only this booking\'s 2 seats are released');
    });

    it('a cancel after the event has started is rejected and changes nothing', async () => {
      const t = await setUp(makeRepository, { now: before(10 * DAY) });
      t.clock.set(new Date(startMs + HOUR));
      await assert.rejects(
        t.bookingService.cancelBooking(t.booking.reference, { userId: t.userId }),
        { code: 'EVENT_STARTED' },
      );
      assert.equal((await t.repository.getBookingByReference(t.booking.reference)).status, 'paid');
      assert.equal(await t.seatsSold(), 2);
    });

    it('only the owner can cancel', async () => {
      const t = await setUp(makeRepository, { now: before(10 * DAY) });
      await assert.rejects(
        t.bookingService.cancelBooking(t.booking.reference, { userId: 'someone-else' }),
        { code: 'FORBIDDEN' },
      );
      assert.equal(await t.seatsSold(), 2);
    });
  });
}

describe('refund API', () => {
  it('quotes the refund before cancelling, then refunds the same amount', async (t) => {
    const fixture = await setUp(repositoryKinds.memory, { now: before(3 * DAY) });
    const app = createApp({
      router: createApiRouter({
        eventService: createEventService({ repository: fixture.repository }),
        bookingService: fixture.bookingService,
      }),
    });
    await new Promise((resolve, reject) => {
      app.once('error', reject);
      app.listen(0, '127.0.0.1', resolve);
    });
    t.after(() => new Promise((resolve, reject) => {
      app.close(error => (error ? reject(error) : resolve()));
    }));
    const baseUrl = `http://127.0.0.1:${app.address().port}`;
    const headers = { 'x-user-id': fixture.userId };
    const reference = fixture.booking.reference;

    const quoteResponse = await fetch(`${baseUrl}/api/bookings/${reference}/refund-quote`, { headers });
    assert.equal(quoteResponse.status, 200);
    assert.deepEqual(await quoteResponse.json(), {
      reference, amountCents: 10000, percent: 50, refundCents: 5000,
    });

    const cancelResponse = await fetch(`${baseUrl}/api/bookings/${reference}/cancel`, {
      method: 'POST',
      headers,
    });
    assert.equal(cancelResponse.status, 200);
    const cancelled = await cancelResponse.json();
    assert.equal(cancelled.status, 'refunded');
    assert.equal(cancelled.refundCents, 5000);

    const again = await fetch(`${baseUrl}/api/bookings/${reference}/cancel`, { method: 'POST', headers });
    assert.equal(again.status, 400);
    assert.equal((await again.json()).error.code, 'INVALID_TRANSITION');

    const otherUser = await fetch(`${baseUrl}/api/bookings/${reference}/refund-quote`, {
      headers: { 'x-user-id': 'someone-else' },
    });
    assert.equal(otherUser.status, 403);
  });
});

describe('older databases', () => {
  it('adds the refund_cents column to a database made before Build 8', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'build8-'));
    const file = path.join(folder, 'old.sqlite');
    try {
      const old = new DatabaseSync(file);
      old.exec(`CREATE TABLE bookings (
        id TEXT PRIMARY KEY, user_id TEXT, tier_id TEXT, reference TEXT,
        quantity INTEGER, amount_cents INTEGER, status TEXT, created_at TEXT)`);
      old.close();

      const upgraded = createDatabase(file);
      const columns = upgraded.prepare('PRAGMA table_info(bookings)').all().map(c => c.name);
      upgraded.close();
      assert.ok(columns.includes('refund_cents'));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
