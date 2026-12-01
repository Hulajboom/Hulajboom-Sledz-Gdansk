import { Router } from 'express';
import { invalidParam, validateParams } from '../core/params.js';
import { parseQuery } from '../core/parseQuery.js';
import { today } from '../core/time.js';

/** Liczona tak jak `maxlength` w polu tekstowym, czyli w jednostkach UTF-16. */
const MAX_TEXT_LENGTH = 500;
const LANGUAGES = ['pl', 'uk', 'en'];
const router = Router();

/**
 * Treść: `{ text, lang, selectedDate? }`. Data formularza jest używana tylko wtedy, gdy tekst
 * sam nie podaje daty. Dzięki temu „na 3 godziny” liczymy od teraz tylko wtedy, gdy wybrano dziś.
 * `text` może być pusty, wtedy wynik to wartości domyślne.
 * Nieznane pola są pomijane. Tekstu użytkownika nie zapisujemy w logach.
 */
router.post('/', (req, res) => {
  // Odpowiedź cytuje pytanie użytkownika. Dotyczy to też odpowiedzi z błędem.
  res.set('Cache-Control', 'no-store');
  const { body } = req;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw invalidParam('Treść żądania musi być obiektem JSON z polem „text”.');
  }
  const { text, lang = 'pl', selectedDate: rawSelectedDate } = body;
  if (typeof text !== 'string' || text.length > MAX_TEXT_LENGTH) {
    throw invalidParam(`Pole „text” musi być tekstem o długości najwyżej ${MAX_TEXT_LENGTH} znaków.`);
  }
  if (!LANGUAGES.includes(lang)) {
    throw invalidParam(`Pole „lang” musi mieć jedną z wartości: ${LANGUAGES.join(', ')}.`);
  }

  const { districts, now: getNow } = req.app.locals.services;
  const now = getNow();
  let selectedDate;
  if (rawSelectedDate !== undefined) {
    if (typeof rawSelectedDate !== 'string') {
      throw invalidParam('Pole „selectedDate” musi być datą w formacie RRRR-MM-DD.');
    }
    selectedDate = validateParams({ date: rawSelectedDate }, { now }).date;
    if (selectedDate < today(now)) throw invalidParam('Pole „selectedDate” nie może być datą z przeszłości.');
  }
  res.json(parseQuery(text, { lang, now, districts, selectedDate }));
});

export default { path: '/api/parse', router };
