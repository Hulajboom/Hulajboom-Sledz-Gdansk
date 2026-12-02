import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ageGroupForAge, canUseElevenLabs, EMPTY_FRIENDS, EMPTY_PROFILE, parseFriends, parseProfile, prioritizeForProfile,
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

test('profile budget accepts 10 zł steps up to 100 zł and keeps older values', () => {
  const base = { start: null, interests: [], slow: false, stepFree: false, indoorOnly: false };
  for (const budget of [null, 0, 10, 20, 30, 50, 70, 100]) assert.equal(parseProfile(JSON.stringify({ ...base, budget })).budget, budget);
  for (const budget of [5, 110, '20']) assert.deepEqual(parseProfile(JSON.stringify({ ...base, budget })), EMPTY_PROFILE);
});

test('friends: only name, age group and known interests; anything broken is skipped as a whole', () => {
  const friend = { id: 'f1', name: ' Ola ', ageGroup: 'dorośli', interests: ['teatr'] };
  assert.deepEqual(parseFriends(JSON.stringify({ friends: [friend] })),
    { friends: [{ ...friend, name: 'Ola' }] });
  assert.deepEqual(parseFriends(JSON.stringify({ showDemo: false, friends: [friend] })),
    { friends: [{ ...friend, name: 'Ola' }] });
  assert.deepEqual(parseFriends(null), EMPTY_FRIENDS);
  for (const broken of [{ ...friend, name: '' }, { ...friend, ageGroup: '41' }, { ...friend, interests: ['obce'] }, { ...friend, id: '' }]) {
    assert.deepEqual(parseFriends(JSON.stringify({ friends: [broken] })), EMPTY_FRIENDS);
  }
});

test('new needs are optional in old profiles and must be true or false when present', () => {
  const base = { start: null, budget: null, interests: [], slow: false, stepFree: false, indoorOnly: false };
  assert.equal(Object.hasOwn(parseProfile(JSON.stringify(base)), 'inductionLoop'), false);
  const parsed = parseProfile(JSON.stringify({ ...base, inductionLoop: true }));
  assert.equal(parsed.inductionLoop, true);
  assert.deepEqual(parseProfile(JSON.stringify({ ...base, inductionLoop: 'tak' })), EMPTY_PROFILE);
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
