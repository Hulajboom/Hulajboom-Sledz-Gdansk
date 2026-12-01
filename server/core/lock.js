import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

const HEARTBEAT_MS = 15_000;
const STALE_MS = 2 * 60_000;
/** Przejęcie trwa ułamek sekundy. Starszy plik przejęcia zostawił przerwany proces. */
const TAKEOVER_STALE_MS = 10_000;

/**
 * Blokada między procesami (serwer i CLI), żeby nie pobierały i nie zapisywały danych naraz.
 *
 * Właściciel co 15 s odświeża czas pliku. Blokada jest porzucona po 2 minutach bez odświeżenia
 * albo gdy jej proces już nie działa. Przejmuje ją tylko jeden proces, bo przejęcie chroni
 * osobny plik. Przed zapisem danych sprawdź `isHeld()`: po uśpieniu komputera blokadę mógł
 * już przejąć inny proces. Plik blokady powinien kończyć się na `.tmp`, żeby git go pomijał.
 *
 * @param {string} file
 * @returns {Promise<{ isHeld: () => Promise<boolean>, release: () => Promise<void> } | null>}
 *   `null`, gdy blokadę ma inny proces
 */
export async function acquireLock(file, { heartbeatMs = HEARTBEAT_MS, staleMs = STALE_MS } = {}) {
  await mkdir(path.dirname(file), { recursive: true });
  const token = randomUUID();
  const content = JSON.stringify({ pid: process.pid, token });
  const created = await createFile(file, content) || await takeOver(file, content, staleMs);
  return created ? makeHandle(file, token, heartbeatMs) : null;
}

/** Tworzy plik tylko wtedy, gdy jeszcze go nie ma. */
async function createFile(file, content) {
  try {
    await writeFile(file, content, { flag: 'wx' });
    return true;
  } catch (err) {
    // Windows zgłasza EPERM/EACCES/EBUSY, gdy inny proces właśnie usuwa ten plik.
    if (['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(err.code) && await exists(path.dirname(file))) return false;
    throw err;
  }
}

async function takeOver(file, content, staleMs) {
  if (!await isStale(file, staleMs)) return false;
  const takeover = `${file}.takeover.tmp`;
  if (!await createFile(takeover, content)) {
    // Sprzątamy po przerwanym procesie, a przejęcie zostawiamy następnej próbie.
    if (await getAge(takeover) > TAKEOVER_STALE_MS) await rm(takeover, { force: true });
    return false;
  }
  try {
    // Ktoś mógł przejąć blokadę, zanim utworzyliśmy plik przejęcia.
    if (!await isStale(file, staleMs)) return false;
    await rm(file, { force: true });
    return await createFile(file, content);
  } finally {
    await rm(takeover, { force: true });
  }
}

async function isStale(file, staleMs) {
  const age = await getAge(file);
  if (age > staleMs) return true;
  const { pid } = await readLock(file);
  return Number.isInteger(pid) && !isRunning(pid);
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM oznacza, że proces działa, ale należy do innego użytkownika.
    return err.code !== 'ESRCH';
  }
}

async function exists(target) {
  return stat(target).then(() => true, () => false);
}

/** Wiek pliku w milisekundach; 0, gdy go już nie ma. */
async function getAge(file) {
  try {
    return Date.now() - (await stat(file)).mtimeMs;
  } catch (err) {
    if (err.code === 'ENOENT') return 0;
    throw err;
  }
}

/** Właściciel może być w trakcie zapisu, dlatego niepełna treść nie jest błędem. */
async function readLock(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8')) ?? {};
  } catch {
    return {};
  }
}

function makeHandle(file, token, heartbeatMs) {
  const isHeld = async () => (await readLock(file)).token === token;
  const refresh = async () => {
    if (await isHeld()) await utimes(file, new Date(), new Date());
  };
  // Nieudane odświeżenie nie przerywa pracy, bo przed zapisem i tak sprawdzamy `isHeld()`.
  const timer = setInterval(() => { refresh().catch(() => {}); }, heartbeatMs);
  timer.unref();

  return {
    isHeld,
    async release() {
      clearInterval(timer);
      if (await isHeld()) await rm(file, { force: true, maxRetries: 5, retryDelay: 50 });
    },
  };
}
