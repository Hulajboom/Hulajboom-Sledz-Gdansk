export const REFRESH_INTERVAL_MS = 3 * 3600_000;
const CHECK_INTERVAL_MS = 60_000;
const POLL_INTERVAL_MS = 10_000;

/**
 * Odświeża dane w tle.
 *
 * - Po starcie i potem co minutę sprawdza `isStale()` (dane starsze niż ok. 3 h). Dzięki temu
 *   działa też po uśpieniu komputera i uwzględnia `npm run scrape`.
 * - Własne próby dzieli co najmniej 3 h, nawet gdy zapis się nie udał. Wyjątek: po wyniku
 *   `busy` (dane pobiera inny proces) spróbuje przy następnym sprawdzeniu.
 * - Co 10 s `reload()` wczytuje nowszy plik zapisany przez CLI.
 * - Równoległe `refresh()` zwracają ten sam przebieg. Żaden błąd nie zatrzymuje procesu,
 *   a timery nie utrzymują go przy życiu.
 * - `start({ autoRefresh: false })` (ustawienie `AUTO_REFRESH=off`) wyłącza samodzielne
 *   pobieranie: zostaje tylko wczytywanie plików zapisanych przez `npm run scrape`.
 *
 * @param {object} options
 * @param {() => Promise<{ status: string }>} options.run jeden przebieg pipeline
 * @param {() => boolean} options.isStale
 * @param {() => Promise<unknown>} options.reload
 * @param {() => number} [options.clock]
 */
export function createScheduler({
  run, isStale, reload, clock = Date.now, logger = console,
  refreshMs = REFRESH_INTERVAL_MS, checkMs = CHECK_INTERVAL_MS, pollMs = POLL_INTERVAL_MS,
}) {
  let current = null;
  let reloading = false;
  let stopped = false;
  let lastRun = -Infinity;
  let timers = [];

  /** @returns {Promise<{ status: string } | null>} `null` po błędzie albo po `stop()` */
  function refresh() {
    if (stopped) return Promise.resolve(null);
    current ??= runOnce().finally(() => { current = null; });
    return current;
  }

  async function runOnce() {
    const previousRun = lastRun;
    lastRun = clock();
    try {
      const result = await run();
      if (result.status === 'busy') lastRun = previousRun;
      return result;
    } catch (err) {
      logger.error(`Odświeżanie danych nie powiodło się: ${err?.message ?? err}`);
      return null;
    }
  }

  function check() {
    try {
      if (!current && clock() - lastRun >= refreshMs && isStale()) refresh();
    } catch (err) {
      logger.error(`Nie udało się sprawdzić wieku danych: ${err?.message ?? err}`);
    }
  }

  async function poll() {
    if (reloading || stopped) return;
    reloading = true;
    try {
      await reload();
    } catch (err) {
      logger.error(`Nie udało się wczytać nowszych danych: ${err?.message ?? err}`);
    } finally {
      reloading = false;
    }
  }

  return {
    refresh,
    /** @param {{ autoRefresh?: boolean }} [options] `false`: bez pobierania w tle */
    start({ autoRefresh = true } = {}) {
      if (stopped || timers.length > 0) return;
      timers = [setInterval(poll, pollMs)];
      if (autoRefresh) timers.push(setInterval(check, checkMs));
      for (const timer of timers) timer.unref();
      if (autoRefresh) check();
    },
    /** Zatrzymuje timery. Zwrócona obietnica kończy się razem z trwającym przebiegiem. */
    async stop() {
      stopped = true;
      for (const timer of timers) clearInterval(timer);
      timers = [];
      await current;
    },
  };
}
