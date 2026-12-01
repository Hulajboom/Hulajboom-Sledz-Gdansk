import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectSpeechLanguage } from '../public/js/speechLanguage.js';

test('rozpoznaje polski, ukraiński i angielski z typowych wypowiedzi', () => {
  assert.equal(detectSpeechLanguage('No dobra, ale chciałbym trochę bliżej, nie chcę tak daleko.'), 'pl');
  assert.equal(detectSpeechLanguage('co mam dzis robic wieczorem na zaspie'), 'pl', 'bez polskich znaków');
  assert.equal(detectSpeechLanguage('Що можна сьогодні зробити у Вжещі?'), 'uk');
  assert.equal(detectSpeechLanguage('What can I do this evening near the old town?'), 'en');
  assert.equal(detectSpeechLanguage("I'd like something free for kids tomorrow"), 'en');
});

test('przy wątpliwościach nie zgaduje: krótkie, mieszane, rosyjskie albo puste wypowiedzi', () => {
  for (const text of ['OK', 'tak', 'Gdańsk Wrzeszcz', 'Oliwa Zaspa Orunia', 'Что можно сделать сегодня вечером?',
    'koncert concert', 'Where is Gdańsk Wrzeszcz?', '', null, undefined, 42]) {
    assert.equal(detectSpeechLanguage(text), null, String(text));
  }
});

test('ukraiński wymaga liter typowo ukraińskich', () => {
  assert.equal(detectSpeechLanguage('Куди піти ввечері з дітьми?'), 'uk');
  assert.equal(detectSpeechLanguage('Где можно поужинать вечером?'), null);
});
