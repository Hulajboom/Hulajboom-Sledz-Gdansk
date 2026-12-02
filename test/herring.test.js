/**
 * Inspektor Śledź: logo i „mówiący” śledź przy rozmowie z AI. Rozmowa jest atrapą; test nie
 * łączy się z siecią ani z ElevenLabs.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { installFakeDom } from './fakeDom.js';

let uninstall;
let ui;

before(async () => {
  uninstall = installFakeDom();
  const [herring, home] = await Promise.all([
    import('../public/js/ui/herring.js'),
    import('../public/js/ui/homeAssistant.js'),
  ]);
  ui = { ...herring, ...home };
});

after(() => uninstall());

const IDLE = {
  status: 'idle', mode: null, error: null, transcript: [], liveUser: '', liveAgent: '', agentReveal: null,
};

test('śledź: kreskówka z ruchomą szczęką, a każdy ma własny wzór tweedu na kapeluszu', () => {
  const first = ui.createHerring({ className: 'brand__mark' });
  const second = ui.createHerring();
  assert.equal(first.tagName, 'SVG');
  assert.equal(first.getAttribute('aria-hidden'), 'true');
  assert.equal(first.getAttribute('class'), 'herring brand__mark');
  // Rysunek, nie zdjęcie: nic nie jest pobierane z zewnątrz.
  assert.equal(first.querySelectorAll('image').length, 0);
  const jaw = first.querySelector('.herring__jaw');
  assert.ok(jaw, 'szczęka jest osobną grupą');
  assert.ok(jaw.querySelector('.herring__jaw-shape'));
  for (const part of ['.herring__mouth', '.herring__tongue', '.herring__eye', '.herring__brow', '.herring__hat']) {
    assert.ok(first.querySelector(part), part);
  }

  const patternId = (svg) => svg.querySelector('pattern').getAttribute('id');
  assert.notEqual(patternId(first), patternId(second));
  const hatFill = first.querySelector('.herring__hat-part').getAttribute('fill');
  assert.equal(hatFill, `url(#${patternId(first)})`);
});

test('rozmowa na mapie: śledź rusza pyskiem tylko wtedy, gdy asystent odpowiada', () => {
  let onChange;
  const assistantPanel = ui.createHomeAssistant(
    { onClose() {}, onFocus() {}, saveContext: () => ({}) },
    {
      createAssistant: (options) => {
        ({ onChange } = options);
        return { start() {}, stop() {}, sendText() {} };
      },
      createTools: () => ({}),
      agentConfig: async () => ({ enabled: true }),
    },
  );
  const herring = assistantPanel.element.querySelector('.assistant__herring');
  assert.ok(herring, 'śledź jest w nagłówku rozmowy');
  const isTalking = () => herring.classList.contains('is-talking');

  onChange({ ...IDLE, status: 'connected', mode: 'listening' });
  assert.equal(isTalking(), false, 'słucha, więc nie mówi');
  onChange({ ...IDLE, status: 'connected', mode: 'speaking' });
  assert.equal(isTalking(), true, 'mówi głosem');
  onChange({ ...IDLE, status: 'connected', mode: 'listening', transcript: [{ role: 'agent', text: 'Polecam koncert.' }], agentReveal: 3 });
  assert.equal(isTalking(), true, 'odpowiedź tekstowa odsłania się słowo po słowie');
  onChange({ ...IDLE, status: 'connected', mode: 'listening', transcript: [{ role: 'agent', text: 'Polecam koncert.' }] });
  assert.equal(isTalking(), false, 'skończył odpowiadać');
  onChange({ ...IDLE, status: 'idle', mode: 'speaking' });
  assert.equal(isTalking(), false, 'po rozmowie nie mówi');
});
