import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRobots, robotsFor } from '../server/core/robots.js';

const UA = 'HackathonCityGuide/0.1';
const rulesFor = (lines) => robotsFor(parseRobots(lines.join('\n')), UA);

function assertPaths(robots, expected) {
  for (const [path, allowed] of Object.entries(expected)) {
    assert.equal(robots.isAllowed(path), allowed, path);
  }
}

test('kilka User-agent tworzy jedną grupę, a nasza grupa zastępuje grupę *', () => {
  const robots = rulesFor([
    'User-agent: *', 'Disallow: /', '',
    'User-agent: InnyBot', '', '# komentarz', 'User-Agent: hackathoncityguide', 'Sitemap: https://x.example/s.xml',
    'Disallow: /prywatne # powód', 'Allow: /prywatne/jawne',
  ]);
  assertPaths(robots, { '/': true, '/prywatne': false, '/prywatne/jawne/1': true });
});

test('łączy wszystkie grupy z naszą nazwą i rozpoznaje wersję w nazwie', () => {
  const robots = rulesFor([
    'User-agent: HackathonCityGuide/0.1', 'Disallow: /a',
    'User-agent: Inny', 'Disallow: /b',
    'User-agent: HackathonCityGuide', 'Disallow: /c',
  ]);
  assertPaths(robots, { '/a': false, '/b': true, '/c': false });
});

test('podobna nazwa programu nie jest naszą grupą', () => {
  const robots = rulesFor(['User-agent: HackathonCityGuidePlus', 'Disallow: /', 'User-agent: *', 'Disallow: /x']);
  assertPaths(robots, { '/': true, '/x': false });
});

test('wygrywa najdłuższa reguła, a przy równej długości Allow', () => {
  const robots = rulesFor([
    'User-agent: *', 'Disallow: /wydarzenia', 'Allow: /wydarzenia/lista',
    'Disallow: /strona', 'Allow: /strona', 'Allow: /', 'Disallow:',
  ]);
  assertPaths(robots, { '/wydarzenia/1': false, '/wydarzenia/lista': true, '/strona': true, '/inne': true });
});

test('obsługuje * i $ oraz parametry zapytania', () => {
  const robots = rulesFor([
    'User-agent: *', 'Disallow: /*.pdf$', 'Disallow: /a/*/b', 'Disallow: /*?sort=', 'Disallow: /koniec$', 'Disallow: *druk',
  ]);
  assertPaths(robots, {
    '/plik.pdf': false, '/plik.pdf?x=1': true, '/a/1/2/b': false, '/a/b': true,
    '/lista?sort=data': false, '/lista?str=1': true, '/koniec': false, '/koniec/1': true, '/x/druk': false,
  });
});

test('porównuje zapis procentowy i polskie znaki w jednej postaci', () => {
  const robots = rulesFor(['User-agent: *', 'Disallow: /gdańsk', 'Disallow: /%7euser', 'Disallow: /a%2fb']);
  assertPaths(robots, {
    '/gda%C5%84sk': false, '/gda%c5%84sk/1': false, '/~user': false, '/a%2Fb': false, '/a/b': true,
  });
});

test('/robots.txt jest zawsze dozwolony, a zakaz bez ukośnika nadal jest zakazem', () => {
  assertPaths(rulesFor(['User-agent: *', 'Disallow: /']), { '/robots.txt': true, '/': false });
  assertPaths(rulesFor(['User-agent: *', 'Disallow: tajne', 'Allow: tajne']), { '/tajne/1': false });
});

test('pusty i niepoprawny plik niczego nie zabrania', () => {
  for (const content of ['', '<!doctype html><p>404</p>', 'Disallow: /', '\uFEFF']) {
    assert.equal(robotsFor(parseRobots(content), UA).isAllowed('/x'), true, content);
  }
});

test('Crawl-delay: największa poprawna wartość z naszych grup, bez przerywania grupy', () => {
  assert.equal(rulesFor(['User-agent: *', 'Crawl-delay: 2.5', 'Disallow: /x', 'Crawl-delay: 5']).crawlDelay, 5);
  assert.equal(rulesFor(['User-agent: *', 'Crawl-delay: -1', 'Crawl-delay: abc']).crawlDelay, null);
  assert.equal(rulesFor([
    'User-agent: *', 'Crawl-delay: 30', 'User-agent: HackathonCityGuide', 'Disallow:',
  ]).crawlDelay, 30);
  assert.equal(rulesFor([
    'User-agent: *', 'Disallow: /x', 'Crawl-delay: 30', 'User-agent: HackathonCityGuide', 'Disallow:',
  ]).crawlDelay, null);
});

test('złośliwy wzorzec nie spowalnia dopasowania', () => {
  const robots = rulesFor(['User-agent: *', `Disallow: /${'*a'.repeat(500)}b$`]);
  const started = performance.now();
  assert.equal(robots.isAllowed(`/${'a'.repeat(20_000)}`), true);
  assert.ok(performance.now() - started < 1000);
});
