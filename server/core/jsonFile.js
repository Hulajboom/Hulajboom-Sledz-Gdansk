import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const RENAME_ATTEMPTS = 10;
const RETRYABLE = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * Czyta plik JSON i odróżnia brak pliku od uszkodzonej treści.
 * Inne błędy odczytu (np. brak uprawnień) są zgłaszane jako wyjątek.
 *
 * @returns {Promise<{ status: 'ok', data: any } | { status: 'missing' | 'corrupt', data: null }>}
 */
export async function readJson(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { status: 'missing', data: null };
    throw err;
  }
  try {
    return { status: 'ok', data: JSON.parse(text) };
  } catch {
    return { status: 'corrupt', data: null };
  }
}

/**
 * Zapis atomowy: pełny plik tymczasowy w tym samym katalogu, potem zamiana nazwy.
 * Czytelnik widzi zawsze całą starą albo całą nową wersję.
 */
export async function writeJson(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}-${randomUUID()}.tmp`;
  try {
    const handle = await open(temporary, 'wx');
    try {
      await handle.writeFile(`${JSON.stringify(data, null, 2)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(temporary, file);
  } catch (err) {
    await rm(temporary, { force: true });
    throw err;
  }
}

/**
 * Odsuwa uszkodzony plik na bok, żeby zapis go nie zniszczył.
 * Nazwa kończy się na `.tmp`, więc kopia nie trafi do repozytorium.
 *
 * @returns {Promise<string>} nazwa kopii (bez katalogu)
 */
export async function setAside(file) {
  const backup = `${file}.corrupt-${new Date().toISOString().replace(/\D/g, '')}.tmp`;
  await renameWithRetry(file, backup);
  return path.basename(backup);
}

/** Na Windows zamiana nazwy chwilowo się nie udaje, gdy inny proces ma plik otwarty. */
async function renameWithRetry(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (err) {
      if (!RETRYABLE.has(err.code) || attempt >= RENAME_ATTEMPTS) throw err;
      await delay(20 * attempt);
    }
  }
}
