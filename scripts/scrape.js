/** Użycie: npm run scrape -- [--source=id] [--dry-run] */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { describeError } from '../server/core/pipeline.js';
import { createLiveServices } from '../server/services.js';

const USAGE = 'Użycie: npm run scrape -- [--source=id] [--dry-run]';
const SAMPLE_SIZE = 5;

class CliError extends Error {}

function readOptions() {
  try {
    const { values } = parseArgs({
      options: { source: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
    });
    if (values.source === '') throw new Error('Pusta nazwa źródła');
    return { only: values.source ?? null, dryRun: values['dry-run'] };
  } catch {
    throw new CliError(`Nieznany lub niepoprawny argument. ${USAGE}`);
  }
}

function checkSources({ adapters, disabled = [], errors }, only) {
  for (const { file, message } of errors) console.error(`Niepoprawny adapter ${file}: ${message}`);
  for (const { id, reason } of disabled) console.log(`Pomijam wyłączone źródło ${id}${reason ? `: ${reason}` : ''}.`);
  const off = only ? disabled.find(({ id }) => id === only) : null;
  if (off) {
    throw new CliError(`Źródło „${only}” jest wyłączone${off.reason ? ` (${off.reason})` : ''}. Niczego nie pobrano.`);
  }
  if (only && errors.some(({ file }) => path.basename(file, '.js') === only)) {
    throw new CliError(`Źródło „${only}” ma niepoprawny adapter. Niczego nie pobrano.`);
  }
  if (adapters.length === 0) {
    throw new CliError('Brak poprawnych adapterów w server/sources/. Niczego nie pobrano ani nie zapisano.');
  }
  if (only && !adapters.some(({ id }) => id === only)) {
    throw new CliError(`Nie ma źródła „${only}”. Dostępne: ${adapters.map(({ id }) => id).join(', ')}.`);
  }
}

function printResult({ source, fetched, activities, rejected, reasons, error }, status) {
  console.log(`\n${source.id} (${source.name})`);
  console.log(`  pobrane: ${fetched}, poprawne: ${activities?.length ?? 0}, odrzucone: ${rejected}`);
  for (const [reason, count] of Object.entries(reasons)) console.log(`    ${reason}: ${count}`);
  if (error) console.error(`  błąd: ${describeError(error)}`);
  else if (status?.ok === false) console.error(`  błąd: ${status.lastError}`);
  if (status) console.log(`  zapisane: ${status.count}${status.ok ? '' : ' (ostatnie dobre dane)'}`);
}

function printSamples(results) {
  const samples = results.flatMap(({ activities }) => activities?.slice(0, SAMPLE_SIZE) ?? []);
  console.log(`\nPrzykładowe rekordy po normalizacji (do ${SAMPLE_SIZE} na źródło):`);
  console.log(JSON.stringify(samples, null, 2));
}

/** @returns {Promise<boolean>} czy wszystkie wybrane źródła zadziałały */
async function main() {
  const { only, dryRun } = readOptions();
  const { sources, run } = await createLiveServices();
  checkSources(sources, only);

  if (dryRun) console.log('Tryb próbny: bez zapisu i geokodowania.');
  const { status, results, statuses, geocoding } = await run({ only, dryRun });
  if (status === 'busy') {
    throw new CliError('Inny proces (np. serwer) właśnie pobiera dane. Spróbuj ponownie za kilka minut.');
  }

  for (const result of results) {
    printResult(result, statuses.find(({ id }) => id === result.source.id));
  }
  if (dryRun) printSamples(results);
  if (geocoding) {
    console.log(`\nZapytania do Nominatim: ${geocoding.lookups}`);
    if (geocoding.error) console.error(`Geokodowanie przerwane: ${describeError(geocoding.error)}`);
  }
  return results.every(({ error }) => !error) && statuses.every(({ ok }) => ok)
    && (only !== null || sources.errors.length === 0);
}

try {
  if (!await main()) process.exitCode = 1;
} catch (err) {
  console.error(err instanceof CliError ? err.message : `Pobieranie nie powiodło się: ${describeError(err)}`);
  process.exitCode = 1;
}
