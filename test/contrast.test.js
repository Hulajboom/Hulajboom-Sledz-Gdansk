/** Kontrast WCAG 2.2 dla par kolorów używanych w CSS. Wartości pochodzą z tokens.css. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const PUBLIC_DIR = path.resolve(import.meta.dirname, '../public');
const CSS_DIR = path.join(PUBLIC_DIR, 'css');
const TEXT = 4.5;
const GRAPHICS = 3;

const read = (file) => readFileSync(file, 'utf8');
const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const cssFiles = readdirSync(CSS_DIR).filter((name) => name.endsWith('.css'));
const tokensCss = withoutComments(read(path.join(CSS_DIR, 'tokens.css')));
/** Blok motywu ciemnego w tokens.css: te same nazwy tokenów z innymi wartościami. */
const DARK_START = ":root[data-theme='dark'] {";
function blockFrom(css, start) {
  const begin = css.indexOf(start);
  if (begin < 0) return '';
  let depth = 0;
  for (let index = begin + start.length - 1; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    if (css[index] === '}' && --depth === 0) return css.slice(begin, index + 1);
  }
  return '';
}
const darkCss = blockFrom(tokensCss, DARK_START);
const lightCss = tokensCss.replace(darkCss, '');
const hexTokens = (css) => new Map(
  [...css.matchAll(/--([\w-]+):\s*(#[\da-f]{6})\s*;/gi)].map(([, name, value]) => [name, value]),
);
/** Motyw jasny (domyślny); test wartości z SPEC §5 dotyczy tylko jego. */
const tokens = hexTokens(lightCss);
const darkTokens = new Map([...tokens, ...hexTokens(darkCss)]);
const otherCss = cssFiles.filter((name) => name !== 'tokens.css')
  .map((name) => ({ name, css: withoutComments(read(path.join(CSS_DIR, name))) }));

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Najciemniejsze miejsca gradientu i baniek. Reszta tła strony leży między nimi a --bg. */
const GLOWS = ['glow-aqua', 'glow-blue', 'glow-mint', 'bubble'];

/** [opis, kolor na wierzchu, tła, próg] */
const PAIRS = [
  ['tekst główny', 'ink', ['bg', ...GLOWS, 'surface', 'surface-2'], TEXT],
  ['tekst na wybranym elemencie, ostrzeżeniu i zaznaczeniu', 'ink', ['aqua', 'gold'], TEXT],
  ['tekst pomocniczy, „brak danych”, podpowiedzi i placeholder', 'ink-2', ['bg', ...GLOWS, 'surface'], TEXT],
  ['zajęty przycisk', 'ink-2', ['surface-2'], TEXT],
  ['linki i przyciski bez tła, także po najechaniu', 'sea', ['bg', ...GLOWS, 'surface', 'surface-2'], TEXT],
  ['link i przycisk bez tła w chwili kliknięcia', 'sea-strong', ['bg', ...GLOWS, 'surface', 'surface-2'], TEXT],
  ['nazwa i języki', 'ink', ['bg', ...GLOWS, 'surface-2', 'aqua'], TEXT],
  ['numer przystanku na mapie i w planie', 'on-dark', ['sea', 'red'], TEXT],
  ['ikona strony', 'sea', ['bg', ...GLOWS], GRAPHICS],
  ['menu: tekst pozycji po najechaniu', 'ink', ['surface-2'], TEXT],
  ['menu: wybrana pozycja', 'on-dark', ['sea-bright', 'sea'], TEXT],
  ['menu: fokus na wybranej pozycji', 'on-dark', ['sea-bright', 'sea'], GRAPHICS],
  ['podpis wybranego znacznika: ramka', 'red', ['surface'], GRAPHICS],
  ['błąd pola', 'red', ['bg', ...GLOWS], TEXT],
  ['potwierdzone udogodnienie', 'ok', ['surface'], TEXT],
  ['główny przycisk i „Zapytaj AI”', 'on-dark', ['sea-bright', 'sea'], TEXT],
  ['główny przycisk: najechanie i kliknięcie', 'on-dark', ['sea', 'sea-strong'], TEXT],
  ['zajęty główny przycisk i podpis startu na mapie', 'on-dark', ['ink-2', 'ink'], TEXT],

  ['obramowanie kontrolek, komunikatów i podpisu znacznika', 'control-line', ['bg', ...GLOWS, 'surface', 'surface-2'], GRAPHICS],
  ['obramowanie kontrolki: najechanie i kliknięcie', 'ink', ['bg', ...GLOWS, 'surface', 'surface-2'], GRAPHICS],
  ['obramowanie klikniętego pola', 'sea', ['bg', ...GLOWS, 'surface'], GRAPHICS],
  ['obramowanie wybranego elementu wobec jego tła i strony', 'sea', ['aqua', 'bg', ...GLOWS, 'surface'], GRAPHICS],
  ['obramowanie pola z błędem, komunikatu o błędzie i wybranej karty', 'red', ['bg', ...GLOWS, 'surface'], GRAPHICS],
  ['ikona błędu', 'red', ['surface'], GRAPHICS],
  ['główny przycisk wobec tła strony (górna część)', 'sea-bright', ['bg', ...GLOWS], GRAPHICS],
  ['główny przycisk wobec tła strony', 'sea', ['bg', ...GLOWS], GRAPHICS],
  ['główny przycisk po najechaniu i zajęty wobec tła strony', 'sea-strong', ['bg', ...GLOWS], GRAPHICS],
  ['fokus', 'sea', ['bg', ...GLOWS, 'surface', 'surface-2'], GRAPHICS],
  ['fokus wobec białej obwódki na niebieskim przycisku i mapie', 'sea', ['on-dark'], GRAPHICS],
  ['biała obwódka fokusu wobec głównego przycisku', 'on-dark', ['sea-bright', 'sea', 'sea-strong'], GRAPHICS],
  ['znacznik wobec białego obrysu', 'sea', ['on-dark'], GRAPHICS],
  ['wybrany znacznik i pierścień wobec białego obrysu', 'red', ['on-dark'], GRAPHICS],
  ['znacznik startu wobec białego obrysu', 'ink', ['on-dark'], GRAPHICS],
  ['tekst na turkusowym kafelku, także po najechaniu i zaznaczeniu', 'ink', ['tile', 'tile-hover', 'tile-selected'], TEXT],
  ['tekst pomocniczy na turkusowym kafelku', 'ink-2', ['tile', 'tile-hover'], TEXT],
  ['linki na turkusowym kafelku', 'sea', ['tile', 'tile-hover'], TEXT],
  ['potwierdzone udogodnienie w rozwiniętym wierszu propozycji', 'ok', ['tile', 'tile-hover'], TEXT],
  ['obramowanie turkusowego kafelka', 'control-line', ['tile', 'tile-hover'], GRAPHICS],
  ['obramowanie zaznaczonego kafelka i fokus na kafelku', 'sea', ['tile', 'tile-hover', 'tile-selected'], GRAPHICS],
];

/** Półprzezroczyste tła: nazwa → [r, g, b, krycie]. Liczy się pierwsza, główna definicja w danym motywie. */
function glassOf(css) {
  const found = new Map();
  for (const [, name, ...parts] of css.matchAll(
    /--(glass|glass-clear|panel|ai-glass|ai-glass-hi|ai-glass-bubble|ai-glass-bubble-user|ai-glass-pill):\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)\s*;/g,
  )) {
    if (!found.has(name)) found.set(name, parts.map(Number));
  }
  return found;
}
const glass = glassOf(lightCss);
const darkGlass = new Map([...glass, ...glassOf(darkCss)]);

/** [nazwa, kolory, szkło] dla obu motywów: pary i progi są te same. */
const THEMES = [['jasny', tokens, glass], ['ciemny', darkTokens, darkGlass]];

/** Kolor szkła położonego na nieprzezroczystym tle. */
function blend([r, g, b, alpha], backdrop) {
  const channels = [r, g, b].map((value, index) => {
    const under = Number.parseInt(backdrop.slice(1 + 2 * index, 3 + 2 * index), 16);
    return Math.round(value * alpha + under * (1 - alpha)).toString(16).padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

const PAGE = ['bg', 'surface-2', ...GLOWS];
/** Przyciski i menu leżą nad kartami i mapą, więc tłem może być wszystko: skrajne są czerń i biel. */
const ANYTHING = ['#000000', '#FFFFFF'];

/** [opis, kolory na wierzchu, szkło, tła pod szkłem, próg] */
const AI_GLASS = ['ai-glass', 'ai-glass-hi', 'ai-glass-bubble', 'ai-glass-bubble-user'];
const GLASS_PAIRS = [
  ['tekst na szklanym przycisku i w menu', ['ink'], ['glass', 'glass-clear'], [...ANYTHING, ...PAGE], TEXT],
  ['fokus na szklanym menu', ['sea'], ['glass'], [...ANYTHING, ...PAGE], GRAPHICS],
  ['wybrana pozycja wobec szklanego menu', ['sea-bright', 'sea'], ['glass'], PAGE, GRAPHICS],
  ['obramowanie szklanego przycisku', ['control-line'], ['glass', 'glass-clear'], PAGE, GRAPHICS],
  ['tekst i linki na karcie', ['ink', 'ink-2', 'sea', 'sea-strong', 'ok'], ['panel'], PAGE, TEXT],
  ['fokus, ramki i wybrana karta', ['sea', 'control-line', 'red'], ['panel'], PAGE, GRAPHICS],
  ['tekst na szkle ekranu AI', ['ink', 'ink-2', 'red'], AI_GLASS, PAGE, TEXT],
  ['fokus i ramki na szkle ekranu AI', ['sea', 'red'], AI_GLASS, PAGE, GRAPHICS],
  ['tekst na pigułce aktywnej rozmowy', ['ink'], ['ai-glass-pill'], [...ANYTHING, ...PAGE], TEXT],
];

test('wzór na kontrast daje znane wartości', () => {
  assert.equal(contrast('#000000', '#FFFFFF'), 21);
  assert.equal(contrast('#FFFFFF', '#FFFFFF'), 1);
  assert.equal(contrast('#777777', '#FFFFFF').toFixed(2), '4.48');
});

test('motyw ciemny nadpisuje kolory w osobnym bloku tokens.css', () => {
  assert.ok(darkCss.length > 0, 'brak bloku :root[data-theme="dark"]');
  assert.match(darkCss, /color-scheme:\s*dark/);
  assert.ok(hexTokens(darkCss).size >= 19, 'motyw ciemny ma własne kolory');
});

test('pary kolorów mają wymagany kontrast w obu motywach', (t) => {
  for (const [theme, colors] of THEMES) {
    const results = [];
    for (const [label, foreground, backgrounds, minimum] of PAIRS) {
      for (const background of backgrounds) {
        assert.ok(colors.has(foreground), `brak tokenu --${foreground}`);
        assert.ok(colors.has(background), `brak tokenu --${background}`);
        const ratio = contrast(colors.get(foreground), colors.get(background));
        results.push({ label, foreground, background, minimum, ratio });
        assert.ok(ratio >= minimum, `${theme}: ${label}: --${foreground} na --${background} ma ${ratio.toFixed(2)}, a trzeba ${minimum}`);
      }
    }
    for (const minimum of [TEXT, GRAPHICS]) {
      const [lowest] = results.filter((item) => item.minimum === minimum).sort((a, b) => a.ratio - b.ratio);
      t.diagnostic(`${theme}: najniższy dla progu ${minimum}: ${lowest.ratio.toFixed(2)} (--${lowest.foreground} na --${lowest.background})`);
    }
  }
});

test('tekst, fokus i ramki na szkle mają wymagany kontrast w obu motywach', (t) => {
  assert.equal(blend([255, 255, 255, 0.5], '#000000'), '#808080');
  for (const [theme, colors, layersOf] of THEMES) {
    assert.deepEqual([...layersOf.keys()].sort(), [...AI_GLASS, 'ai-glass-pill', 'glass', 'glass-clear', 'panel'].sort());
    let lowest = Infinity;
    for (const [label, foregrounds, layers, backdrops, minimum] of GLASS_PAIRS) {
      for (const foreground of foregrounds) {
        for (const layer of layers) {
          for (const backdrop of backdrops) {
            const under = backdrop.startsWith('#') ? backdrop : colors.get(backdrop);
            const ratio = contrast(colors.get(foreground), blend(layersOf.get(layer), under));
            lowest = Math.min(lowest, ratio / minimum);
            assert.ok(ratio >= minimum, `${theme}: ${label}: --${foreground} na --${layer} nad ${backdrop} ma ${ratio.toFixed(2)}, a trzeba ${minimum}`);
          }
        }
      }
    }
    t.diagnostic(`${theme}: najmniejszy zapas na szkle: ${lowest.toFixed(2)} razy próg`);
  }
});

/** Kolory właściwości, które niosą treść. `--line` i tła są sprawdzane jako tło albo są ozdobą. */
function usedColors(property) {
  const pattern = new RegExp(`(?:^|[\\s;{])${property}:[^;]*?var\\(--([\\w-]+)\\)`, 'g');
  return new Set(otherCss.flatMap(({ css }) => [...css.matchAll(pattern)].map(([, name]) => name)));
}

test('każdy kolor tekstu, obramowania i tła z CSS jest w tabeli par', () => {
  const foregrounds = new Set(PAIRS.map(([, foreground]) => foreground));
  const backgrounds = new Set(PAIRS.flatMap(([, , names]) => names));
  for (const [, , layers] of GLASS_PAIRS) layers.forEach((name) => backgrounds.add(name));
  // Ozdobne linie, refleksy i neonowe akcenty ekranu AI (tekst, ikony i fokus używają --ink, --ink-2 i --sea).
  const DECORATIVE = new Set([
    'line', 'glass-edge', 'gloss', 'bubbles-image',
    'ai-glass-edge', 'ai-neon', 'ai-neon-soft', 'ai-dot-glass',
    // Logo i mówiący śledź (ui/herring.js): rysunek, nie tekst.
    'herring-outline', 'hat-edge',
  ]);
  // WCAG nie wymaga kontrastu od logo. Złoty obrys nie powinien trafiać na elementy poza logo.
  const goldStrokes = otherCss.flatMap(({ css }) => css.match(/[^{}]+\{[^{}]*stroke:\s*var\(--gold\)[^{}]*\}/g) ?? []);
  assert.deepEqual(goldStrokes, []);

  for (const name of usedColors('color')) {
    assert.ok(foregrounds.has(name), `color: var(--${name}) nie ma swojej pary`);
  }
  for (const property of ['border-color', 'stroke']) {
    for (const name of usedColors(property)) {
      assert.ok(foregrounds.has(name) || DECORATIVE.has(name) || (property === 'stroke' && name === 'gold'), `${property}: var(--${name}) nie ma swojej pary`);
    }
  }
  for (const property of ['background', 'background-color']) {
    for (const name of usedColors(property)) {
      assert.ok(backgrounds.has(name) || foregrounds.has(name) || DECORATIVE.has(name), `${property}: var(--${name}) nie ma swojej pary`);
    }
  }
});

const COLOR_PROPERTY = /^(?:color|background|border|outline|fill|stroke|box-shadow|text-decoration|caret|accent|scrollbar|column-rule|text-shadow|filter)/;
/** W trybie wymuszonych kolorów wolno użyć tylko kolorów systemowych. */
const ALLOWED_WORDS = new Set(['Highlight', 'ButtonText', 'Canvas']);

test('poza tokens.css nie ma surowych kolorów ani stylów w HTML', () => {
  const colorFunction = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i;
  const namedColor = /\b(?:white|black|red|green|blue|navy|gold|gray|grey|silver|yellow|orange|purple|brown|beige|ivory|snow|linen)\b/i;

  for (const { name, css } of otherCss) {
    for (const [, property, value] of css.matchAll(/([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) {
      if (!COLOR_PROPERTY.test(property)) continue;
      const literal = value.replace(/var\([^)]*\)/g, '');
      assert.doesNotMatch(literal, colorFunction, `${name}: ${property}: ${value}`);
      assert.doesNotMatch(literal, namedColor, `${name}: ${property}: ${value}`);
      for (const [word] of literal.matchAll(/\b[A-Z][A-Za-z]+\b/g)) {
        assert.ok(ALLOWED_WORDS.has(word), `${name}: ${property}: ${value}`);
      }
    }
  }

  const html = read(path.join(PUBLIC_DIR, 'index.html'));
  assert.doesNotMatch(html, /\sstyle=|<style|\son\w+=/i);
  const scripts = readdirSync(path.join(PUBLIC_DIR, 'js'), { recursive: true }).filter((file) => file.endsWith('.js'));
  for (const file of scripts) {
    const code = read(path.join(PUBLIC_DIR, 'js', file));
    assert.doesNotMatch(code, /['"`]#[\da-f]{3,8}['"`]|\brgba?\(|\bhsla?\(/i, file);
  }
});

test('tokeny mają wartości kolorów z SPEC §5', () => {
  const spec = read(path.resolve(import.meta.dirname, '../docs/SPEC.md'));
  const rows = [...spec.matchAll(/^\| ((?:`--[\w-]+`(?: \/ )?)+) \| ((?:`#[\dA-F]{6}`(?: \/ )?)+) \|/gmi)];
  const colors = rows.flatMap(([, names, values]) => {
    const list = (text) => [...text.matchAll(/`([^`]+)`/g)].map(([, item]) => item);
    return list(names).map((name, index) => [name.slice(2), list(values)[index]]);
  });
  assert.equal(colors.length, 19);
  for (const [name, value] of colors) assert.equal(tokens.get(name)?.toUpperCase(), value.toUpperCase(), name);
});
