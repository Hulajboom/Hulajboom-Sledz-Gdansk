import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROUTES_DIR = path.join(import.meta.dirname, 'routes');
const API_PATH = /^\/api(\/[a-z0-9-]+)+$/;

/**
 * Wczytuje wszystkie pliki `server/routes/*.js` w kolejności nazw (bez podkatalogów).
 * Nowa trasa = nowy plik z `export default { path: '/api/nazwa', router }`, gdzie `router`
 * to `express.Router()`, a jego ścieżki są względne wobec `path`. Każdy `path` musi być inny.
 * Niepoprawny moduł przerywa start aplikacji.
 *
 * @param {string} [dir]
 * @returns {Promise<{ path: string, router: import('express').Router }[]>}
 */
export async function loadRoutes(dir = ROUTES_DIR) {
  const files = (await readdir(dir)).filter((name) => name.endsWith('.js')).sort();
  const routes = [];

  for (const file of files) {
    const { default: route } = await import(pathToFileURL(path.join(dir, file)).href);
    if (!API_PATH.test(route?.path) || typeof route.router?.handle !== 'function') {
      throw new Error(`${file}: wymagany jest export default { path: '/api/...', router }.`);
    }
    if (routes.some((other) => other.path === route.path)) {
      throw new Error(`${file}: ścieżka ${route.path} jest już używana przez inny moduł.`);
    }
    routes.push(route);
  }
  return routes;
}
