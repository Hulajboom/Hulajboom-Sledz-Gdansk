/**
 * Wspólny limit zapytań na host: kolejne starty dzieli co najmniej `minIntervalMs`
 * (albo dłuższy `Crawl-delay`). Host, który poprosił o przerwę (`Retry-After`), dostaje ją
 * w całości. Gdy przerwa jest dłuższa niż `maxPauseMs`, zapytanie od razu kończy się błędem.
 *
 * @param {{
 *   clock: () => number,
 *   sleep: (ms: number) => Promise<unknown>,
 *   minIntervalMs: number,
 *   maxPauseMs: number,
 *   makePauseError: (host: string) => Error,
 * }} options
 */
export function createHostLimiter({ clock, sleep, minIntervalMs, maxPauseMs, makePauseError }) {
  /** @type {Map<string, { queue: Promise<void>, lastStart: number, interval: number, pausedUntil: number }>} */
  const hosts = new Map();

  function stateOf(host) {
    let state = hosts.get(host);
    if (!state) {
      state = {
        queue: Promise.resolve(), lastStart: -Infinity, interval: minIntervalMs, pausedUntil: -Infinity,
      };
      hosts.set(host, state);
    }
    return state;
  }

  async function waitForSlot(host, state, minIntervalMs) {
    for (;;) {
      const now = clock();
      if (state.pausedUntil - now > maxPauseMs) throw makePauseError(host);
      const interval = Math.max(state.interval, minIntervalMs);
      const wait = Math.max(state.lastStart + interval, state.pausedUntil) - now;
      if (wait <= 0) break;
      await sleep(Math.ceil(wait));
    }
    state.lastStart = clock();
  }

  return {
    /**
     * Czeka na swoją kolej. Po powrocie można od razu wysłać jedno zapytanie.
     * `minIntervalMs` może tylko wydłużyć odstęp od poprzedniego startu, i tylko dla tego zapytania.
     */
    acquire(host, minIntervalMs = 0) {
      const state = stateOf(host);
      const turn = state.queue.then(() => waitForSlot(host, state, minIntervalMs));
      state.queue = turn.catch(() => {});
      return turn;
    },
    /** Wydłuża odstęp dla hosta. Nigdy go nie skraca poniżej wartości już ustalonej. */
    raiseInterval(host, intervalMs) {
      const state = stateOf(host);
      state.interval = Math.max(state.interval, intervalMs);
    },
    pause(host, durationMs) {
      const state = stateOf(host);
      state.pausedUntil = Math.max(state.pausedUntil, clock() + durationMs);
    },
  };
}
