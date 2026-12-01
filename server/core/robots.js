/**
 * Parser robots.txt według RFC 9309. Zasady:
 * - kolejne linie `User-agent` tworzą jedną grupę; inne nieznane linie jej nie przerywają;
 * - grupa dla naszego programu zastępuje grupę `*`; kilka pasujących grup łączymy;
 * - wygrywa najdłuższa pasująca reguła, a przy równej długości `Allow`;
 * - `*` oznacza dowolny ciąg, a `$` na końcu wzorca koniec adresu.
 */

/**
 * @typedef {{ allow: boolean, pattern: string }} RobotsRule
 * @typedef {{ agents: string[], rules: RobotsRule[], crawlDelay: number | null }} RobotsGroup
 */

/** @param {string} text @returns {RobotsGroup[]} */
export function parseRobots(text) {
  const groups = [];
  let group = null;
  let collectingAgents = false;

  for (const rawLine of text.replace(/^\p{Cf}/u, '').split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      if (!collectingAgents) {
        group = { agents: [], rules: [], crawlDelay: null };
        groups.push(group);
        collectingAgents = true;
      }
      group.agents.push(productToken(value));
    } else if (key === 'allow' || key === 'disallow') {
      collectingAgents = false;
      const rule = group && makeRule(key === 'allow', value);
      if (rule) group.rules.push(rule);
    } else if (key === 'crawl-delay' && group && /^\d+(\.\d+)?$/.test(value)) {
      group.crawlDelay = Math.max(group.crawlDelay ?? 0, Number(value));
    }
  }
  return groups;
}

function productToken(value) {
  return value === '*' ? '*' : (/^[a-z_-]+/i.exec(value)?.[0] ?? '').toLowerCase();
}

function makeRule(allow, value) {
  if (!value) return null;
  if (/^[/*]/.test(value)) return { allow, pattern: normalizePath(value) };
  // Wzorzec bez ukośnika jest błędny: zakaz i tak respektujemy, a zgodę pomijamy.
  return allow ? null : { allow, pattern: normalizePath(`/${value}`) };
}

/**
 * Wybiera reguły dla naszego programu.
 * @param {RobotsGroup[]} groups
 * @param {string} userAgent np. `HackathonCityGuide/0.1`
 * @returns {{ isAllowed: (path: string) => boolean, crawlDelay: number | null }}
 *   `path` to ścieżka razem z zapytaniem, `crawlDelay` jest w sekundach
 */
export function robotsFor(groups, userAgent) {
  const token = productToken(userAgent);
  const own = groups.filter((group) => group.agents.includes(token));
  const selected = own.length > 0 ? own : groups.filter((group) => group.agents.includes('*'));
  const rules = selected.flatMap((group) => group.rules);
  const delays = selected.map((group) => group.crawlDelay).filter((delay) => delay !== null);

  return {
    crawlDelay: delays.length > 0 ? Math.max(...delays) : null,
    isAllowed(path) {
      const target = normalizePath(path);
      if (target === '/robots.txt') return true;
      let best = null;
      for (const rule of rules) {
        if (!matchesPattern(target, rule.pattern)) continue;
        const longer = !best || rule.pattern.length > best.pattern.length;
        const tieWonByAllow = best?.pattern.length === rule.pattern.length && rule.allow;
        if (longer || tieWonByAllow) best = rule;
      }
      return best?.allow ?? true;
    },
  };
}

/** Sprowadza zapis procentowy do jednej postaci, żeby `/%7Ea` i `/~a` były tym samym. */
function normalizePath(path) {
  return path
    .replace(/[^!-~]+/g, (text) => encodeURIComponent(text.toWellFormed()))
    .replace(/%[0-9a-f]{2}/gi, (code) => {
      const char = String.fromCharCode(Number.parseInt(code.slice(1), 16));
      return /[A-Za-z0-9\-._~]/.test(char) ? char : code.toUpperCase();
    });
}

/** Dopasowanie bez wyrażeń regularnych, więc wrogi wzorzec nie zablokuje procesu. */
function matchesPattern(target, pattern) {
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  const first = parts.shift();
  if (!target.startsWith(first)) return false;
  if (parts.length === 0) return !anchored || target.length === first.length;

  const last = anchored ? parts.pop() : null;
  let position = first.length;
  for (const part of parts) {
    const index = target.indexOf(part, position);
    if (index === -1) return false;
    position = index + part.length;
  }
  return last === null || (target.length - last.length >= position && target.endsWith(last));
}
