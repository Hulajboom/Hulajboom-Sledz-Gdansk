import { Router } from 'express';
import { filterActivities } from '../core/filter.js';
import { parseActivityQuery } from '../core/params.js';

const router = Router();

router.get('/', (req, res) => {
  // Odpowiedź i adres mogą zawierać położenie użytkownika. Dotyczy to też odpowiedzi z błędem.
  res.set('Cache-Control', 'no-store');
  const { store, now: getNow } = req.app.locals.services;
  const now = getNow();
  const { params, limit } = parseActivityQuery(req.query, { now });
  const items = filterActivities(store.getActivities(now), params, { now });
  res.json({ items: items.slice(0, limit), total: items.length, params });
});

export default { path: '/api/activities', router };
