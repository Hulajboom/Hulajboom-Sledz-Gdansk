/**
 * Dane zapisane tylko na tym urządzeniu (`localStorage`): profil, znajomi i kalendarz.
 * Serwer ich nie przechowuje. Funkcje zapisu zwracają, czy zapis naprawdę się udał.
 */
import { parseEvents, sortEvents, toSavedEvent } from './calendar.js';
import { EMPTY_PROFILE, keepAgeGroup, parseFriends, parseProfile } from './profile.js';
import { state, update } from './state.js';

const PROFILE_KEY = 'sledz-gdansk.profile';
const CALENDAR_KEY = 'sledz-gdansk.calendar';
const FRIENDS_KEY = 'sledz-gdansk.friends';

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** @param {string} key @param {string | null} value `null` usuwa zapis @returns {boolean} */
function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Wczytuje dane przy starcie aplikacji. */
export function loadUserData() {
  update({
    profile: parseProfile(read(PROFILE_KEY)),
    calendar: parseEvents(read(CALENDAR_KEY)),
  });
}

/** Inna karta tej samej aplikacji mogła zmienić dane. Bez tego nadpisalibyśmy jej zapis. */
export function watchUserData() {
  addEventListener('storage', ({ key }) => {
    // `null` oznacza wyczyszczenie całej pamięci.
    if (key === null || [PROFILE_KEY, CALENDAR_KEY].includes(key)) loadUserData();
  });
}

/** @param {import('./profile.js').Profile} profile @returns {boolean} */
export function saveProfile(profile) {
  // Wiek podaje się raz; wywiad, głos i Profil nie mogą go później zmienić (`keepAgeGroup`).
  const next = keepAgeGroup(state.profile, profile);
  if (!write(PROFILE_KEY, JSON.stringify(next))) return false;
  update({ profile: next });
  return true;
}

/** @returns {import('./profile.js').Friends} */
export function loadFriends() {
  return parseFriends(read(FRIENDS_KEY));
}

/** @param {import('./profile.js').Friends} friends @returns {boolean} */
export function saveFriends(friends) {
  return write(FRIENDS_KEY, JSON.stringify(friends));
}

function saveCalendar(events) {
  if (!write(CALENDAR_KEY, JSON.stringify(events))) return false;
  update({ calendar: events });
  return true;
}

/**
 * @param {import('./facts.js').Activity} activity
 * @returns {'saved' | 'exists' | 'noDate' | 'failed'}
 */
export function saveEvent(activity) {
  if (state.calendar.some(({ id }) => id === activity.id)) return 'exists';
  const event = toSavedEvent(activity, state.today);
  if (!event) return 'noDate';
  return saveCalendar(sortEvents([...state.calendar, event])) ? 'saved' : 'failed';
}

/** @param {string} id @returns {boolean} */
export function removeEvent(id) {
  return saveCalendar(state.calendar.filter((event) => event.id !== id));
}

/** Usuwa profil (ze znajomymi) i kalendarz. Język to ustawienie, więc zostaje. @returns {boolean} */
export function clearUserData() {
  const results = [write(PROFILE_KEY, null), write(CALENDAR_KEY, null), write(FRIENDS_KEY, null)];
  // Stan ma odpowiadać temu, co naprawdę zostało na urządzeniu.
  update({
    profile: results[0] ? EMPTY_PROFILE : state.profile,
    calendar: results[1] ? [] : state.calendar,
  });
  return results.every(Boolean);
}
