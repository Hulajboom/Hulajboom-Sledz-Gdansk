/**
 * Rozmowa z asystentem na Głównej: zastępuje listę propozycji, a mapa zostaje obok.
 *
 * Korzysta wyłącznie z publicznych funkcji `voice.js` (rozmowa i narzędzia ze strony AI).
 * Miejsca pokazujemy tylko z wyników narzędzi (id rekordów z API), nigdy z tekstu wypowiedzi.
 * Rozmowa zaczyna się dopiero po kliknięciu „Porozmawiaj” albo wysłaniu tekstu, a do kalendarza
 * nic nie trafia bez kliknięcia „Dodaj do kalendarza”.
 */
import { getAgentConfig } from '../api.js';
import {
  nextProposals, observeTools, pickActivities, proposalFromTool,
} from '../assistantProposals.js';
import { whenText } from '../facts.js';
import { getLanguage, t } from '../i18n.js';
import { state, subscribe } from '../state.js';
import { createClientTools, createVoiceAssistant } from '../voice.js';
import { createSaveControl } from './card.js';
import { bind, button, focusQuietly, h } from './dom.js';
import { createHerring } from './herring.js';
import { icon } from './icons.js';

const ERROR_KEYS = {
  microphone: 'ai.error.microphone',
  sdk: 'ai.error.sdk',
  connection: 'ai.error.connection',
  age: 'ai.error.ageRestricted',
};

/** Tekst ze źródła (tytuł, miejsce) jest po polsku i wstawiamy go tylko jako tekst. */
const sourceText = (text, props = {}) => h('span', { lang: 'pl', ...props, text });

/** Asystent mówi: głosem albo odsłaniając odpowiedź słowo po słowie. */
function isAgentTalking({ status, mode, liveAgent, agentReveal }) {
  return status === 'connected' && (mode === 'speaking' || Boolean(liveAgent) || agentReveal !== null);
}

function statusKey({ status, mode, error }, isEnabled) {
  if (isEnabled === false) return 'ai.disabled';
  if (status === 'error') return ERROR_KEYS[error] ?? 'ai.error.connection';
  if (status === 'connecting') return 'ai.status.connecting';
  if (status === 'connected') return mode === 'speaking' ? 'ai.status.speaking' : 'ai.status.listening';
  return 'ai.status.idle';
}

/** Ostatnia odpowiedź asystenta odsłania się w tempie mowy (`agentReveal`). */
function visibleLines({ transcript, liveUser, liveAgent, agentReveal }) {
  const lines = transcript.map(({ role, text }, index) => {
    const isLastAgent = role === 'agent' && index === transcript.length - 1 && agentReveal !== null;
    return { role, text: isLastAgent ? text.slice(0, agentReveal) : text };
  });
  if (liveAgent) lines.push({ role: 'agent', text: liveAgent });
  if (liveUser) lines.push({ role: 'user', text: liveUser });
  return lines.filter(({ text }) => text);
}

/**
 * @param {{
 *   onClose: () => void, zamknięcie panelu (rozmowa jest już zakończona)
 *   onFocus: (id: string) => void, podświetla miejsce na mapie
 *   saveContext: () => Parameters<typeof createSaveControl>[1],
 * }} options
 * @param {{ createAssistant?: typeof createVoiceAssistant, createTools?: typeof createClientTools,
 *   agentConfig?: typeof getAgentConfig }} [deps] podmieniane w testach
 * @returns {{ element: HTMLElement, open: () => void, close: () => void }}
 */
export function createHomeAssistant({ onClose, onFocus, saveContext }, deps = {}) {
  const {
    createAssistant = createVoiceAssistant,
    createTools = createClientTools,
    agentConfig = getAgentConfig,
  } = deps;
  /** @type {string[]} */
  let ids = [];
  const rejected = new Set();
  const liked = new Set();
  /** `null`, dopóki serwer nie powie, czy asystent jest włączony. */
  let isEnabled = null;
  let snapshot = {
    status: 'idle', mode: null, error: null, transcript: [], liveUser: '', liveAgent: '', agentReveal: null,
  };

  // Na Głównej narzędzia nie przełączają ekranu (`confirmView`), tylko zgłaszają propozycje.
  const tools = observeTools(createTools({ confirmView: () => {} }), (name, input, reply) => {
    const proposal = proposalFromTool(name, input, reply);
    // Plan dnia przenosimy do Kalendarza, więc na Głównej pokazujemy tylko miejsca.
    if (!proposal || proposal.kind === 'plan') return;
    ids = nextProposals(ids, proposal, rejected);
    if (ids[0]) onFocus(ids[0]);
    renderProposals();
  });
  const assistant = createAssistant({
    onChange: (next) => {
      snapshot = next;
      render();
    },
  }, { tools });

  const titleId = 'assistant-title';
  const heading = h('h3', { id: titleId, class: 'assistant__title', tabindex: '-1', text: () => t('ai.barLabel') });
  // Inspektor Śledź przy rozmowie na mapie; rusza pyskiem, gdy odpowiada.
  const herring = createHerring({ className: 'assistant__herring' });
  const end = button({ label: () => t('ai.stop'), icon: 'close', on: { click: close } });
  end.classList.add('button--small');
  const status = h('p', { class: 'assistant__status', role: 'status' });
  const log = h('ol', { class: 'assistant__log', role: 'log', 'aria-label': () => t('ai.transcript') });
  const proposals = h('div', { class: 'assistant__proposals', tabindex: '-1' });
  const talk = button({
    label: () => t('ai.start'),
    icon: 'mic',
    variant: 'primary',
    on: {
      click: () => {
        if (talk.getAttribute('aria-disabled') === 'true') return;
        assistant.start();
      },
    },
  });
  const input = h('input', {
    id: 'assistant-text',
    class: 'control',
    type: 'text',
    autocomplete: 'off',
    placeholder: () => t('ai.placeholder'),
  });
  const form = h(
    'form',
    {
      class: 'assistant__form',
      novalidate: true,
      on: {
        submit: (event) => {
          event.preventDefault();
          const text = input.value.trim();
          if (!text || isEnabled === false) return;
          input.value = '';
          assistant.startWithText(text);
        },
      },
    },
    h('label', { class: 'label', for: input.id, text: () => t('ai.textLabel') }),
    h('div', { class: 'assistant__row' }, input, button({ label: () => t('ai.send'), type: 'submit' })),
  );

  const element = h(
    'section',
    { class: 'assistant', 'aria-labelledby': titleId, hidden: true },
    h('div', { class: 'assistant__head' }, herring, heading, end),
    status,
    log,
    proposals,
    h('div', { class: 'assistant__controls' }, talk, form),
  );

  function render() {
    bind(status, 'text', () => t(statusKey(snapshot, isEnabled)));
    herring.classList.toggle('is-talking', isAgentTalking(snapshot));
    const busy = snapshot.status === 'connecting';
    talk.hidden = snapshot.status === 'connected';
    bind(talk, 'aria-disabled', busy || isEnabled === false ? 'true' : null);
    log.replaceChildren(...visibleLines(snapshot).map(({ role, text }) => h(
      'li',
      { class: `assistant__line assistant__line--${role}` },
      h('span', { class: 'assistant__who', text: () => `${t(role === 'user' ? 'ai.you' : 'ai.agent')}: ` }),
      h('span', { text }),
    )));
    log.scrollTop = log.scrollHeight;
  }

  function proposalItem(activity) {
    const titleIdOf = `assistant-proposal-${activity.id}`;
    const isLiked = liked.has(activity.id);
    const save = isLiked ? createSaveControl(activity, saveContext(), { describedBy: titleIdOf }) : null;
    return h(
      'li',
      { class: 'proposal' },
      h(
        'button',
        { type: 'button', class: 'proposal__title', on: { click: () => onFocus(activity.id) } },
        icon('pin'),
        sourceText(activity.title, { id: titleIdOf }),
      ),
      activity.kind === 'event'
        && h('p', { class: 'proposal__meta tabular', text: () => whenText(activity, getLanguage(), state.today) }),
      activity.venueName && h('p', { class: 'proposal__meta' }, sourceText(activity.venueName)),
      isLiked
        ? [save?.button, save?.note]
        : h(
          'div',
          { class: 'proposal__ask', role: 'group', 'aria-labelledby': `${titleIdOf}-ask ${titleIdOf}` },
          h('p', { id: `${titleIdOf}-ask`, class: 'proposal__question', text: () => t('results.assistant.like') }),
          smallButton(() => t('results.assistant.yes'), 'check', () => like(activity.id)),
          smallButton(() => t('results.assistant.no'), 'close', () => reject(activity.id)),
        ),
    );
  }

  function smallButton(label, iconName, onClick) {
    const control = button({ label, icon: iconName, on: { click: onClick } });
    control.classList.add('button--small');
    return control;
  }

  function like(id) {
    liked.add(id);
    onFocus(id);
    renderProposals();
    // Przycisk „Tak” zniknął; fokus przechodzi na „Dodaj do kalendarza”.
    proposals.querySelector(`[aria-describedby="assistant-proposal-${CSS.escape(id)}"]`)?.focus();
  }

  function reject(id) {
    rejected.add(id);
    ids = ids.filter((item) => item !== id);
    renderProposals();
    focusQuietly(proposals);
  }

  function renderProposals() {
    const activities = pickActivities(ids, state.results.items);
    // `replaceChildren` wstawiłby `false` jako tekst, więc puste części odrzucamy.
    proposals.replaceChildren(...[
      activities.length > 0 && h('h4', { class: 'assistant__subtitle', text: () => t('results.assistant.proposals') }),
      activities.length > 0 && h('ul', { class: 'proposals', role: 'list' }, activities.map(proposalItem)),
    ].filter(Boolean));
  }

  subscribe(['results'], renderProposals);
  subscribe(['calendar'], renderProposals);

  function open() {
    element.hidden = false;
    render();
    renderProposals();
    focusQuietly(heading);
    if (isEnabled !== null) return;
    agentConfig()
      .then(({ enabled }) => { isEnabled = enabled; })
      .catch(() => { isEnabled = false; })
      .finally(render);
  }

  function close() {
    if (element.hidden) return;
    assistant.stop();
    element.hidden = true;
    onClose();
  }

  return { element, open, close };
}
