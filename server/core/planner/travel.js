import { haversineKm, MAX_WALK_MINUTES, transitMinutes, walkMinutes } from '../geo.js';

/**
 * Szacowany odcinek między dwoma punktami. Dojście dłuższe niż 25 minut (albo niż
 * `maxWalkMin`, jeśli jest krótsze) zamieniamy na komunikację.
 *
 * @param {import('../geo.js').Point} from
 * @param {import('../geo.js').Point} to
 * @param {{ speedKmh: number, maxWalkMin?: number | null }} params
 * @returns {{ mode: 'walk' | 'transit', minutes: number, distanceKm: number }}
 *   `minutes: 0` oznacza to samo miejsce. `distanceKm` to odległość w linii prostej
 */
export function estimateTravel(from, to, { speedKmh, maxWalkMin = null }) {
  const distance = haversineKm(from, to);
  const distanceKm = Math.round(distance * 100) / 100;
  const walk = walkMinutes(distance, speedKmh);
  return walk <= Math.min(MAX_WALK_MINUTES, maxWalkMin ?? MAX_WALK_MINUTES)
    ? { mode: 'walk', minutes: walk, distanceKm }
    : { mode: 'transit', minutes: transitMinutes(distance), distanceKm };
}
