import { Router } from 'express';
import { invalidParam, readText } from '../core/params.js';
import { toPlainText } from '../core/text.js';

const MIN_LENGTH = 2;
const MAX_LENGTH = 120;
const router = Router();

router.get('/', async (req, res) => {
  // Odpowiedź i adres zawierają zapytanie użytkownika.
  res.set('Cache-Control', 'no-store');
  const { userGeocoder } = req.app.locals.services;
  const query = toPlainText(readText(req.query, 'q')) ?? '';
  if (query.length < MIN_LENGTH || query.length > MAX_LENGTH) {
    throw invalidParam(`Parametr „q” musi mieć od ${MIN_LENGTH} do ${MAX_LENGTH} znaków.`);
  }
  res.json({ items: await userGeocoder.search(query) });
});

export default { path: '/api/geocode', router };
