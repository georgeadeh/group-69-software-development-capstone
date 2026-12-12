# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

### Prompt 2:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). *(My own review: add what you find when you read the code.)*
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `src/db/schema.sql` and `src/db/connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 bookings at the last seat with `Promise.all`.
- **What came back:** The schema (users, events, ticket_tiers, bookings with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK, including `CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` with prepared `?` statements, the seed and oversell scripts, and `seed`/`oversell` in `package.json`.
- **What was wrong (or "nothing"):** The CHECK on `sold` did **not** catch the bug: every racing request saved `sold = 9 + 1 = 10`, so the column looked right while 50 bookings existed for 1 seat (a lost update). The demo had to count rows in `bookings`, not just read `sold`. SQLite also ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. There is no signup yet, so bookings would fail their FOREIGN KEY on `users`; the repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`).
- **Rules I was unsure about:** whether `users` should exist before Build 7 (kept it, with name, email and role empty for now).

### Prompt 2: fix it
- **What I asked:** Reserve seats with one atomic UPDATE and use the changed-row count; add `test/oversell.test.js`; show the demo before and after.
- **What came back:** `reserveSeats` and `releaseSeats` in both repositories, `bookingService.book` using `reserveSeats` instead of read-check-write, `cancel` using `releaseSeats`, and the oversell test. Demo before: 50 succeeded, 59 bookings for 10 seats. After: 1 succeeded, 49 `SOLD_OUT`, 10 bookings for 10 seats.
- **Why a lock variable or a second check does not work:** A second check reads the same stale number, because every request can read before any of them writes; checking twice only makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server process (or a script writing to the same database) never sees it, and a forgotten unlock after an error blocks every later booking.
- **What was wrong (or "nothing"):** If saving the booking failed after the seat was taken, the seat stayed taken forever; added a `releaseSeats` in a `catch`. I checked that the test fails without the fix by putting the Build 4 lines back: all 4 oversell tests failed, then passed again with the fix. Known gap for Build 8: two cancel requests at the same moment could both pass the status check (refunds must release seats exactly once).

## Build 6: Frontend on mock data

- **What I asked:**
  Build the plain HTML, CSS, and browser ES-module frontend (`public/index.html`, `public/event.html`, `public/css/styles.css`, `public/js/ui.js`, `public/js/mockData.js`, `public/js/api.js`, `public/js/pages/home.js`, `public/js/pages/event.js`) following `README.md`, `docs/user-stories.md`, `docs/build-6.md`, and `docs/api-examples.md`. Enforce `textContent`-only DOM rendering, centralized data access in `api.js`, whole-cent Naira formatting (`₦2,500`), quantity capped at 10 or seats left, disabled sold-out tiers, checkout countdown, declined-card retry handling, and accessible labels/buttons/links.

- **What came back:**
  A two-page frontend (`index.html` and `event.html`) backed by `mockData.js` and promise-based functions in `api.js` (`listEvents`, `getEvent`, `createBooking`, `pay`), a DOM builder helper `el()` in `ui.js`, page controllers in `home.js` and `event.js`, and styling in `styles.css`.

- **What was wrong and what I changed:**
  - Verified all screen checks in the browser: browsing 5 events, city filtering (e.g., Ibadan), whole-cent Naira formatting (`₦2,500`–`₦12,000`), sold-out tier badge and disabled button, live checkout hold countdown, and declined mock card error with retry.
  - Audited `public/js/` with `Select-String` to confirm zero `innerHTML` usage and zero direct `fetch()` calls in page scripts.
  - Ran `npm test` and confirmed all 141 existing tests across 34 suites still pass. Nothing functional was broken.


  # Build 7 Log — Authentication, Organizer Dashboard & Attendee Booking Flow

- **Branch:** `build-7` (pushed to `origin/build-7`)
- **Status:** Completed & verified end-to-end

## Implemented & Verified

- **Role-Based Auth & Session State:** Verified Organizer and Attendee signup/login flows using JWT/session storage and dynamic navigation (`renderNav`).
- **Organizer Flow:** Created and published a live event (**Canada Carnival Live in Nigeria**, Lagos · Row Park Yaba, 50 seats, ₦5,000 General tier).
- **Live Events Feed:** Connected `index.html` to `GET /api/events` (replacing hardcoded mock data) and confirmed live seat-count deduction (`50` → `49` seats left after booking).
- **Attendee Booking & Payment:** Completed ticket selection, checkout, and payment confirmation (`tok_success`, Reference `4L6Y3J3T`, Paid ₦5,000).
- **My Tickets & Cancellation Guard:** Verified paid bookings render on `tickets.html` and confirmed backend validation blocks cancellation of paid bookings (`"Only unpaid bookings can be cancelled for now"`).

## Fixes Applied

- **`public/js/pages/login.js`:** Fixed missing `name` parameter on the signup payload.
- **`public/js/pages/home.js`:** Updated `card(event)` to read `minPriceCents` and `seatsLeft` directly from the live `GET /api/events` response instead of expecting a mock `event.tiers` array, and pointed event links to `/event.html?id=...`.

## Next Step

- Branch `build-8` off `build-7` (`git checkout -b build-8`) and begin Build 8.


# Build 8 Log — Refunds, Booking Expiry, Waitlist & UI Integration
**Date:** December 6, 2026

## What Was Built

* **Refund Policy & Paid Cancellations**
  * Implemented tiered refund calculation in `src/domain/refundPolicy.js`: 100% refund at $\ge 7$ days before event start, 50% (floored) at $\ge 2$ days, 0% under 2 days, and `EVENT_STARTED` error at or after start time.
  * Added `GET /api/bookings/:reference/refund-preview` and updated `POST /api/bookings/:reference/cancel` to refund paid bookings with compare-and-set concurrency protection against double-refunds.
* **Booking Expiry & Maintenance Job**
  * Enforced 15-minute unpaid booking holds with an injectable clock (`src/lib/clock.js`).
  * Scheduled a background maintenance job via `setInterval` in `src/server.js` to expire overdue pending bookings, release their seats, and block late payment (`BOOKING_EXPIRED`).
* **FIFO Waitlist**
  * Added `waitlist_entries` table and unified Memory/SQLite repository methods.
  * Added `POST /api/waitlist`, `GET /api/waitlist`, and `POST /api/waitlist/:id/accept`.
  * Freed seats from cancellations or expirations automatically trigger a 15-minute `offered` entry for the next attendee in FIFO order; unaccepted offers expire (`OFFER_EXPIRED`) and cascade to the next user.
* **Database & Schema**
  * Configured SQLite with `PRAGMA journal_mode = WAL` and `busy_timeout = 5000` in `src/db/connection.js`, and added `refund_cents` and `refund_id` columns to `bookings`.
* **React Frontend (`event-ui/`)**
  * Updated `src/api/api.js` with the 15-minute hold duration and refund/waitlist endpoints.
  * Updated `src/pages/EventPage.jsx` to display a **Sold-out tiers — Join the waitlist** card when `seatsLeft === 0`.
  * Updated `src/pages/MyTickets.jsx` with a **Cancel** flow showing live refund previews, refunded amount badges, and a **My waitlist** section with an **Accept offer** action.

---

## Automated Tests (`npm test`)

All **201 tests across 46 suites** pass with **0 failures** (runtime ~4.6s):

* **Builds 1–7 Regression Suite (194 tests):** All existing unit, API, auth, oversell, and SQLite repository/constraint tests pass, with `test/api.test.js` updated to assert paid cancellation + refund behavior instead of the Build 7 placeholder.
* **Build 8 Unit & Integration Suite (`test/build8.test.js` — 7 tests):**
  * `refundPolicy`: verifies 100% boundary (exact 7 days), 50% boundary with floor rounding (exact 2 days), 0% under 2 days, and `EVENT_STARTED` error at event start.
  * **Refunds & Concurrency:** verifies 50% refund preview, paid cancellation execution, and concurrent double-cancel protection (one `200`, one `409`, exactly 1 gateway refund call).
  * **Booking Expiry:** advances fake clock 16 minutes, runs `maintenanceJob.run()`, verifies 1 booking expired, confirms late payment fails with `409 BOOKING_EXPIRED`, and confirms seats are released.
  * **Waitlist FIFO & Cascade:** fills capacity, queues two attendees in order, cancels the booking to offer the seat to user 1, advances clock 16 minutes to expire user 1's offer (`409 OFFER_EXPIRED`), and verifies user 2 accepts the cascaded offer into a `pending` booking.

---

## Build & End-to-End Verification

* **Frontend Production Build:** `npm run build` in `event-ui/` compiled 947 modules cleanly in 4.98s.
* **Live Browser E2E (`http://localhost:5173/` + backend on port `3000`):**
  * Booked and paid for the last VVIP seat on **Jaz Night** (`2BYVHYHD`), flipping the event to **Sold out**.
  * Signed up a second attendee and joined the waitlist from the sold-out tier card.
  * Cancelled the paid booking as Attendee 1 after confirming the **100% refund (₦100,000)** preview; status updated to `refunded`.
  * Verified Attendee 2 immediately received an `offered` waitlist entry with a 15-minute expiry, clicked **Accept offer**, and received pending booking `UFK2QP5B`.


# Build 9 Log — QR Ticket Check-In, Rate Limiting & Security Hardening

**Date:** December 6, 2026  
**Project:** Event Ticketing and Booking System  
**Status:** Complete (206/206 tests passing)

---

## Overview

Build 9 adds signed QR ticket tokens, an atomic staff check-in flow, sliding-window rate limiting on sensitive endpoints, and HTTP security headers across all responses.

---

## Changes Implemented

### 1. Database Schema & SQLite Repository
* **`src/db/schema.sql`**:
  * Added `'checked_in'` to the `bookings.status` `CHECK` constraint.
  * Added `checked_in_at TEXT` to the `bookings` table.
  * Removed duplicate `refund_cents` and `refund_id` column definitions.
* **`src/db/connection.js`**:
  * Added migration support for `checked_in_at` on existing databases.
* **`src/repositories/sqlite.js`**:
  * Mapped `checked_in_at` to `checkedInAt` in `toBooking`.
  * Added `checkInBookingAtomic(reference, checkedInAt)` using a conditional update (`WHERE reference = ? AND status = 'paid'`) to guarantee a ticket can only be checked in once under concurrent requests.

### 2. Ticket Signing & Check-In Service
* **`src/lib/ticketToken.js`**:
  * Implemented `signTicketToken` and `verifyTicketToken` using HMAC-SHA256, base64url encoding, and `crypto.timingSafeEqual` to prevent forgery and timing attacks.
* **`src/services/bookingService.js`**:
  * Updated `createBookingService` to accept `ticketSecret` and expose a `formatBooking` helper.
  * Attached signed `ticketToken` values to public booking responses when `status` is `'paid'` or `'checked_in'`.
* **`src/services/checkinService.js`**:
  * Implemented `createCheckinService` to verify QR tokens and enforce check-in rules:
    * `INVALID` (400): forged/tampered token or unknown booking.
    * `WRONG_EVENT` (409): ticket belongs to a different event.
    * `BOOKING_CANCELLED` (409): booking is `cancelled` or `refunded`.
    * `BOOKING_UNPAID` (409): booking is still `pending`.
    * `DUPLICATE_SCAN` (409): ticket has already been checked in.

### 3. Rate Limiting & Security Headers
* **`src/lib/rateLimit.js`**:
  * Implemented `createRateLimiter` (sliding-window per-IP limiter) throwing `RATE_LIMITED` (HTTP 42


---

## Frontend Structure, Login & Vanilla UI Cleanup (`peace-frontend-login`)

- **Date:** 2026-12-07
- **Contributor:** Oluwanifemi Peace (`@Peaceyy28`)
- **What I asked:**
  Clean up and structure the vanilla frontend in `public/`, fix the login/signup and role-based navigation flows, and wire any missing Build 8 UI features (waitlist joining, offer acceptance, and refund previews).
- **What came back:**
  - Removed unused Build 6 `public/js/mockData.js`.
  - Consolidated `public/css/styles.css` (removed duplicate overriding rules, fixed dark-header user label contrast, styled `.container`, `.qr-block`, status badges, and `.auth-card` tabs).
  - Unified `<header class="site-header">` and `<main class="container">` structure across `index.html`, `event.html`, `login.html`, `tickets.html`, `organizer.html`, and `checkin.html`.
  - Upgraded `public/login.html`, `public/js/pages/login.js`, and `public/js/session.js` with tabbed login/signup, `/api/auth/me` session sync, safe `?next=` return redirects, and role-accurate navigation + redirects (`attendee` → `next`/`index.html`, `organizer` → `organizer.html`, `staff` → `checkin.html`).
  - Wired `joinWaitlist`, `listMyWaitlist`, `acceptWaitlistOffer`, and `previewRefund` in `public/js/api.js`, `event.js`, and `tickets.js`.
- **What was wrong / What was caught during review:**
  - `public/js/session.js` previously showed the `Organizer` link to `staff` users and `My tickets` to all roles, even though the API rejects wrong roles with `403`. Fixed nav links to match server permissions.
  - `public/js/pages/event.js` expected `booking.holdUntil` from the server, which isn't returned (`createdAt` + 15 minutes is used instead) and would display `NaN:NaN` on the checkout countdown. Fixed countdown calculation in `event.js` and added pending booking payment directly in `tickets.js`.
  - Ran a follow-up code audit in Google AI Studio and fixed: open-redirect / loop edge cases in `login.js` (`safeNextUrl`), out-of-order response duplication and unhandled `fillCities()` / empty-tier `₦∞` in `home.js`, `step="any"` on `#maxPrice` in `index.html`, timer leak and `aria-live` flooding in `event.js`, double-submit prevention and non-staff guidance in `checkin.js`, action banner persistence + pending hold timers + QR status/clipboard guards + free-event refund text in `tickets.js`, date/whitespace validation and tier form heading layout in `organizer.js`, `session:expired` listener + offline fallback in `session.js`, safe `response.json()` parsing in `api.js`, and formatting edge cases in `ui.js`.
