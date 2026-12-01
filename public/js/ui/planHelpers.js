/** Stabilne numery przystanków; przejazdy i przerwy nie dostają numerów. */
export function planStopNumbers(items = []) {
  return Object.fromEntries(items.filter((item) => item.type === 'activity').map((item, index) => [item.id, index + 1]));
}
