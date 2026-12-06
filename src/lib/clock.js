// The code asks a clock for "now" instead of calling new Date() directly.
// The server uses the system clock; tests pass a fixed clock so that
// "10 days before the event" is the same on every run.

export const systemClock = Object.freeze({
  now: () => new Date(),
});

export function createFixedClock(isoOrDate) {
  let current = new Date(isoOrDate);
  if (Number.isNaN(current.getTime())) {
    throw new TypeError('A fixed clock needs a valid date');
  }
  return {
    now: () => new Date(current.getTime()),
    set(isoOrNewDate) {
      current = new Date(isoOrNewDate);
    },
    advance(milliseconds) {
      current = new Date(current.getTime() + milliseconds);
    },
  };
}
