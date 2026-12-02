/**
 * Przepływ nowego użytkownika:
 * 1. Lokalnie (`localhost` / `127.0.0.1`, bez `?keepProfile=1`) czyści zapisany stan,
 *    aby każde odświeżenie imitowało całkowicie nowego użytkownika.
 * 2. Modal powitalny: „Chcesz pogadać czy popisać?” (tryb głosowy albo tekstowy).
 * 3. Wywiad profilowy z 3 pytań (imię → wiek → co lubisz robić), aktualizujący profil
 *    po każdej odpowiedzi. Od 60 lat po wieku pada jeszcze pytanie o tryb uproszczony.
 * 4. Dopiero po wywiadzie pytanie „Co chcesz dzisiaj robić?” i przejście do propozycji wydarzeń.
 */
import { t } from './i18n.js';
import { ageGroupForAge, EMPTY_PROFILE, INTERESTS } from './profile.js';
import { state } from './state.js';
import { clearUserData, saveProfile } from './userData.js';

const SESSION_KEY = 'sledz-gdansk.session';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const MAX_NAME_LENGTH = 60;
const MAX_OTHER_INTEREST = 80;

const INTEREST_KEYWORDS = [
  ['muzyka', /\b(muzyk\w*|koncert\w*|filharmoni\w*|jazz\w*|spiew\w*|ch[oó]r\w*|music|concert\w*|музик\w*|концерт\w*)\b/i],
  ['teatr', /\b(teatr\w*|spektakl\w*|przedstawieni\w*|kabaret\w*|opera\w*|balet\w*|theat\w*|play|театр\w*|вистав\w*)\b/i],
  ['film', /\b(film\w*|kin[oa]\w*|seans\w*|cinema|movie\w*|кіно\w*|фільм\w*)\b/i],
  ['wystawa', /\b(wystaw\w*|sztuk\w*|galeri\w*|muze\w*|malarst\w*|fotografi\w*|art|exhibit\w*|museum\w*|мистецтв\w*|виставк\w*|музе\w*)\b/i],
  ['warsztaty', /\b(warsztat\w*|kurs\w*|szkoleni\w*|nauk[ae]\w* robieni\w*|workshop\w*|майстер\w*)\b/i],
  ['rekodzielo', /\b(rekodziel\w*|ceramik\w*|szyci\w*|dziergan\w*|malowani\w*|rysunk\w*|craft\w*|handmade|рукоділл\w*)\b/i],
  ['sport_ruch', /\b(sport\w*|ruch\w*|rower\w*|biegan\w*|jog[ai]\w*|plywan\w*|basen\w*|silowni\w*|fitness\w*|tanc\w*|cycling|yoga|running|спорт\w*|йог\w*)\b/i],
  ['spotkania', /\b(spotkani\w*|rozmow\w*|klub\w* dyskus\w*|planszowk\w*|gry|kaw[ae]\w*|ludzi\w*|meetup\w*|board ?games|зустріч\w*)\b/i],
  ['rodzina_dzieci', /\b(rodzin\w*|dziec\w*|wnuk\w*|famil\w*|kids|children|сім.?[їя]|діт\w*)\b/i],
  ['wyklad_nauka', /\b(wyklad\w*|nauk\w*|histori\w*|prelekcj\w*|ksiazk\w*|literatur\w*|bibliote\w*|czytani\w*|lecture\w*|science|book\w*|лекці\w*|наук\w*|книг\w*)\b/i],
  ['impreza', /\b(imprez\w*|koncert\w* klub\w*|dyskotek\w*|pub\w*|bar(?:y|ow|ze|ach|em|u)?|wieczor\w* towarzys\w*|party|nightlife|вечірк\w*)\b/i],
  ['miasto_spacer', /\b(spacer\w*|zwiedzani\w*|miasto|plaz\w*|park\w*|przyrod\w*|morz\w*|walk\w*|sightseeing|nature|прогулянк\w*|екскурсі\w*)\b/i],
];

const NAME_PREFIX_RE = /^(?:cze[sś][cć]|hej|dzie[nń] dobry|witam|hi|hello|привіт)[,!.\s]+/i;
const NAME_INTRO_RE = /^(?:nazywam si[eę]|mam na imi[eę]|jestem|m[oó]w do mnie|m[oó]w mi|nazywaj mnie|zwracaj si[eę] do mnie|mo[zż]esz m[oó]wi[cć] do mnie|mo[zż]esz mi m[oó]wi[cć]|mo[zż]esz zwraca[cć] si[eę] do mnie|moje imi[eę] to|my name is|call me|i am|i'm|мене звати|я)\s+/i;
const EXPLICIT_NAME_RE = /\b(?:nazywam si[eę]|mam na imi[eę]|m[oó]w do mnie|m[oó]w mi|nazywaj mnie|zwracaj si[eę] do mnie|mo[zż]esz m[oó]wi[cć] do mnie|mo[zż]esz mi m[oó]wi[cć]|moje imi[eę] to|my name is|call me|мене звати)\s+([^\d,.;!?]{2,40})/i;
const NOT_A_NAME_RE = /\b(ruszam|startuj[eę]|gdansk\w*|wrzeszcz\w*|oliw\w*|srodmiesc\w*|godzin\w*|czasu|wolnego|szukam|chc[eę]|poprosz[eę]|wydarzeni\w*|plan|dzis|jutro|jutr\w*|gdzie|czemu|dlaczego|zmie[nń]|wiek)\b|\d/i;
const AGE_CONTEXT_RE = /\b(?:wiek\w*|lat[a]?|rok|roku|mam|sko[nń]czy[lł][ae]?m|years?\s*old|age|рок[іи]в?)\b/i;
const NON_AGE_NUMBER_RE = /\b\d{1,2}:\d{2}\b|\b\d{1,3}\s*(?:h|godz\w*|min\w*|z[lł]|pln|km|m)\b/i;

const PL_UNITS = {
  zero: 0, jeden: 1, jedna: 1, dwa: 2, dwie: 2, trzy: 3, cztery: 4, piec: 5, szesc: 6, siedem: 7, osiem: 8, dziewiec: 9,
  dziesiec: 10, jedenascie: 11, dwanascie: 12, trzynascie: 13, czternascie: 14, pietnascie: 15, szesnascie: 16,
  siedemnascie: 17, osiemnascie: 18, dziewietnascie: 19,
};
const PL_TENS = {
  dwadziescia: 20, trzydziesci: 30, czterdziesci: 40, piecdziesiat: 50,
  szescdziesiat: 60, siedemdziesiat: 70, osiemdziesiat: 80, dziewiecdziesiat: 90, sto: 100,
};
const OFF_TOPIC_RE = /\b(przepis\w*|kebab\w*|ugotow\w*|gotowani\w* w domu|upiec\w*|ciasto|zup[ae]\w*|zadani[ae] domow\w*|wypracowani\w*|kod w python|napisz program|recipe\w*|homework|рецепт\w*|домашн[єя] завдан\w*)\b/i;
const INTEREST_FILLER_RE = /^(?:(?:bardzo|ch[eę]tnie|najbardziej|lubi[eę]|uwielbiam|interesuj[eę]\s+(?:si[eę]|mnie)|chodzi[cć]\s+na|gra[cć]\s+w|i\s+like|i\s+love|i\s+enjoy|я\s+люблю|мені\s+подобається)\s+)+/i;

function foldAscii(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0141\u0142]/g, 'l');
}

const UNSURE = /\b(nie wiem|nie jestem pew\w*|moze|не знаю|можливо|don.?t know|not sure|maybe)\b/u;
const YES = /(^|[^\p{L}])(tak|jasne|pewnie|chetnie|poprosze|oczywiscie|wlacz\w*|prosze|так|звичайно|увімкн\w*|yes|yeah|sure|please|turn it on)([^\p{L}]|$)/u;
const NO = /(^|[^\p{L}])(nie|niepotrzebn\w*|ні|не треба|no|nope|not needed)([^\p{L}]|$)/u;

/**
 * Odpowiedź „tak” albo „nie” na pytanie o tryb uproszczony (PL, UK, EN).
 * @param {string} text
 * @returns {boolean | null} `null`, gdy odpowiedź jest niejasna albo zawiera oba słowa
 */
export function parseYesNo(text) {
  const clean = foldAscii(text).toLowerCase().trim();
  if (!clean || UNSURE.test(clean)) return null;
  const yes = YES.test(clean);
  const no = NO.test(clean);
  return yes === no ? null : yes;
}

const MIN_TITLE_MATCH = 6;

/**
 * Który punkt omawiano w rozmowie, gdy propozycja mapy nie wskazuje konkretnego. Szukamy od
 * najnowszej wypowiedzi: pierwsza, w której pada tytuł (albo jego pierwszy człon przed „ | ”)
 * dokładnie jednej pozycji z wyników, rozstrzyga. Wypowiedź z kilkoma tytułami (np. lista
 * propozycji) niczego nie przesądza, więc szukamy dalej wstecz.
 * @param {{ role: string, text: string }[]} messages od najstarszej
 * @param {{ id: string, title: string | null }[]} items wyniki widoczne na mapie
 * @returns {string | null} id pozycji albo `null`, gdy nie da się jej jednoznacznie wskazać
 */
export function findDiscussedActivity(messages, items) {
  const norm = (value) => foldAscii(value).toLowerCase().replace(/\s+/g, ' ').trim();
  const names = items
    .filter(({ id, title }) => id && typeof title === 'string')
    .map(({ id, title }) => {
      const full = norm(title);
      const short = norm(title.split(/ [|–] /)[0]);
      return { id, keys: [...new Set([full, short])].filter((key) => key.length >= MIN_TITLE_MATCH) };
    })
    .filter(({ keys }) => keys.length > 0);
  for (const { text } of [...messages].reverse()) {
    const said = norm(text);
    const found = names.filter(({ keys }) => keys.some((key) => said.includes(key)));
    if (found.length === 1) return found[0].id;
    if (found.length > 1) return null;
  }
  return null;
}

/** Wykrywa wątki poboczne spoza celu aplikacji (np. przepisy kulinarne, przepis na kebaba, zadania domowe). */
export function isOffTopicRequest(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return false;
  return OFF_TOPIC_RE.test(foldAscii(raw)) || OFF_TOPIC_RE.test(raw);
}

/**
 * Czy aplikacja działa w lokalnym trybie testowym nowego użytkownika.
 * Włączone domyślnie na `localhost` i `127.0.0.1`; można wyłączyć parametrem `?keepProfile=1`.
 * @param {Location | { hostname?: string, search?: string } | null | undefined} [loc]
 * @returns {boolean}
 */
export function isLocalTestHost(loc = globalThis.location) {
  if (!loc || !LOCAL_HOSTS.has(loc.hostname)) return false;
  try {
    const params = new URLSearchParams(loc.search ?? '');
    if (params.get('keepProfile') === '1') return false;
  } catch {
    // Brak poprawnego query string nie wyłącza trybu lokalnego.
  }
  return true;
}

/**
 * Resetuje profil, znajomych, kalendarz i zapis sesji, żeby odświeżenie zaczynało od nowego użytkownika.
 */
export function resetNewUserState({ clearUser = clearUserData, session = globalThis.sessionStorage } = {}) {
  clearUser();
  try {
    session?.removeItem?.(SESSION_KEY);
  } catch {
    // Zablokowana pamięć sesji nie blokuje startu.
  }
}

/** Wyciąga imię z jawnej frazy typu „Mów do mnie ziomek”, „Nazywam się Kasia”. */
function extractExplicitName(text) {
  const raw = String(text ?? '').trim();
  if (!raw || raw.includes('?') || isOffTopicRequest(raw)) return '';
  // Odrzucamy zdania pytające/reklamacyjne typu „czemu dałeś mów do mnie ziomek”.
  if (/\b(?:gdzie|czemu|dlaczego|dlaczegos|nie dales|nie dałeś)\b/i.test(foldAscii(raw))) return '';
  const match = EXPLICIT_NAME_RE.exec(raw);
  if (!match) return '';
  const candidate = match[1].replace(/^[„"'\s]+|[.,!?;:"'”\s]+$/g, '').trim();
  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 2) return '';
  return candidate.slice(0, MAX_NAME_LENGTH);
}

/** Wyciąga imię lub formę zwracania się z odpowiedzi użytkownika (odrzuca zdania o trasie/czasie). */
export function extractPreferredName(text) {
  const explicit = extractExplicitName(text);
  if (explicit) return explicit;
  const raw = String(text ?? '').trim();
  if (!raw || raw.includes('?') || isOffTopicRequest(raw) || NOT_A_NAME_RE.test(foldAscii(raw))) return '';
  let clean = raw.replace(NAME_PREFIX_RE, '').replace(NAME_INTRO_RE, '').trim();
  clean = clean.replace(/^[„"'\s]+|[.,!?;:"'”\s]+$/g, '').trim();
  if (!clean) return '';
  const words = clean.split(/\s+/);
  if (words.length > 2) return '';
  return clean.slice(0, MAX_NAME_LENGTH);
}

/** Rozpoznaje polskie liczebniki słowne 0..119 (np. „dwadzieścia pięć”). */
function extractPolishWordAge(text) {
  const words = foldAscii(text).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i += 1) {
    const tens = PL_TENS[words[i]];
    if (tens !== undefined) {
      const nextUnit = PL_UNITS[words[i + 1]];
      const total = nextUnit !== undefined && nextUnit < 10 ? tens + nextUnit : tens;
      if (total >= 0 && total <= 120) return total;
    }
    const unit = PL_UNITS[words[i]];
    if (unit !== undefined) return unit;
  }
  return null;
}

/** Wyciąga liczbę lat (0..120) z odpowiedzi użytkownika (cyfry oraz polskie liczebniki słowne). */
export function extractAgeYears(text, { requireContext = false } = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const isBareNumber = /^\d{1,3}[.!\s]*$/.test(raw);
  const hasContext = isBareNumber || AGE_CONTEXT_RE.test(foldAscii(raw)) || AGE_CONTEXT_RE.test(raw);
  if (requireContext && !hasContext) return null;

  const withoutNonAge = raw.replace(new RegExp(NON_AGE_NUMBER_RE.source, 'gi'), ' ');
  const match = /\b(\d{1,3})\b/.exec(withoutNonAge);
  if (match) {
    const age = Number(match[1]);
    if (Number.isInteger(age) && age >= 0 && age <= 120) return age;
  }
  if (hasContext || !requireContext) {
    return extractPolishWordAge(raw);
  }
  return null;
}

/** Wyciąga czystą, zwięzłą esencję z odpowiedzi spoza znanych kategorii (bez całych zdań i pytań). */
function extractOtherInterestEssence(text) {
  const clean = String(text ?? '')
    .replace(INTEREST_FILLER_RE, '')
    .replace(/^[„"'\s]+|[.,!?;:"'”\s]+$/g, '')
    .trim();
  if (!clean || clean.includes('?')) return [];
  const parts = clean
    .split(/\s*(?:,|;| oraz | i | and | та )\s*/i)
    .map((part) => part.replace(INTEREST_FILLER_RE, '').replace(/^[„"'\s]+|[.,!?;:"'”\s]+$/g, '').trim())
    .filter((part) => part.length >= 2 && part.length <= MAX_OTHER_INTEREST && !isOffTopicRequest(part));
  return [...new Set(parts)].slice(0, 4);
}

/**
 * Dopasowuje znane kategorie zainteresowań oraz zwięzłą esencję własnych zainteresowań.
 * Wątki poboczne (np. przepis na kebaba) nigdy nie trafiają do profilu.
 * @param {string} text
 * @param {string[]} [extraInterests] kategorie rozpoznane przez `/api/parse`
 * @returns {{ interests: string[], otherInterests: string[] }}
 */
export function extractInterestsFromAnswer(text, extraInterests = []) {
  const raw = String(text ?? '').trim();
  if (!raw || isOffTopicRequest(raw)) return { interests: [], otherInterests: [] };
  const folded = foldAscii(raw);
  const found = new Set(extraInterests.filter((item) => INTERESTS.includes(item)));
  for (const [id, pattern] of INTEREST_KEYWORDS) {
    if (pattern.test(folded) || pattern.test(raw)) found.add(id);
  }
  const interests = INTERESTS.filter((id) => found.has(id));
  const otherInterests = interests.length === 0 ? extractOtherInterestEssence(raw) : [];
  return { interests, otherInterests };
}

/**
 * Wyciąga czystą esencję profilu (wiek, znane kategorie zainteresowań, imię) z wypowiedzi
 * w trybie głosowym ElevenLabs, niezależnie od kolejności pytań agenta.
 * Nigdy nie wrzuca luźnych zdań ani wątków pobocznych (np. przepis na kebaba) do profilu.
 */
export function extractProfilePatchFromUtterance(text, currentProfile = EMPTY_PROFILE, extraInterests = []) {
  const raw = String(text ?? '').trim();
  if (!raw || isOffTopicRequest(raw)) return { patch: null, ageYears: null };
  const patch = {};
  let ageYears = null;

  const years = extractAgeYears(raw, { requireContext: true });
  const ageGroup = years === null ? null : ageGroupForAge(years);
  if (ageGroup) {
    ageYears = years;
    patch.ageGroup = ageGroup;
  }

  const explicitName = extractExplicitName(raw);
  if (explicitName) {
    patch.preferredName = explicitName;
  }

  const extracted = extractInterestsFromAnswer(raw, extraInterests);
  if (extracted.interests.length > 0) {
    patch.interests = [...new Set([...(currentProfile?.interests ?? []), ...extracted.interests])];
  }

  if (!patch.preferredName && !currentProfile?.preferredName && ageYears === null && extracted.interests.length === 0) {
    const name = extractPreferredName(raw);
    if (name) patch.preferredName = name;
  }

  return { patch: Object.keys(patch).length > 0 ? patch : null, ageYears };
}

/**
 * Wyznacza profil tonu i sposobu mówienia agenta na podstawie wieku z profilu:
 * - osoby młode (≤ 30 lat / młodzież): swobodny, naturalny, luźny ton,
 * - osoby starsze (60+ / seniorzy): pełen szacunku, spokojny, uprzejmy, wyważony ton i pełne brzmienie,
 * - pozostali dorośli: naturalny, przyjazny, uprzejmy ton.
 * @param {string | null | undefined} ageGroup
 * @param {number | null | undefined} [ageYears]
 * @returns {{ style: 'young' | 'senior' | 'adult', directive: string }}
 */
export function toneProfileForUser(ageGroup, ageYears = null) {
  if (ageGroup === 'seniorzy' || (typeof ageYears === 'number' && ageYears >= 60)) {
    return {
      style: 'senior',
      directive: 'user_tone: senior (60+). Speak with full respect, calm, warm and polite phrasing (use respectful form), unhurried pacing and fuller, clear, steady voice tone.',
    };
  }
  if (ageGroup === 'młodzież' || ageGroup === 'dzieci' || (typeof ageYears === 'number' && ageYears <= 30)) {
    return {
      style: 'young',
      directive: 'user_tone: young (~18-30). Use a relaxed, friendly, natural and casual tone, concise and upbeat while keeping facts strictly accurate.',
    };
  }
  return {
    style: 'adult',
    directive: 'user_tone: adult. Use a friendly, clear, natural and polite tone.',
  };
}

/**
 * Rozpoznaje listę propozycji/punktów w odpowiedzi agenta (wieloliniowe lub „1) ...; 2) ...; 3) ...”),
 * aby czat mógł wyświetlić je jako przejrzystą listę wypunktowaną bez użycia innerHTML.
 * @param {string} text
 * @returns {{ lead: string, items: string[], tail: string } | null}
 */
export function splitStructuredReply(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;

  // Wariant 1: osobne linie zaczynające się od „1.”, „1)”, „•” lub „- ”
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const bulletRe = /^(?:(?:\d+[.)])|[•–—-])\s+(.+)$/;
  const bulletIndices = lines.reduce((acc, line, index) => (bulletRe.test(line) ? [...acc, index] : acc), []);
  if (bulletIndices.length >= 2) {
    const first = bulletIndices[0];
    const last = bulletIndices.at(-1);
    const lead = lines.slice(0, first).join(' ').trim();
    const items = lines.slice(first, last + 1).map((line) => {
      const match = bulletRe.exec(line);
      return (match ? match[1] : line).trim();
    }).filter(Boolean);
    const tail = lines.slice(last + 1).join(' ').trim();
    if (items.length >= 2) return { lead, items, tail };
  }

  // Wariant 2: jednoliniowa numeracja w zdaniu, np. „Mam trzy propozycje: 1) Kino...; 2) Teatr...; 3) Wystawa... Którą wybierasz?”
  const inlineStart = /(?:^|\s)1[.)]\s+/.exec(raw);
  if (inlineStart && /\s2[.)]\s+/.test(raw)) {
    const lead = raw.slice(0, inlineStart.index).trim();
    const rest = raw.slice(inlineStart.index).trim();
    const chunks = rest.split(/(?:^|\s)\d+[.)]\s+/).map((part) => part.trim()).filter(Boolean);
    if (chunks.length >= 2) {
      let tail = '';
      const items = chunks.map((chunk, idx) => {
        const cleaned = chunk.replace(/[;]\s*$/, '').trim();
        if (idx === chunks.length - 1) {
          const splitTail = /^(.+?[.!])\s+([^.!?\n]+\?)$/.exec(cleaned);
          if (splitTail) {
            tail = splitTail[2].trim();
            return splitTail[1].trim();
          }
        }
        return cleaned;
      }).filter(Boolean);
      if (items.length >= 2) return { lead, items, tail };
    }
  }

  return null;
}

/**
 * Maszyna stanów wdrożenia nowego użytkownika:
 * `choice` (modal) → `name` (Pytanie 1) → `age` (Pytanie 2) → [`simple`, tylko od 60 lat] → `interests` (Pytanie 3)
 * → `today` („Co chcesz dzisiaj robić?”) → `done`.
 *
 * @param {{
 *   getProfile?: () => import('./profile.js').Profile,
 *   persistProfile?: (profile: import('./profile.js').Profile) => boolean,
 *   translateFn?: typeof t,
 *   initialComplete?: boolean,
 * }} [options]
 */
export function createOnboardingFlow({
  getProfile = () => state.profile,
  persistProfile = saveProfile,
  translateFn = t,
  initialComplete = Boolean(getProfile()?.setupComplete),
} = {}) {
  /** @type {'choice' | 'name' | 'age' | 'simple' | 'interests' | 'today' | 'done'} */
  let step = initialComplete ? 'done' : 'choice';
  /** @type {'voice' | 'text' | null} */
  let mode = null;
  /** @type {number | null} */
  let ageYears = null;
  /** @type {{ role: 'user' | 'agent', text: string }[]} */
  let messages = [];

  const snapshot = () => ({
    step,
    mode,
    ageYears,
    name: getProfile()?.preferredName ?? '',
    messages: [...messages],
    active: step !== 'done',
    needsChoice: step === 'choice',
    interviewDone: step === 'today' || step === 'done',
  });

  function push(role, text) {
    const clean = String(text ?? '').trim();
    if (!clean) return;
    messages = [...messages, { role, text: clean }];
  }

  /** Wybór z modala powitalnego: „Pogadać” (`voice`) albo „Popisać” (`text`). */
  function chooseMode(selected) {
    if (selected !== 'voice' && selected !== 'text') return snapshot();
    mode = selected;
    if (step === 'choice') {
      step = 'name';
      push('agent', translateFn('ai.onboarding.q1'));
    }
    return snapshot();
  }

  function currentQuestionText() {
    if (step === 'name') return translateFn('ai.onboarding.q1');
    if (step === 'age') return translateFn('ai.onboarding.q2', { name: getProfile()?.preferredName ?? '' });
    if (step === 'simple') return translateFn('ai.onboarding.simpleQuestion');
    if (step === 'interests') return translateFn('ai.onboarding.q3');
    if (step === 'today') return translateFn('ai.onboarding.q4');
    return '';
  }

  /**
   * Przetwarza kolejną odpowiedź użytkownika w wywiadzie i od razu zapisuje czystą esencję w profilu.
   * @param {string} text
   * @param {string[]} [parsedInterests]
   */
  function submitAnswer(text, parsedInterests = []) {
    const clean = String(text ?? '').trim();
    if (!clean || step === 'choice' || step === 'done') {
      return { state: snapshot(), handoff: false, reply: '' };
    }
    push('user', clean);

    if (isOffTopicRequest(clean)) {
      const prompt = currentQuestionText();
      const reply = prompt ? `${translateFn('ai.onboarding.offTopic')} ${prompt}` : translateFn('ai.onboarding.offTopic');
      push('agent', reply);
      return { state: snapshot(), handoff: false, reply };
    }

    if (step === 'name') {
      const preferredName = extractPreferredName(clean);
      if (!preferredName) {
        const reply = translateFn('ai.onboarding.nameRetry');
        push('agent', reply);
        return { state: snapshot(), handoff: false, reply };
      }
      persistProfile({ ...EMPTY_PROFILE, ...getProfile(), preferredName });
      // Wiek podaje się raz, więc gdy już jest w profilu, nie pytamy o niego ponownie.
      const hasAge = Boolean(getProfile()?.ageGroup);
      step = hasAge ? 'interests' : 'age';
      const reply = hasAge ? translateFn('ai.onboarding.q3') : translateFn('ai.onboarding.q2', { name: preferredName });
      push('agent', reply);
      return { state: snapshot(), handoff: false, reply };
    }

    if (step === 'age') {
      const years = extractAgeYears(clean);
      const ageGroup = years === null ? null : ageGroupForAge(years);
      if (!ageGroup) {
        const reply = translateFn('ai.onboarding.ageRetry');
        push('agent', reply);
        return { state: snapshot(), handoff: false, reply };
      }
      ageYears = years;
      persistProfile({ ...EMPTY_PROFILE, ...getProfile(), ageGroup });
      // Od 60 lat pytamy, czy włączyć tryb uproszczony (większy tekst, mniej opcji).
      step = ageGroup === 'seniorzy' ? 'simple' : 'interests';
      const reply = translateFn(step === 'simple' ? 'ai.onboarding.simpleQuestion' : 'ai.onboarding.q3');
      push('agent', reply);
      return { state: snapshot(), handoff: false, reply };
    }

    if (step === 'simple') {
      const answer = parseYesNo(clean);
      if (answer === null) {
        const reply = translateFn('ai.onboarding.simpleRetry');
        push('agent', reply);
        return { state: snapshot(), handoff: false, reply };
      }
      if (answer) persistProfile({ ...EMPTY_PROFILE, ...getProfile(), simpleMode: true });
      step = 'interests';
      const question = translateFn('ai.onboarding.q3');
      const reply = answer ? `${translateFn('ai.onboarding.simpleOn')} ${question}` : question;
      push('agent', reply);
      return { state: snapshot(), handoff: false, reply };
    }

    if (step === 'interests') {
      const current = getProfile() ?? EMPTY_PROFILE;
      const extracted = extractInterestsFromAnswer(clean, parsedInterests);
      const interests = [...new Set([...(current.interests ?? []), ...extracted.interests])];
      const otherInterests = [...new Set([...(current.otherInterests ?? []), ...extracted.otherInterests])];
      persistProfile({
        ...EMPTY_PROFILE,
        ...current,
        interests,
        otherInterests,
        setupComplete: current.ageGroup !== null,
      });
      step = 'today';
      const reply = translateFn('ai.onboarding.q4');
      push('agent', reply);
      return { state: snapshot(), handoff: false, reply };
    }

    // Krok `today` („Co chcesz dzisiaj robić?”): dopiero teraz przechodzimy do propozycji wydarzeń.
    step = 'done';
    return { state: snapshot(), handoff: true, reply: '' };
  }

  return {
    getState: snapshot,
    chooseMode,
    submitAnswer,
    setAgeYears(years) {
      if (typeof years === 'number') ageYears = years;
    },
    appendAgentReply(text) {
      push('agent', text);
      return snapshot();
    },
    appendUserMessage(text) {
      push('user', text);
      return snapshot();
    },
  };
}
