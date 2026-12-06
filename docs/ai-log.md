# AI log

## Build 1

- **Asked:** Build the in-memory booking domain, queue, demo, and lookup benchmark.
- **Came back:** The demo used an obsolete inventory API, reference generation used `Math.random`, and the queue was not a linked list.
- **Review and changes:** Updated the demo to use the current domain API, switched references to `node:crypto`, implemented the queue with linked nodes, and added queue and inventory tests.

## Build 2

- **Asked:** Add event search, sorting, event publication, and acceptance tests.
- **Came back:** The S06 test was a placeholder that always passed; several search, inventory, and unpublish cases were not covered.
- **Review and changes:** Replaced the placeholder with booking behavior tests, added the missing acceptance cases, and recorded the Build 1–4 stories in `docs/user-stories.md`.

## Build 3

- **Asked:** Implement the Build 3 state machine, HTTP router/server skeleton, configuration, architecture diagrams, and tests using the Build 3 brief and Build 2 project files.
- **Came back:** Added the requested Build 3 modules and documentation, plus tests for state transitions, route parameters, HTTP health, JSON errors, and static-file path containment.
- **Review and changes:** Kept the existing Build 2 domain modules unchanged. The static server checks both resolved paths and real paths so traversal and symlink escapes cannot expose files outside `public/`; HTTP errors do not include stack traces.

## Build 4

- **Asked:** Complete the in-memory API for event and booking workflows.
- **Came back:** The payment gateway received card data, unpublishing was not reachable through the API, and important API acceptance cases were untested.
- **Review and changes:** The HTTP boundary now turns the mock card input into a decline flag; the gateway receives only the amount and that flag. Added the unpublish endpoint, API examples, and integration tests for validation, search, booking, ownership, cancellation, and repeat payment.

## Build 5

- **Asked:** Replace volatile production storage with SQLite and prevent concurrent requests from overselling a ticket tier.
- **Came back:** Added a parameterized SQLite repository, schema constraints, a persistent production server, seeding and oversell demos, and concurrency and restart-persistence tests.
- **Review and changes:** The initial payment service updated only a returned in-memory object, which would not persist with SQLite. Changed it to call an explicit repository update after successful mock payment; tests cover persistence of payment status as well as inventory and event data.

## Architecture alignment

- **Asked:** Apply the documented separation of HTTP routes, services, domain rules, repositories, and persistence.
- **Came back:** Domain use cases had been delegated to repository methods, API routing constructed default infrastructure, and the payment adapter lived in a generic `lib` folder.
- **Review and changes:** Moved event and booking decisions into services using domain rules; repositories now expose persistence operations, API routing receives its dependencies, and the mock gateway lives under `src/gateways/`.

## Build 8: refund policy (S09)

- **Asked:** Make cancelling a paid booking give a refund based on how close the event is: 7 days or more = 100%, 2 days or more = 50%, less than 2 days = 0% (but the seats still go back on sale). Exactly 7 or 2 days should get the better refund. Money in whole kobo, rounded down. No cancelling after the event starts. Pressing cancel twice must not refund twice or free the seats twice. Add tests for every boundary.
- **Came back:** A refund rule function (`refundPolicy.js`), a clock the tests can control, a safe cancel step in both repositories, an endpoint that shows the refund before the attendee confirms, and 28 tests.
- **Review and changes:**
  - Checked that the booking is changed *before* the refund is sent. If the money went first, two cancels at the same moment could both send money. Changing the booking first means only one request can win.
  - An old Build 4 test said a paid booking can never be cancelled. That rule is replaced by S09, so I removed that check on purpose instead of leaving a failing test.
  - I broke the code on purpose to see if the tests would notice. At first the "two cancels at once" test missed a bug where seats are freed twice, because no one else had booked in that tier. I added another attendee's booking to the test, and now it catches the bug (with SQLite).
  - Old databases don't have the new refund column, so the server adds it on startup. Added a test for that.
  - Tested it live: event 10 days away → ₦10,000 back, 3 days → ₦5,000, 1 day → ₦0 but seats freed. A second cancel was rejected every time.

## Build 9: tests on every push (S16)

- **Asked:** A GitHub Actions workflow that runs `npm test` on every push.
- **Came back:** `.github/workflows/test.yml`, which runs on every push and on pull requests into main.
- **Review and changes:** The project needs Node 22.13 or newer, so the workflow tests both 22.13.0 and the latest Node 22. Ran all 81 tests on 22.13.0 to confirm they pass.
