import { Router } from 'express';
import { modifyPlan } from '../core/modifyPlan.js';
import { invalidParam, validateParams } from '../core/params.js';
import { buildPlan } from '../core/planner.js';
import { buildSavedPlan } from '../core/planner/saved.js';
import {
  MAX_COMMAND_LENGTH, MAX_CURRENT_ITEMS, MAX_EXCLUDED, MAX_ID_LENGTH,
} from '../core/planner/constants.js';
import { loadForecast, weatherInWindow } from '../core/weather.js';

const router = Router();

router.use((req, res, next) => {
  // Odpowiedź zawiera położenie użytkownika. Dotyczy to też odpowiedzi z błędem.
  res.set('Cache-Control', 'no-store');
  next();
});

/** Treść: `Params` i opcjonalnie `excludeIds`, bez dodatkowego poziomu `params`. */
router.post('/', async (req, res) => {
  const { store, http, now: getNow } = req.app.locals.services;
  const now = getNow();
  const body = readBody(req);
  // Nieznane pola pomijamy, więc bez tego sprawdzenia zwrócilibyśmy plan dla wartości domyślnych.
  if (body.params !== undefined) {
    throw invalidParam('Parametry planu podaj bezpośrednio w treści, a nie w polu „params”.');
  }
  const params = validateParams(body, { now });
  const excludeIds = readIds(body, 'excludeIds', MAX_EXCLUDED) ?? [];
  const selectedIds = readIds(body, 'selectedIds', MAX_CURRENT_ITEMS) ?? [];
  const weather = await prepareWeather({ http, now, params });
  res.json(buildPlan({ activities: store.getActivities(now), params, now, weather, excludeIds, selectedIds }));
});

/**
 * Plan z punktów zapisanych w kalendarzu. Treść: `Params` jednego dnia i `ids` (od 1 do
 * `MAX_CURRENT_ITEMS`), bez poziomu `params`. `dateTo` nie jest dozwolone.
 */
router.post('/saved', async (req, res) => {
  const { store, http, now: getNow } = req.app.locals.services;
  const now = getNow();
  const body = readBody(req);
  if (body.params !== undefined) {
    throw invalidParam('Parametry planu podaj bezpośrednio w treści, a nie w polu „params”.');
  }
  if (body.dateTo !== undefined && body.dateTo !== null) {
    throw invalidParam('Plan z kalendarza dotyczy jednego dnia, więc „dateTo” nie jest dozwolone.');
  }
  const params = validateParams(body, { now });
  const ids = readIds(body, 'ids', MAX_CURRENT_ITEMS);
  if (!ids || ids.length === 0) throw invalidParam('Pole „ids” musi zawierać co najmniej jedno id.');
  const forecast = await prepareWeather({ http, now, params });
  res.json(buildSavedPlan({ activities: store.getActivities(now), ids, params, now, weather: forecast(params) }));
});

/** Treść: `{ params, command, itemId?, currentItemIds?, excludeIds? }`. `null` znaczy to samo co brak pola. */
router.post('/modify', async (req, res) => {
  const { store, http, now: getNow } = req.app.locals.services;
  const now = getNow();
  const body = readBody(req);
  const input = {
    params: validateParams(body.params, { now }),
    command: readCommand(body.command),
    itemId: readId(body.itemId ?? null, 'itemId'),
    currentItemIds: readIds(body, 'currentItemIds', MAX_CURRENT_ITEMS),
    excludeIds: readIds(body, 'excludeIds', MAX_EXCLUDED) ?? [],
  };
  const weather = await prepareWeather({ http, now, params: input.params });
  res.json(modifyPlan({ ...input, activities: store.getActivities(now), now, weather }));
});

/**
 * Prognozę pobieramy raz, przed wyborem dnia, bo jeden adres obejmuje wszystkie dni. Planer
 * odczytuje z niej pogodę dopiero dla wybranego dnia i okna, już bez sieci.
 */
async function prepareWeather({ http, now, params: { date, dateTo } }) {
  const forecast = await loadForecast({ http, now, date, dateTo });
  return (params) => weatherInWindow(forecast, params, now);
}

function readBody({ body }) {
  if (body === undefined || body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw invalidParam('Treść żądania musi być obiektem JSON.');
  }
  return body;
}

function readCommand(command) {
  const text = typeof command === 'string' ? command.trim() : '';
  if (text === '' || text.length > MAX_COMMAND_LENGTH) {
    throw invalidParam(`Pole „command” musi być tekstem o długości od 1 do ${MAX_COMMAND_LENGTH} znaków.`);
  }
  return text;
}

function readId(id, name) {
  if (id !== null && (typeof id !== 'string' || id === '' || id.length > MAX_ID_LENGTH)) {
    throw invalidParam(`Pole „${name}” zawiera niepoprawne id.`);
  }
  return id;
}

/** @returns {string[] | null} `null`, gdy pola nie ma */
function readIds(body, name, max) {
  const ids = body[name] ?? null;
  if (ids === null) return null;
  if (!Array.isArray(ids) || ids.length > max || ids.includes(null)) {
    throw invalidParam(`Pole „${name}” musi być listą najwyżej ${max} id.`);
  }
  return [...new Set(ids.map((id) => readId(id, name)))];
}

export default { path: '/api/plan', router };
