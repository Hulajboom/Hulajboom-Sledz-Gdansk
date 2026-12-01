import { Router } from 'express';
import { invalidParam } from '../core/params.js';
import { parseQuery } from '../core/parseQuery.js';

/** Liczona tak jak `maxlength` w polu tekstowym, czyli w jednostkach UTF-16. */
const MAX_TEXT_LENGTH = 500;
const LANGUAGES = ['pl', 'uk', 'en'];
const router = Router();

/**
 * Treść: `{ text, lang }`. `text` może być pusty, wtedy wynik to wartości domyślne.
 * Nieznane pola są pomijane. Tekstu użytkownika nie zapisujemy w logach.
 */
router.post('/', (req, res) => {
  // Odpowiedź cytuje pytanie użytkownika. Dotyczy to też odpowiedzi z błędem.
  res.set('Cache-Control', 'no-store');
  const { body } = req;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw invalidParam('Treść żądania musi być obiektem JSON z polem „text”.');
  }
  const { text, lang = 'pl' } = body;
  if (typeof text !== 'string' || text.length > MAX_TEXT_LENGTH) {
    throw invalidParam(`Pole „text” musi być tekstem o długości najwyżej ${MAX_TEXT_LENGTH} znaków.`);
  }
  if (!LANGUAGES.includes(lang)) {
    throw invalidParam(`Pole „lang” musi mieć jedną z wartości: ${LANGUAGES.join(', ')}.`);
  }

  const { districts, now } = req.app.locals.services;
  res.json(parseQuery(text, { lang, now: now(), districts }));
});

export default { path: '/api/parse', router };
