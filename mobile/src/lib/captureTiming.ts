// The two timing pieces of capture, on their own so they can be tested.

/** A step that has held its turn this long is stuck; the next one goes ahead rather than wait for ever. */
const STUCK_TURN_MS = 90_000;

/**
 * Steps that change the lists capture keeps on the phone take turns, so one cannot save over what another just saved.
 * A step must not ask for a second turn while it holds one.
 */
export function createTurns(stuckMs = STUCK_TURN_MS) {
  let last: Promise<unknown> = Promise.resolve();
  return function turn<T>(step: () => T | Promise<T>): Promise<T> {
    const mine = last.then(step);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settled = mine.then(
      () => {},
      () => {},
    );
    last = last.then(() =>
      Promise.race([
        settled,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, stuckMs);
        }),
      ]).finally(() => clearTimeout(timer)),
    );
    return mine;
  };
}

/** A bank or wallet alert can beat its email, so Gmail is looked at once more this long after the first look started. */
export const RECHECK_MS = 30_000;
/** If the first look already took that long, still leave the email a moment. */
const RECHECK_MIN_MS = 5_000;

/** One pending second look. A newer alert moves it later; `done` resolves once it has run (or at once when none is waiting). */
export function createRecheck() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting: { promise: Promise<void>; resolve: () => void } | null = null;
  return {
    arm(firstLookAt: number, run: () => Promise<void>) {
      if (!waiting) {
        let resolve!: () => void;
        const promise = new Promise<void>((r) => {
          resolve = r;
        });
        waiting = { promise, resolve };
      }
      const mine = waiting;
      clearTimeout(timer);
      timer = setTimeout(
        () => {
          waiting = null;
          void run()
            .catch(() => {})
            .then(mine.resolve);
        },
        Math.max(RECHECK_MIN_MS, firstLookAt + RECHECK_MS - Date.now()),
      );
    },
    done: (): Promise<void> => waiting?.promise ?? Promise.resolve(),
  };
}
