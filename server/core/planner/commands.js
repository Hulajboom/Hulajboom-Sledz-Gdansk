import { fold } from '../text.js';

/** @typedef {'closer' | 'noEvening' | 'cheaper' | 'indoor' | 'longer' | 'shorter' | 'swap'} Command */

/**
 * Wzorce według ważności: przy tym samym początku wygrywa wcześniejszy. `~` to dowolna końcówka
 * słowa, a `@` oznacza, że zaraz potem kończy się zdanie składowe („nie wieczorem”, ale nie
 * „nie chcę wieczorem siedzieć w domu”). `ignored` wyłapuje podobne zwroty o innym znaczeniu.
 */
const PATTERNS = {
  noEvening: {
    pl: `bez (?:tego )?wiecz(?:oru|ora|orów)
      | bez wieczorn~ (?:atrakcj~|wydarz~|punkt~|zajęć|koncert~|częśc~)
      | nie (?:(?:chcę|chcemy|mogę|możemy|w|na|już) ){0,3}wiecz(?:ór|orem)@
      | nie mam(?:y)? (?:czasu wieczorem|wieczorem czasu)@
      | wieczór (?:(?:mi|nam) )?odpad~ | odpad~ (?:(?:mi|nam) )?wieczór`,
    en: `(?:no|without) (?:(?:the|an|any|more) )?evenings? | (?:skip|drop|remove) the evening
      | not (?:(?:in|during|the|this) ){0,3}evenings?@
      | (?:cant|cannot) (?:(?:do|make|come|in|the|this) ){0,4}evenings?@`,
    uk: `без (?:цього )?вечор(?:а|ів) | без вечірн~ (?:заход~|поді~|концерт~)
      | не (?:(?:хочу|хочемо|можу|можемо|у|в) ){0,2}(?:ввечері|увечері|вечорі|вечором)@`,
  },
  ignored: {
    pl: `(?:dłużs~|dłużej) (?:dojści~|spacer~|tras~|drog~|przejazd~|chodzi~|iść)
      | w środku (?:dnia|tygodnia|planu|nocy|miasta)`,
    en: '(?:longer|more) (?:walk~|route~|distance~|trip~|way) | inside (?:the )?city',
    uk: '(?:довш~|довше) (?:шлях~|дорог~|маршрут~|прогулянк~|йти|ходити)',
  },
  closer: {
    pl: `(?:naj)?bliżej | bliższ~ | (?:za|zbyt) daleko
      | (?:krótsz~|(?:za|zbyt) dług~) (?:dojści~|spacer~|tras~|drog~|przejazd~)
      | (?:dojści~|spacer~|tras~|drog~|przejazd~) (?:(?:jest|są) )?(?:krótsz~|(?:za|zbyt) dług~)`,
    en: `closer | nearer | nearby | too far(?: away)? | shorter (?:walk~|route~|distance~|trip~|way)
      | (?:walk~|route~|distance~|trip~|way) (?:(?:is|are) )?too long`,
    uk: `(?:по|най)?ближч~ | (?:надто|занадто|дуже) далеко | задалеко
      | (?:коротш~|(?:надто|занадто) довг~) (?:шлях~|дорог~|маршрут~|прогулянк~)
      | (?:шлях~|дорог~|маршрут~|прогулянк~) (?:надто|занадто) довг~`,
  },
  cheaper: {
    pl: '(?:naj)?taniej | (?:naj)?tańsz~ | (?:za|zbyt) drog~',
    en: 'cheaper | cheapest | less expensive | too (?:expensive|pricey)',
    uk: '(?:по|най)?дешевш~ | (?:надто|занадто|дуже) дорог~ | задорог~',
  },
  indoor: {
    pl: 'pod dachem | w środku | wewnątrz | (?:w|we) (?:pomieszczeni~|budynk~)',
    en: 'indoors? | inside | under (?:(?:a|the) )?roof',
    uk: '(?:в|у) приміщенн~ | під дахом | всередині | усередині',
  },
  longer: {
    pl: 'dłużej | dłuższ~ | (?:za|zbyt) krótk~ | wydłuż~ | przedłuż~ | więcej czasu',
    en: 'longer | too short | extend~ | more time',
    uk: '(?:по)?довш~ | (?:надто|занадто) коротк~ | закоротк~ | подовж~ | продовж~ | більше часу',
  },
  shorter: {
    pl: 'krócej | krótsz~ | (?:za|zbyt) dług~ | skróć~ | mniej czasu',
    en: 'shorter | shorten~ | too long | less time',
    uk: '(?:по)?коротш~ | (?:надто|занадто) довг~ | задовг~ | скорот~ | менше часу',
  },
  swap: {
    pl: 'zamień~ | zamian~ | wymień~ | podmień~ | zastąp~ | odpad(?:a|ają|ł~|nie|ną) | coś? innego',
    en: 'replac~ | swap~ | substitut~ | something (?:else|different)',
    uk: 'замін~ | поміня~ | відпад~ | відпал~ | щось інше',
  },
};

const MARKERS = {
  negation: `nie | bez | ani | nigdy | zamiast | not | never | without | neither | nor | instead of
    | rather than | dont | doesnt | didnt | isnt | shouldnt | wont | cant | cannot
    | не | без | ні | ані | ніколи | замість`,
  englishNegation: 'no',
  contrast: 'ale | lecz | natomiast | jednak | but | але | проте | однак',
  only: 'tylko | only | just | тільки | лише',
};

/** Początek prośby po przecinku. */
const REQUEST = `(?:(?:to|lepiej|proszę|please|then|краще) )?(?:chcę|chcemy|wolę|poproszę|zrób~|daj~|znajdź~
  | want | i want | id like | make | find | give | хочу | давай~ | зроб~ | знайд~)`;
/** Po przecinku i takim słowie zaprzeczenie trwa dalej („nie taniej, ani bliżej”). */
const CONTINUATION = 'i | oraz | ani | albo | lub | czy | and | or | nor | і | и | та | або | чи | ані';

const START = '(?<![\\p{L}\\p{N}])';
const END = '(?![\\p{L}\\p{N}])';
const CLAUSE_END = '(?= ?(?:$|[.,;:!?]|(?:i|oraz|ale|tylko|prosze|and|but|please|та|і|але|будь)(?: |$)))';

/** Zamienia zapis z `PATTERNS` na wyrażenie regularne. Litery upraszcza tak samo jak w tekście. */
function words(pattern) {
  const source = fold(pattern).replace(/\s+/g, ' ').replace(/ ?\| ?/g, '|').trim();
  return `${START}(?:${source.replaceAll('~', '\\p{L}*').replaceAll('@', CLAUSE_END)})${END}`;
}

/** Jedno wyrażenie znajduje kolejne, niezachodzące na siebie polecenia i znaczniki. */
const TOKENS = new RegExp([
  ...Object.entries(PATTERNS).flatMap(([name, languages]) => Object.entries(languages).map(
    ([language, pattern]) => `(?<${name}_${language}>${words(pattern)})`,
  )),
  ...Object.entries(MARKERS).map(([name, pattern]) => `(?<${name}>${words(pattern)})`),
  '(?<sentenceEnd>[.!?;:])',
  '(?<comma>,)',
].join('|'), 'gu');

const STARTS_WITH_REQUEST = new RegExp(`^ ?${words(REQUEST)}`, 'u');
const STARTS_WITH_CONTINUATION = new RegExp(`^ ?${words(CONTINUATION)}`, 'u');

/**
 * Rozpoznaje polecenia zmiany planu po polsku, angielsku i ukraińsku, także z mowy: bez
 * znaków diakrytycznych i interpunkcji, w różnych odmianach i z grzecznościami.
 *
 * Przy wątpliwościach nic nie robimy, żeby nie zrobić odwrotności polecenia. Zaprzeczenie
 * („nie taniej”, „don't make it cheaper”) obejmuje wszystkie późniejsze polecenia i kończy się:
 * - na końcu zdania albo przed „ale”, „lecz”, „but”, „але” itp.;
 * - przed „tylko”, „only”, „тільки”, ale dopiero po zaprzeczonym poleceniu („nie taniej tylko
 *   bliżej”). „Nie chcę tylko pod dachem” pozostaje więc zaprzeczone;
 * - na przecinku: po samym „nie” („nie, taniej”), po zaprzeczonym poleceniu („nie taniej,
 *   bliżej”, ale nie „…, ani bliżej”) albo przed prośbą („nie podoba mi się, zrób taniej”).
 *
 * Angielskie „no” zaprzecza tylko angielskim poleceniom, bo po polsku „no taniej” to zachęta.
 * „Bez wieczoru” jest osobnym poleceniem, dlatego jego „bez” nie jest zaprzeczeniem.
 *
 * @param {string} text
 * @returns {{ commands: Command[], negated: Command[] }} bez powtórzeń, w kolejności z tekstu.
 *   Polecenie, które występuje też w formie zaprzeczonej, trafia tylko do `negated`
 */
export function parseCommand(text) {
  const normalized = fold(text).replace(/['’ʼ`]/g, '').replace(/\s+/g, ' ').trim();
  const commands = new Set();
  const negated = new Set();
  /** `end`: koniec słowa przeczącego; `used`: czy zaprzeczyło już jakieś polecenie. */
  let negation = null;

  for (const match of normalized.matchAll(TOKENS)) {
    const group = Object.keys(match.groups).find((name) => match.groups[name] !== undefined);
    const [kind, language] = group.split('_');

    if (kind === 'ignored') continue;
    if (kind === 'negation' || kind === 'englishNegation') {
      negation = {
        end: match.index + match[0].length,
        used: negation?.used ?? false,
        englishOnly: kind === 'englishNegation' && (negation?.englishOnly ?? true),
      };
    } else if (kind === 'sentenceEnd' || kind === 'contrast') {
      negation = null;
    } else if (kind === 'only') {
      if (negation?.used) negation = null;
    } else if (kind === 'comma') {
      if (negation && endsNegation(negation, normalized, match.index)) negation = null;
    } else if (negation && (!negation.englishOnly || language === 'en')) {
      negated.add(kind);
      negation.used = true;
    } else {
      commands.add(kind);
    }
  }
  return { commands: [...commands].filter((command) => !negated.has(command)), negated: [...negated] };
}

function endsNegation({ end, used }, text, comma) {
  const rest = text.slice(comma + 1);
  if (STARTS_WITH_CONTINUATION.test(rest)) return false;
  return used || text.slice(end, comma).trim() === '' || STARTS_WITH_REQUEST.test(rest);
}
