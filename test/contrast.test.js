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
const tokens = new Map(
  [...tokensCss.matchAll(/--([\w-]+):\s*(#[\da-f]{6})\s*;/gi)].map(([, name, value]) => [name, value]),
);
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

/** [opis, kolor na wierzchu, tła, próg] */
const PAIRS = [
  ['tekst główny', 'ink', ['bg', 'wave', 'surface', 'surface-2'], TEXT],
  ['tekst na wybranym elemencie, ostrzeżeniu i zaznaczeniu', 'ink', ['aqua', 'gold'], TEXT],
  ['tekst pomocniczy, „brak danych”, podpowiedzi i placeholder', 'ink-2', ['bg', 'wave', 'surface'], TEXT],
  ['zajęty przycisk', 'ink-2', ['surface-2'], TEXT],
  ['linki i przyciski bez tła, także po najechaniu', 'sea', ['bg', 'wave', 'surface', 'surface-2'], TEXT],
  ['link i przycisk bez tła w chwili kliknięcia', 'sea-strong', ['bg', 'wave', 'surface', 'surface-2'], TEXT],
  ['„Zapytaj AI”: tekst, także po najechaniu i kliknięciu', 'on-dark', ['sea', 'ink'], TEXT],
  ['„Zapytaj AI” wobec tła strony', 'sea', ['bg', 'wave'], GRAPHICS],
  ['„Zapytaj AI” po najechaniu i kliknięciu wobec tła strony', 'ink', ['bg', 'wave'], GRAPHICS],
  ['biała obwódka fokusu wobec „Zapytaj AI”', 'on-dark', ['sea', 'ink'], GRAPHICS],
  ['nagłówek: nazwa i języki, także po najechaniu i kliknięciu', 'on-dark', ['ink', 'sea'], TEXT],
  ['nagłówek: wybrany język', 'ink', ['aqua'], TEXT],
  ['nagłówek: obramowanie języków, także po najechaniu, i fokus', 'on-dark', ['ink', 'sea'], GRAPHICS],
  ['nagłówek: linia tramwajowa i tło wybranego języka', 'aqua', ['ink'], GRAPHICS],
  ['ikona strony', 'sea', ['bg', 'wave'], GRAPHICS],
  ['menu: tekst pozycji, także po najechaniu i wybranej', 'ink', ['bg', 'wave', 'surface-2'], TEXT],
  ['menu: pasek wybranej pozycji', 'ink', ['surface-2', 'bg', 'wave'], GRAPHICS],
  ['menu: fokus na wybranej pozycji', 'sea', ['surface-2'], GRAPHICS],
  ['pasek rozmowy: ramka', 'ink', ['bg', 'wave', 'surface'], GRAPHICS],
  ['podpis wybranego znacznika: ramka', 'red', ['surface'], GRAPHICS],
  ['błąd pola', 'red', ['bg', 'wave'], TEXT],
  ['potwierdzone udogodnienie', 'ok', ['surface'], TEXT],
  ['główny przycisk', 'on-dark', ['sea'], TEXT],
  ['główny przycisk: najechanie i kliknięcie', 'on-dark', ['sea-strong'], TEXT],
  ['zajęty główny przycisk i podpis startu na mapie', 'on-dark', ['ink-2', 'ink'], TEXT],

  ['obramowanie kontrolek, komunikatów i podpisu znacznika', 'control-line', ['bg', 'wave', 'surface', 'surface-2'], GRAPHICS],
  ['obramowanie kontrolki: najechanie i kliknięcie', 'ink', ['bg', 'wave', 'surface', 'surface-2'], GRAPHICS],
  ['obramowanie klikniętego pola', 'sea', ['bg', 'wave', 'surface'], GRAPHICS],
  ['obramowanie wybranego elementu wobec jego tła i strony', 'ink', ['aqua', 'bg', 'wave', 'surface'], GRAPHICS],
  ['obramowanie pola z błędem, komunikatu o błędzie i wybranej karty', 'red', ['bg', 'wave', 'surface'], GRAPHICS],
  ['ikona błędu', 'red', ['surface'], GRAPHICS],
  ['główny przycisk wobec tła strony', 'sea', ['bg', 'wave'], GRAPHICS],
  ['główny przycisk po najechaniu i zajęty wobec tła strony', 'sea-strong', ['bg', 'wave'], GRAPHICS],
  ['ozdobna linia nad tytułem', 'sea', ['bg', 'wave'], GRAPHICS],
  ['fokus', 'sea', ['bg', 'wave', 'surface', 'surface-2'], GRAPHICS],
  ['fokus wobec białej obwódki na niebieskim przycisku i mapie', 'sea', ['on-dark'], GRAPHICS],
  ['biała obwódka fokusu wobec głównego przycisku', 'on-dark', ['sea', 'sea-strong'], GRAPHICS],
  ['znacznik wobec białego obrysu', 'sea', ['on-dark'], GRAPHICS],
  ['wybrany znacznik i pierścień wobec białego obrysu', 'red', ['on-dark'], GRAPHICS],
  ['znacznik startu wobec białego obrysu', 'ink', ['on-dark'], GRAPHICS],
];

test('wzór na kontrast daje znane wartości', () => {
  assert.equal(contrast('#000000', '#FFFFFF'), 21);
  assert.equal(contrast('#FFFFFF', '#FFFFFF'), 1);
  assert.equal(contrast('#777777', '#FFFFFF').toFixed(2), '4.48');
});

test('pary kolorów mają wymagany kontrast', (t) => {
  const results = [];
  for (const [label, foreground, backgrounds, minimum] of PAIRS) {
    for (const background of backgrounds) {
      assert.ok(tokens.has(foreground), `brak tokenu --${foreground}`);
      assert.ok(tokens.has(background), `brak tokenu --${background}`);
      const ratio = contrast(tokens.get(foreground), tokens.get(background));
      results.push({ label, foreground, background, minimum, ratio });
      assert.ok(ratio >= minimum, `${label}: --${foreground} na --${background} ma ${ratio.toFixed(2)}, a trzeba ${minimum}`);
    }
  }
  for (const minimum of [TEXT, GRAPHICS]) {
    const [lowest] = results.filter((item) => item.minimum === minimum).sort((a, b) => a.ratio - b.ratio);
    t.diagnostic(`najniższy dla progu ${minimum}: ${lowest.ratio.toFixed(2)} (--${lowest.foreground} na --${lowest.background})`);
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
  const DECORATIVE = new Set(['line']);

  for (const name of usedColors('color')) {
    assert.ok(foregrounds.has(name), `color: var(--${name}) nie ma swojej pary`);
  }
  for (const property of ['border-color', 'stroke']) {
    for (const name of usedColors(property)) {
      assert.ok(foregrounds.has(name) || DECORATIVE.has(name), `${property}: var(--${name}) nie ma swojej pary`);
    }
  }
  for (const property of ['background', 'background-color']) {
    for (const name of usedColors(property)) {
      assert.ok(backgrounds.has(name) || foregrounds.has(name), `${property}: var(--${name}) nie ma swojej pary`);
    }
  }
});

const COLOR_PROPERTY = /^(?:color|background|border|outline|fill|stroke|box-shadow|text-decoration|caret|accent|scrollbar|column-rule|text-shadow|filter)/;
/** W trybie wymuszonych kolorów wolno użyć tylko kolorów systemowych. */
const ALLOWED_WORDS = new Set(['Highlight', 'ButtonText']);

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
  assert.equal(colors.length, 15);
  for (const [name, value] of colors) assert.equal(tokens.get(name)?.toUpperCase(), value.toUpperCase(), name);
});
