import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { ApiError } from './core/errors.js';
import { loadRoutes } from './loadRoutes.js';
import { createDataScheduler, createLiveServices, createServices } from './services.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const LEAFLET_DIR = path.join(ROOT, 'node_modules/leaflet/dist');
const FONT_DIR = path.join(ROOT, 'node_modules/@fontsource-variable/noto-sans');
/** Gotowy plik dla przeglądarki (IIFE, globalne `ElevenLabsClient`), więc bez bundlera. */
const ELEVENLABS_DIR = path.join(ROOT, 'node_modules/@elevenlabs/client/dist');
/** Biblioteka ElevenLabs pobrałaby ten plik z CDN; podajemy go sami (`libsampleratePath`). */
const LIBSAMPLERATE_DIR = path.join(ROOT, 'node_modules/@alexanderolsen/libsamplerate-js/dist');
const DEFAULT_PORT = 3000;

/**
 * Buduje aplikację bez nasłuchu. Trasy z `server/routes/` montują się same (patrz loadRoutes.js)
 * i czytają zależności z `req.app.locals.services` (patrz services.js). Domyślnie dane są puste,
 * sieć jest wyłączona i nic nie jest zapisywane. Prawdziwe zależności podaje tylko `start()`.
 *
 * @param {Partial<import('./services.js').Services>} [services]
 */
export async function createApp(services = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.locals.services = await createServices(services);

  app.use('/api', express.json({ limit: '32kb' }));
  for (const { path: routePath, router } of await loadRoutes()) {
    app.use(routePath, router);
  }
  app.use('/api', (req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'Nie ma takiego adresu API.');
  });

  app.use('/vendor/leaflet', express.static(LEAFLET_DIR));
  // Arkusz odwołuje się do ./files/, więc obie ścieżki muszą mieć wspólny prefiks.
  app.get('/vendor/font/wght.css', (req, res) => res.sendFile('wght.css', { root: FONT_DIR }));
  app.use('/vendor/font/files', express.static(path.join(FONT_DIR, 'files')));
  app.get('/vendor/elevenlabs/client.js', (req, res) => res.sendFile('lib.iife.js', { root: ELEVENLABS_DIR }));
  app.get('/vendor/libsamplerate/libsamplerate.worklet.js', (req, res) => (
    res.sendFile('libsamplerate.worklet.js', { root: LIBSAMPLERATE_DIR })
  ));
  app.use(express.static(path.join(ROOT, 'public')));

  app.use(handleError);
  return app;
}

function sendError(res, status, code, message) {
  res.status(status).json({ error: { code, message } });
}

// Express rozpoznaje obsługę błędów po czterech argumentach.
function handleError(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err.type === 'entity.parse.failed') {
    return sendError(res, 400, 'INVALID_JSON', 'Treść żądania nie jest poprawnym JSON-em.');
  }
  if (err.type === 'entity.too.large') {
    return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Treść żądania przekracza limit 32 KB.');
  }
  if (err instanceof ApiError) {
    return sendError(res, err.status, err.code, err.message);
  }
  const status = err.status ?? err.statusCode;
  if (status >= 400 && status < 500) {
    return sendError(res, status, 'BAD_REQUEST', 'Nieprawidłowe żądanie.');
  }
  console.error(err);
  sendError(res, 500, 'INTERNAL_ERROR', 'Wystąpił błąd serwera. Spróbuj ponownie.');
}

function loadEnv() {
  try {
    process.loadEnvFile(path.join(ROOT, '.env'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

/** Pusty PORT (jak w skopiowanym .env.example) oznacza port domyślny. */
function readPort() {
  const raw = process.env.PORT?.trim();
  if (!raw) return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Nieprawidłowy PORT: „${raw}”. Podaj liczbę od 1 do 65535.`);
  }
  return port;
}

/**
 * `AUTO_REFRESH=off` wyłącza pobieranie danych w tle. Brak, pusta wartość albo `on` = jak dotąd.
 * Literówka jest błędem, żeby serwer nie zaczął po cichu pobierać danych.
 *
 * @param {string | undefined} raw
 * @returns {boolean}
 */
export function readAutoRefresh(raw) {
  const value = raw?.trim().toLowerCase() ?? '';
  if (value === '' || value === 'on') return true;
  if (value === 'off') return false;
  throw new Error(`Nieprawidłowe AUTO_REFRESH: „${raw.trim()}”. Wpisz off albo zostaw puste.`);
}

/** Problem z zapisanymi danymi nie może zatrzymać startu serwera. */
async function loadSnapshot(store) {
  try {
    const { status } = await store.load();
    if (status === 'missing') console.log('Brak zapisanych danych (activities.json).');
  } catch (err) {
    console.error(`Nie udało się wczytać zapisanych danych: ${err.message}`);
  }
}

async function start() {
  loadEnv();
  const port = readPort();
  const autoRefresh = readAutoRefresh(process.env.AUTO_REFRESH);
  const services = await createLiveServices();
  for (const { file, message } of services.sources.errors) {
    console.error(`Niepoprawny adapter ${file}: ${message}`);
  }
  await loadSnapshot(services.store);

  const app = await createApp(services);
  app.listen(port, (err) => {
    if (!err) {
      console.log(`Gdańsk na dziś: http://localhost:${port}`);
      if (!autoRefresh) console.log('AUTO_REFRESH=off: serwer nie pobiera danych w tle.');
      createDataScheduler(services).start({ autoRefresh });
      return;
    }
    console.error(
      err.code === 'EADDRINUSE'
        ? `Port ${port} jest już zajęty. Zamknij program, który go używa, albo ustaw inny PORT w pliku .env.`
        : `Nie udało się uruchomić serwera na porcie ${port}: ${err.message}`,
    );
    process.exitCode = 1;
  });
}

/** Porównuje prawdziwe ścieżki, bo na Windows ta sama ścieżka może mieć inną wielkość liter. */
function isRunDirectly() {
  const entry = process.argv[1];
  return Boolean(entry) && existsSync(entry)
    && realpathSync.native(entry) === realpathSync.native(import.meta.filename);
}

if (isRunDirectly()) {
  try {
    await start();
  } catch (err) {
    console.error('Nie udało się uruchomić serwera.', err);
    process.exitCode = 1;
  }
}
