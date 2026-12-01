import { Router } from 'express';
import { transitUrl } from '../core/geo.js';
import { invalidParam, readNumber, readText, validateParams } from '../core/params.js';
import { estimateTravel } from '../core/planner/travel.js';

const POINT_PATTERN = /^(-?\d{1,3}(?:\.\d{1,20})?),(-?\d{1,3}(?:\.\d{1,20})?)$/;
const router = Router();

/** Link do trasy komunikacją jest zawsze, także gdy szacujemy dojście pieszo (PROMPT §5). */
router.get('/', (req, res) => {
  // Odpowiedź i adres zawierają położenie użytkownika. Dotyczy to też odpowiedzi z błędem.
  res.set('Cache-Control', 'no-store');
  const { now: getNow } = req.app.locals.services;
  const now = getNow();
  const from = readPoint(req.query, 'from');
  const to = readPoint(req.query, 'to');
  // Zakres współrzędnych i dozwolone tempo sprawdzają te same reguły co w planie.
  const { speedKmh } = validateParams({ start: from, speedKmh: readNumber(req.query, 'speed') }, { now });
  validateParams({ start: to }, { now });

  const { mode, minutes, distanceKm } = estimateTravel(from, to, { speedKmh });
  res.json({ mode, minutes, estimated: true, distanceKm, transitUrl: transitUrl(from, to) });
});

function readPoint(query, name) {
  const match = POINT_PATTERN.exec(readText(query, name) ?? '');
  if (!match) throw invalidParam(`Parametr „${name}” musi mieć postać „szerokość,długość”, np. 54.35,18.65.`);
  return { lat: Number(match[1]), lon: Number(match[2]) };
}

export default { path: '/api/travel', router };
