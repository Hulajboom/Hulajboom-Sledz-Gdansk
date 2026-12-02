/*
 * Motyw ustawiony przed narysowaniem strony, żeby jasny motyw nie mignął przy starcie.
 * Zwykły skrypt (nie moduł) w <head>. Logika wyboru jest taka sama jak w theme.js.
 */
(function () {
  let saved = null;
  try {
    saved = localStorage.getItem('sledz-gdansk.theme');
  } catch {
    // Bez dostępu do pamięci przeglądarki decyduje ustawienie systemu.
  }
  const isDark = saved === 'dark'
    || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
})();
