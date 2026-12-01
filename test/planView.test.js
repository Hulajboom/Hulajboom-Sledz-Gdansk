import assert from 'node:assert/strict';
import test from 'node:test';
import { planStopNumbers } from '../public/js/ui/planHelpers.js';

test('numery przystanków pomijają przejazdy i przerwy i zachowują kolejność planu', () => {
  assert.deepEqual(planStopNumbers([
    { type: 'activity', id: 'a' },
    { type: 'travel' },
    { type: 'break' },
    { type: 'activity', id: 'b' },
  ]), { a: 1, b: 2 });
});

test('pusty plan nie tworzy żadnych numerów ani punktów', () => {
  assert.deepEqual(planStopNumbers([]), {});
});
