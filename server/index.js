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
export const DEFAULT_HOST = '127.0.0.1';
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

/**
 * Uruchamia serwer wyłącznie lokalnie (`127.0.0.1`), żeby inne urządzenia w sieci
 * nie mogły korzystać z lokalnej instancji ani kredytów ElevenLabs.
 *
 * @param {object} [options]
 * @param {number} [options.port]
 * @param {boolean} [options.autoRefresh]
 * @param {Partial<import('./services.js').Services>} [options.services]
 * @param {boolean} [options.useEnv]
 * @param {boolean} [options.startScheduler]
 * @param {(text: string) => void} [options.log]
 * @param {(text: string) => void} [options.errorLog]
 */
export async function startServer({
  port: givenPort,
  autoRefresh: givenAutoRefresh,
  services: givenServices,
  useEnv = true,
  startScheduler = true,
  log = console.log,
  errorLog = console.error,
} = {}) {
  if (useEnv) loadEnv();
  const port = givenPort ?? readPort();
  const autoRefresh = givenAutoRefresh ?? readAutoRefresh(process.env.AUTO_REFRESH);
  const services = givenServices ?? await createLiveServices();
  for (const { file, message } of services.sources?.errors ?? []) {
    errorLog(`Niepoprawny adapter ${file}: ${message}`);
  }
  if (!givenServices) await loadSnapshot(services.store);

  const app = await createApp(services);
  return new Promise((resolve, reject) => {
    const server = app.listen(port, DEFAULT_HOST, (err) => {
      if (!err) {
        const boundPort = server.address()?.port ?? port;
        log(`Śledź Gdańsk: http://${DEFAULT_HOST}:${boundPort}`);
        if (!autoRefresh) log('AUTO_REFRESH=off: serwer nie pobiera danych w tle.');
        if (startScheduler) createDataScheduler(services).start({ autoRefresh });
        resolve(server);
        return;
      }
      errorLog(
        err.code === 'EADDRINUSE'
          ? `Port ${port} jest już zajęty. Zamknij program, który go używa, albo ustaw inny PORT w pliku .env.`
          : `Nie udało się uruchomić serwera na porcie ${port}: ${err.message}`,
      );
      process.exitCode = 1;
      reject(err);
    });
  });
}

async function start() {
  await startServer();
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
