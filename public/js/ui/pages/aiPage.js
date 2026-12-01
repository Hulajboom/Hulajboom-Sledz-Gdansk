/**
 * Strona „Asystent AI” i pasek rozmowy widoczny na każdej stronie (PROMPT §7, SPEC §5–6).
 * Logika rozmowy jest w voice.js. Bez ustawień na serwerze strona tylko o tym informuje,
 * a reszta aplikacji działa bez zmian.
 */
import { getAgentConfig } from '../../api.js';
import { showSection } from '../../flow.js';
import { t } from '../../i18n.js';
import { createVoiceAssistant } from '../../voice.js';
import { announce, bind, button, h } from '../dom.js';
import { icon } from '../icons.js';
import { message } from '../messages.js';

const ERROR_KEYS = {
  microphone: 'ai.error.microphone',
  sdk: 'ai.error.sdk',
  connection: 'ai.error.connection',
};

/** Tekst stanu rozmowy. */
function statusText({ status, mode, error }) {
  if (status === 'connecting') return t('ai.status.connecting');
  if (status === 'error') return t(ERROR_KEYS[error] ?? ERROR_KEYS.connection);
  if (status === 'connected') return t(mode === 'speaking' ? 'ai.status.speaking' : 'ai.status.listening');
  return t('ai.status.idle');
}

/** Wiersz napisów: kto mówi i co. Treść wstawiamy jako tekst, nigdy jako HTML. */
function transcriptRow({ role, text }) {
  return h(
    'li',
    { class: `transcript__row transcript__row--${role}` },
    h('span', { class: 'transcript__who', text: () => t(role === 'user' ? 'ai.you' : 'ai.agent') }),
    h('span', { class: 'transcript__text', text }),
  );
}

/** @returns {{ element: HTMLElement, refresh?: () => void }} */
export function createAiPage() {
  let snapshot = { status: 'idle', mode: null, error: null, transcript: [] };
  let enabled = null;

  const status = h('p', { class: 'voice-status', role: 'status', text: () => statusText(snapshot) });
  const transcript = h('ol', { class: 'transcript', 'aria-live': 'polite', 'aria-relevant': 'additions' });
  const empty = h('p', { class: 'hint', text: () => t('ai.transcriptEmpty') });
  const textInput = h('input', {
    id: 'ai-text', class: 'control', type: 'text', maxlength: '500', autocomplete: 'off', disabled: true,
  });
  const sendButton = button({ label: () => t('ai.send'), type: 'submit', disabled: true });
  const startButton = button({ label: () => t('ai.start'), icon: 'ai', variant: 'primary' });
  const stopButton = button({ label: () => t('ai.stop'), icon: 'close', hidden: true });

  // Pasek na dole ekranu: rozmowa trwa także wtedy, gdy agent przełącza widok wyników.
  const barCaption = h('p', { class: 'voice-bar__caption', 'aria-live': 'polite' });
  const barStatus = h('p', { class: 'voice-bar__status', text: () => statusText(snapshot) });
  const barStop = button({ label: () => t('ai.stop'), icon: 'close', variant: 'plain' });
  const barOpen = button({ label: () => t('ai.showConversation'), variant: 'plain', on: { click: () => showSection('ai') } });
  const bar = h(
    'div',
    { class: 'voice-bar', role: 'region', 'aria-label': () => t('ai.barLabel'), hidden: true },
    h('div', { class: 'voice-bar__text' }, barStatus, barCaption),
    h('div', { class: 'voice-bar__actions' }, barOpen, barStop),
  );
  document.body.append(bar);

  function render(next) {
    const previousStatus = snapshot.status;
    snapshot = next;
    const active = next.status === 'connecting' || next.status === 'connected';
    bind(status, 'text', () => statusText(snapshot));
    bind(barStatus, 'text', () => statusText(snapshot));
    startButton.hidden = active;
    stopButton.hidden = !active;
    textInput.disabled = next.status !== 'connected';
    sendButton.disabled = next.status !== 'connected';
    bar.hidden = !active;

    transcript.replaceChildren(...next.transcript.map(transcriptRow));
    empty.hidden = next.transcript.length > 0;
    const lastAgent = [...next.transcript].reverse().find(({ role }) => role === 'agent');
    barCaption.textContent = lastAgent?.text ?? '';
    if (previousStatus !== next.status && next.status === 'error') announce(statusText(next));
  }

  const assistant = createVoiceAssistant({ onChange: render });
  startButton.addEventListener('click', () => assistant.start());
  stopButton.addEventListener('click', () => assistant.stop());
  barStop.addEventListener('click', () => assistant.stop());

  const form = h(
    'form',
    {
      class: 'voice-form',
      on: {
        submit: (event) => {
          event.preventDefault();
          if (assistant.sendText(textInput.value)) textInput.value = '';
        },
      },
    },
    h('label', { class: 'label', for: 'ai-text', text: () => t('ai.textLabel') }),
    h('div', { class: 'voice-form__row' }, textInput, sendButton),
  );

  const disabledNotice = message('info', h('p', { text: () => t('ai.disabled') }));
  const panel = h(
    'div',
    { class: 'voice-panel', hidden: true },
    h('p', { class: 'hint', text: () => t('ai.microphoneNote') }),
    h('div', { class: 'button-row' }, startButton, stopButton),
    status,
    h('h3', { class: 'label', text: () => t('ai.transcript') }),
    empty,
    transcript,
    form,
  );
  disabledNotice.hidden = true;

  getAgentConfig()
    .then(({ enabled: value }) => { enabled = value; })
    .catch(() => { enabled = false; })
    .finally(() => {
      panel.hidden = !enabled;
      disabledNotice.hidden = enabled;
    });

  const element = h(
    'section',
    { class: 'view view--form', 'aria-labelledby': 'ai-title' },
    h('div', { class: 'page-title' }, icon('ai'), h('h2', { id: 'ai-title', class: 'title', tabindex: '-1', text: () => t('ai.title') })),
    h('p', { text: () => t('ai.text') }),
    disabledNotice,
    panel,
    h(
      'div',
      { class: 'button-row' },
      button({ label: () => t('page.back'), icon: 'back', on: { click: () => showSection('home') } }),
    ),
  );
  return { element };
}
