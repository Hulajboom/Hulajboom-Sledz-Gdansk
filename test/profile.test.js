import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ageGroupForAge, canUseElevenLabs, parseProfile, prioritizeForProfile,
} from '../public/js/profile.js';

test('age maps to the agreed categories and is never needed as stored profile data', () => {
  for (const [age, group] of [
    [0, 'dzieci'], [12, 'dzieci'], [13, 'młodzież'], [17, 'młodzież'],
    [18, 'dorośli'], [59, 'dorośli'], [60, 'seniorzy'], [120, 'seniorzy'],
  ]) assert.equal(ageGroupForAge(age), group);

  for (const age of [-1, 121, 18.5, '18', null]) assert.equal(ageGroupForAge(age), null);
});

test('ElevenLabs is available only to adult and senior age groups', () => {
  assert.equal(canUseElevenLabs('dzieci'), false);
  assert.equal(canUseElevenLabs('młodzież'), false);
  assert.equal(canUseElevenLabs('dorośli'), true);
  assert.equal(canUseElevenLabs('seniorzy'), true);
  assert.equal(canUseElevenLabs(null), false);
});

test('profile parsing retains existing preferences and stores only an age category', () => {
  const parsed = parseProfile(JSON.stringify({
    start: null,
    budget: 50,
    interests: ['muzyka'],
    slow: false,
    stepFree: true,
    indoorOnly: false,
    ageGroup: 'dorośli',
    preferredName: 'Tadeusz',
    simpleMode: true,
    setupComplete: true,
    otherInterests: ['jazz'],
  }));

  assert.equal(parsed.budget, 50);
  assert.deepEqual(parsed.interests, ['muzyka']);
  assert.equal(parsed.stepFree, true);
  assert.equal(parsed.ageGroup, 'dorośli');
  assert.equal(parsed.preferredName, 'Tadeusz');
  assert.equal(parsed.simpleMode, true);
  assert.deepEqual(parsed.otherInterests, ['jazz']);
  assert.equal(Object.hasOwn(parsed, 'age'), false);
});

test('legacy profiles keep their saved preferences while remaining unconfigured', () => {
  const parsed = parseProfile(JSON.stringify({
    start: null,
    budget: 0,
    interests: ['teatr'],
    slow: true,
    stepFree: false,
    indoorOnly: false,
  }));

  assert.equal(parsed.budget, 0);
  assert.deepEqual(parsed.interests, ['teatr']);
  assert.equal(parsed.slow, true);
  assert.equal(parsed.ageGroup, undefined);
});

test('age group moves matching events first and keeps every other event in order', () => {
  const items = [
    { id: 'a', audience: ['dorośli'] },
    { id: 'b', audience: null },
    { id: 'c', audience: ['młodzież'] },
    { id: 'd', audience: [] },
  ];
  const order = (ageGroup) => prioritizeForProfile(items, { ageGroup }).map(({ id }) => id);

  assert.deepEqual(order('młodzież'), ['c', 'a', 'b', 'd']);
  assert.deepEqual(order('dorośli'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(order(null), ['a', 'b', 'c', 'd']);
});
