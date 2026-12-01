import { Router } from 'express';
import { readText, validateParams } from '../core/params.js';
import { loadForecast, weatherInWindow } from '../core/weather.js';

const router = Router();

router.get('/', async (req, res) => {
  // Dotyczy też odpowiedzi z błędem. Samą prognozę zapamiętuje klient HTTP.
  res.set('Cache-Control', 'no-store');
  const { http, now: getNow } = req.app.locals.services;
  const now = getNow();
  const { query } = req;
  const { date, from, to } = validateParams({
    date: readText(query, 'date'), from: readText(query, 'from'), to: readText(query, 'to'),
  }, { now });
  const forecast = await loadForecast({ http, now, date });
  res.json(weatherInWindow(forecast, { date, from, to }, now));
});

export default { path: '/api/weather', router };
