# Build 8 (part): refund policy (S09)

Cancelling a paid booking now refunds money by how close the event is, and
releases the seats exactly once.

## The policy

| Time left before the event starts | Refund | Booking becomes |
|---|---|---|
| 7 days or more | 100% | `refunded` |
| 2 days or more, under 7 days | 50% | `refunded` |
| Under 2 days | 0% (seats are still released) | `cancelled` |
| The event has started | Rejected with `EVENT_STARTED` | unchanged |

- An exact boundary gets the better refund: exactly 7 days is 100%, exactly 2 days is 50%.
- Money stays in whole cents. Half of an odd amount is rounded down (999 → 499).
- Cancelling a booking that is already `cancelled` or `refunded` is rejected
  with `INVALID_TRANSITION`, and the seats are not released again.

## How it works

- `src/domain/refundPolicy.js`: `calculateRefund({ amountCents, startsAt, now })`,
  a pure function that holds the policy.
- `src/lib/clock.js`: the service asks a clock for "now". Tests use a fixed
  clock, so a test about "3 days before" gives the same answer on any date.
- `src/services/bookingService.js`: `cancelBooking` refunds paid bookings;
  `getRefundQuote` shows the amount before the attendee confirms.
- `refundBooking` in both repositories changes the status and releases the
  seats in one step, and only while the booking is still `paid`
  (compare-and-set). The mock gateway's `refund` is called only after that
  step succeeds, so two cancels at the same moment refund the money once.
- Old databases get the new `refund_cents` column when the server starts
  (`src/db/connection.js`).

## API

- `GET /api/bookings/{reference}/refund-quote` (header `x-user-id`): returns
  `{ reference, amountCents, percent, refundCents }`. For the website to show
  "You will get back ₦X" before the cancel button.
- `POST /api/bookings/{reference}/cancel`: unchanged for unpaid bookings;
  paid bookings are now refunded by the policy.

## Acceptance criteria and their tests

All in `test/build8-refund.test.js`:

- 10 days before → 100% refunded, seats released once.
- 3 days before → 50% refunded.
- 1 day before → nothing refunded, seats still released.
- Each boundary: exactly 7 days, 6 days 23 hours, exactly 2 days, 1 day 23 hours.
- Cancelling twice is rejected and does not release seats twice.
- Five cancels at the same moment → exactly one succeeds, one refund.
- The service tests run against both the memory and the SQLite repository.

## Build 9 (part): tests on every push (S16)

`.github/workflows/test.yml` runs `npm test` on every push and on pull
requests into `main`, on Node 22.13.0 and the latest Node 22.

## Run and verify

```powershell
npm test
node --test test/build8-refund.test.js
```
