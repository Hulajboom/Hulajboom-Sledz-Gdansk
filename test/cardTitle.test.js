/** Krótka nazwa na karcie. Tytuły to przykłady w formacie źródeł; nie trafiają do API. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shortTitle } from '../public/js/facts.js';

test('krótka nazwa to pierwszy człon tytułu do „ | ” albo „ – ”', () => {
  assert.equal(shortTitle('Gwiazda betlejemska z krepiny | warsztaty rękodzieła'), 'Gwiazda betlejemska z krepiny');
  assert.equal(shortTitle('„Danka złodziejka świąt” | Teatr Barnaby | spektakl familijny'), '„Danka złodziejka świąt”');
  assert.equal(shortTitle('„Skorupka” – spektakl dla dzieci | Archipelag Młodego Widza'), '„Skorupka”');
  assert.equal(shortTitle('Wykład otwarty – cykl spotkań'), 'Wykład otwarty');
});

test('bez członów nie ma krótkiej nazwy, więc karta pokazuje pełny tytuł tylko raz', () => {
  assert.equal(shortTitle('Otwarte Spotkania Cyrkowe 2026'), null);
  assert.equal(shortTitle('Prawo w kulturze - nie musisz być prawnikiem'), null, 'zwykły łącznik nie dzieli tytułu');
  assert.equal(shortTitle('Rok 2025–2026'), null, 'półpauza bez spacji nie dzieli tytułu');
  assert.equal(shortTitle('  '), null);
  assert.equal(shortTitle(null), null);
});

test('krótka nazwa jest zawsze fragmentem prawdziwego tytułu', () => {
  for (const title of ['A | B', 'Koncert — trio', 'X – Y | Z']) {
    const short = shortTitle(title);
    assert.ok(title.startsWith(short), title);
  }
});
