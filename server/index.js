import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { loadRoutes } from './loadRoutes.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const LEAFLET_DIR = path.join(ROOT, 'node_modules/leaflet/dist');
const FONT_DIR = path.join(ROOT, 'node_modules/@fontsource-variable/noto-sans');
const DEFAULT_PORT = 3000;

/** Buduje aplikację bez nasłuchu. Trasy z `server/routes/` montują się same (patrz loadRoutes.js). */
export async function createApp() {
  const app = express();
  app.disable('x-powered-by');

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

async function start() {
  loadEnv();
  const port = readPort();
  const app = await createApp();
  app.listen(port, (err) => {
    if (!err) {
      console.log(`Gdańsk na dziś: http://localhost:${port}`);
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
