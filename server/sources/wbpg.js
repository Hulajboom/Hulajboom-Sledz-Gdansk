import { addDays, today } from '../core/time.js';
import { branchToPlace, isVisitable, makeBranch } from './wbpg/branches.js';
import { createClient } from './wbpg/client.js';
import { exclusionReason, makeEvent } from './wbpg/events.js';
import { findNotices, makeHoursCheck, noticeUrls } from './wbpg/notices.js';
import {
  branchUrl, eventUrl, HOST, LayoutError, LIST_URL, parseBranchPage, parseEventPage, parseListPage,
  parseSitemap, SITEMAP_URL,
} from './wbpg/pages.js';

const HOUR_MS = 3600_000;
const BRANCH_TTL_MS = 24 * HOUR_MS;
const EVENT_TTL_MS = 12 * HOUR_MS;
/** Dziś i 6 kolejnych dni. */
const DETAIL_DAYS = 7;
/** Trzy razy więcej niż dziś (5 stron po 15 pozycji). Dalsze strony to błąd, a nie ucięta lista. */
const MAX_LIST_PAGES = 15;
/** Zwykle jest kilka komunikatów. Większa liczba oznacza, że reguły pasują do zwykłych wydarzeń. */
const MAX_NOTICE_PAGES = 20;
/**
 * Ile stron może się nie udać (nie mniej niż `min`). Po udanym pobraniu pipeline zastępuje
 * wszystkie rekordy źródła, więc pominięta filia znika do następnego odświeżenia. Błąd całego
 * źródła zostawia ją, ale ze starymi godzinami, bez nowych komunikatów o zamknięciu. Dlatego
 * przy pojedynczych błędach wolimy pominąć filię. Więcej błędów oznacza awarię serwisu albo
 * nowy układ: przerywamy od razu, żeby nie obciążać serwisu i nie stracić większości miejsc.
 */
const FAILURE_LIMITS = { filii: { share: 0.25, min: 1 }, wydarzeń: { share: 0.5, min: 3 } };
/** Przy tylu stronach filii brak godzin albo kafelków na wszystkich oznacza nowy układ. */
const MIN_PAGES_TO_COMPARE = 10;

/** Błędy jednej strony. Odmowy (401, 403, 429, robots.txt) i pozostałe przerywają pobieranie. */
const PAGE_ERRORS = new Set(['TIMEOUT', 'NETWORK', 'TOO_LARGE', 'BAD_REDIRECT', 'TOO_MANY_REDIRECTS']);
const REFUSALS = new Set([401, 403, 429]);

function isPageError(err) {
  return err instanceof LayoutError || PAGE_ERRORS.has(err?.code)
    || (err?.code === 'HTTP_STATUS' && !REFUSALS.has(err.upstreamStatus));
}

/**
 * Pobiera stronę i sprawdza, czy przekierowanie nie doprowadziło do innej. Do cache trafia tylko
 * strona, którą `read` odczytuje bez błędu (np. bez komunikatu o błędzie krytycznym WordPressa).
 */
async function getPage(get, url, ttlMs, readUrl = (address) => address, read = () => {}) {
  const isUsable = (response) => {
    if (readUrl(response.url) !== url) return false;
    read(response.text);
    return true;
  };
  const response = await get(url, ttlMs, isUsable);
  if (readUrl(response.url) !== url) throw new LayoutError(`nieoczekiwane przekierowanie z ${new URL(url).pathname}`);
  return response.text;
}

function checkFailures(kind, failed, total) {
  const { share, min } = FAILURE_LIMITS[kind];
  if (failed > Math.max(min, Math.floor(total * share))) {
    throw new LayoutError(`nie udało się odczytać zbyt wielu stron ${kind} (${failed} z ${total})`);
  }
}

/** Pobiera strony po kolei. `null` oznacza stronę, której nie udało się pobrać lub odczytać. */
async function getPages(get, urls, { kind, ttlMs, readUrl, read }) {
  const htmlByUrl = {};
  let failed = 0;
  for (const url of urls) {
    try {
      const html = await getPage(get, url, ttlMs, readUrl, read);
      read(html);
      htmlByUrl[url] = html;
    } catch (err) {
      if (!isPageError(err)) throw err;
      htmlByUrl[url] = null;
      failed += 1;
      checkFailures(kind, failed, urls.length);
    }
  }
  return htmlByUrl;
}

/** Odczytuje zapisane strony. Niepoprawna jest liczona tak samo jak niepobrana. */
function readPages(urls, htmlByUrl, kind, read) {
  const pages = new Map(urls.map((url) => {
    try {
      return [url, htmlByUrl[url] == null ? null : read(htmlByUrl[url])];
    } catch (err) {
      if (!(err instanceof LayoutError)) throw err;
      return [url, null];
    }
  }));
  checkFailures(kind, [...pages.values()].filter((page) => page === null).length, urls.length);
  return pages;
}

function readBranchPages(sitemap, htmlByUrl) {
  const pages = readPages(parseSitemap(sitemap), htmlByUrl, 'filii', parseBranchPage);
  const loaded = [...pages.values()].filter(Boolean);
  checkFailures('filii', loaded.filter(({ days }) => days.length === 0).length, pages.size);
  if (loaded.length >= MIN_PAGES_TO_COMPARE && loaded.every(({ boxes }) => boxes.length === 0)) {
    throw new LayoutError('na stronach filii nie ma wydarzeń, więc nie widać też komunikatów');
  }
  return pages;
}

/** Pozycje ze wszystkich stron listy. Ten sam adres może się powtórzyć, gdy lista się przesunie. */
function readBoxes(listPages) {
  if (listPages.length === 0) throw new LayoutError('brak listy wydarzeń');
  const parsed = listPages.map(({ url, html }) => parseListPage(html, url));
  if (parsed.at(-1).next) throw new LayoutError(`lista wydarzeń ma więcej niż ${listPages.length} stron`);
  const boxes = parsed.flatMap((page) => page.boxes);
  return [...new Map(boxes.map((box) => [box.url, box])).values()];
}

async function getListPages(get) {
  const pages = [];
  // `parseListPage` wymaga, żeby każda następna strona miała numer o 1 większy, więc nie ma pętli.
  for (let url = LIST_URL; url; url = parseListPage(pages.at(-1).html, url).next) {
    if (pages.length === MAX_LIST_PAGES) throw new LayoutError(`lista wydarzeń ma więcej niż ${MAX_LIST_PAGES} stron`);
    pages.push({ url, html: await getPage(get, url, 0) });
  }
  return pages;
}

/** Strony wydarzeń z najbliższych 7 dni, których nie odrzucamy po samym tytule. */
function soonUrls(boxes, now) {
  const lastDay = addDays(today(now), DETAIL_DAYS - 1);
  return boxes
    .filter(({ title, date }) => (date === null || date <= lastDay) && !exclusionReason(title, null, now))
    .map(({ url }) => url);
}

/**
 * Wojewódzka i Miejska Biblioteka Publiczna w Gdańsku: wydarzenia i filie jako miejsca stałe.
 * Opis źródła: `docs/sources.md`.
 *
 * - Lista, sitemapa i ich struktura muszą się udać w całości. Pojedyncze strony filii
 *   i wydarzeń mogą się nie udać (`FAILURE_LIMITS`). Ponowienia robi tylko `core/http.js`.
 * - Odstępy, ponowienia i przerwanie przy problemach serwera: `wbpg/client.js`.
 * - Filie pobieramy przed wydarzeniami, bo na ich stronach są komunikaty, których nie ma na liście.
 * - Komunikat może ukryć godziny filii, ale nie wydarzenia, które mają własną stronę.
 */
export default {
  id: 'wbpg',
  // Odłożone poza v1: pobieranie jest niestabilne, a biblioteka nie potwierdziła zgody.
  // Włączenie (usunięcie tych dwóch pól) tylko w osobnym PR, po zgodzie.
  enabled: false,
  disabledReason: 'czeka na zgodę biblioteki (Issue #4)',
  name: 'Wojewódzka i Miejska Biblioteka Publiczna w Gdańsku',
  homepage: `${HOST}/`,

  /** @param {{ http: import('../core/http.js').Http, now: Date, clock?: () => number }} ctx */
  async fetch(ctx) {
    const { now } = ctx;
    const get = createClient(ctx.http, ctx.clock);
    const listPages = await getListPages(get);
    const boxes = readBoxes(listPages);
    const sitemap = await getPage(get, SITEMAP_URL, BRANCH_TTL_MS, undefined, parseSitemap);
    const branchHtml = await getPages(get, parseSitemap(sitemap), {
      kind: 'filii', ttlMs: BRANCH_TTL_MS, readUrl: branchUrl, read: parseBranchPage,
    });

    const branchPages = readBranchPages(sitemap, branchHtml);
    const notices = noticeUrls({ boxes, branchPages, now });
    if (notices.length > MAX_NOTICE_PAGES) throw new LayoutError(`zbyt wiele komunikatów (${notices.length})`);
    const urls = [...new Set([...notices, ...soonUrls(boxes, now)])];
    const eventHtml = await getPages(get, urls, {
      kind: 'wydarzeń', ttlMs: EVENT_TTL_MS, readUrl: eventUrl, read: parseEventPage,
    });
    return this.parse({ listPages, sitemap, branchPages: branchHtml, eventPages: eventHtml }, ctx);
  },

  /**
   * @param {{
   *   listPages: { url: string, html: string }[], sitemap: string,
   *   branchPages: Record<string, string | null>, eventPages: Record<string, string | null>,
   * }} payload strony według adresu; `null` = nie udało się pobrać
   * @param {{ now: Date }} ctx
   * @returns {import('../core/normalize.js').RawActivity[]}
   */
  parse(payload, { now }) {
    const boxes = readBoxes(payload.listPages);
    const branchPages = readBranchPages(payload.sitemap, payload.branchPages);
    const eventPages = readPages(
      Object.keys(payload.eventPages), payload.eventPages, 'wydarzeń', parseEventPage,
    );

    const all = [...branchPages]
      .map(([url, page]) => page && makeBranch(url, page))
      .filter(Boolean);
    const branches = all.filter((branch) => isVisitable(branch, all));
    const isUncertain = makeHoursCheck(findNotices({ boxes, branchPages, eventPages, now }));

    const events = boxes
      .map((box) => ({ box, page: eventPages.get(box.url) ?? null }))
      .filter(({ box, page }) => !exclusionReason(box.title, page, now))
      .map(({ box, page }) => makeEvent(box, page, branches));
    return [...events, ...branches.map((branch) => branchToPlace(branch, isUncertain(branch.url)))];
  },
};
