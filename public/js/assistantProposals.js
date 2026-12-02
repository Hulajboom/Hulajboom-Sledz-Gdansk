/**
 * Propozycje asystenta na Głównej. Czyste funkcje, bez DOM-u.
 *
 * Model językowy nie pisze faktów: z odpowiedzi narzędzi bierzemy wyłącznie identyfikatory
 * rekordów, a tytuł, godzinę i miejsce pokazujemy z wyników API (`state.results.items`).
 * Słowa wypowiedziane przez asystenta nigdy nie wybierają miejsca na mapie.
 */

/** Tyle propozycji z jednego wyszukiwania pokazujemy w panelu rozmowy. */
export const MAX_PROPOSALS = 3;

/**
 * Opakowuje narzędzia asystenta tak, żeby po każdym wywołaniu dostać jego wynik. Wynik trafia
 * do agenta bez zmian, a błąd obserwatora nie przerywa rozmowy.
 *
 * @template {Record<string, (input: unknown) => unknown>} T
 * @param {T} tools
 * @param {(name: string, input: unknown, reply: unknown) => void} onResult
 * @returns {T}
 */
export function observeTools(tools, onResult) {
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, async (input) => {
    const reply = await tool(input);
    try {
      onResult(name, input, reply);
    } catch {
      // Panel tylko pokazuje wynik; rozmowa toczy się dalej.
    }
    return reply;
  }]));
}

function parseReply(reply) {
  if (typeof reply !== 'string') return null;
  try {
    const value = JSON.parse(reply);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

const isId = (value) => typeof value === 'string' && value.length > 0;

/**
 * Identyfikatory miejsc, które asystent właśnie zaproponował.
 *
 * - `search_activities`: pierwsze pozycje z udanego wyszukiwania (`topChoices`, a bez nich `items`).
 * - `show_on_map`: miejsce, które asystent chce pokazać na mapie.
 *
 * @param {string} name nazwa narzędzia
 * @param {unknown} input argumenty od asystenta
 * @param {unknown} reply odpowiedź narzędzia (JSON jako tekst)
 * @returns {{ kind: 'search' | 'focus', ids: string[] } | { kind: 'plan' } | null}
 */
export function proposalFromTool(name, input, reply) {
  const data = parseReply(reply);
  if (!data) return null;
  if (name === 'search_activities') {
    if (data.status !== 'ok') return null;
    const list = Array.isArray(data.topChoices) && data.topChoices.length > 0 ? data.topChoices : data.items;
    const ids = Array.isArray(list) ? list.map((item) => item?.id).filter(isId) : [];
    return { kind: 'search', ids: [...new Set(ids)].slice(0, MAX_PROPOSALS) };
  }
  if (name === 'show_on_map') {
    const id = input && typeof input === 'object' ? input.id : null;
    const isShown = data.status === 'ok' || data.status === 'needs_confirmation';
    return isShown && isId(id) ? { kind: 'focus', ids: [id] } : null;
  }
  if (name === 'build_day_plan' && data.status === 'ok') return { kind: 'plan' };
  return null;
}

/**
 * Zamienia identyfikatory na rekordy z wyników API. Nieznane identyfikatory pomija.
 *
 * @param {string[]} ids
 * @param {import('./facts.js').Activity[]} items
 * @returns {import('./facts.js').Activity[]}
 */
export function pickActivities(ids, items) {
  const byId = new Map(items.map((item) => [item.id, item]));
  return [...new Set(ids)].map((id) => byId.get(id)).filter(Boolean);
}

/**
 * Nowa lista propozycji w panelu. Wyszukiwanie zastępuje poprzednie propozycje, a wskazanie
 * miejsca na mapie dokłada je na początek (bez powtórzeń). Odrzucone zostają odrzucone.
 *
 * @param {string[]} current
 * @param {{ kind: 'search' | 'focus', ids: string[] }} proposal
 * @param {Set<string>} [rejected]
 * @returns {string[]}
 */
export function nextProposals(current, { kind, ids }, rejected = new Set()) {
  const next = kind === 'search' ? ids : [...ids, ...current.filter((id) => !ids.includes(id))];
  return next.filter((id) => !rejected.has(id)).slice(0, MAX_PROPOSALS);
}
