/**
 * Strona „Asystent AI” i miniaturowy szklany wskaźnik rozmowy poza sekcją AI.
 * Logika rozmowy jest w voice.js. Bez ustawień na serwerze strona tylko o tym informuje,
 * a reszta aplikacji działa bez zmian.
 */
import * as actions from '../../actions.js';
import { getAgentConfig, parseQuestion } from '../../api.js';
import { showSection } from '../../flow.js';
import { formatPrice, getLanguage, t, translate } from '../../i18n.js';
import { chooseLanguage } from '../../language.js';
import { EMPTY_PROFILE } from '../../profile.js';
import { detectSpeechLanguage } from '../../speechLanguage.js';
import { state, subscribe } from '../../state.js';
import { saveProfile } from '../../userData.js';
import {
  computeDurationMinutes, createClientTools, createDictation, createVoiceAssistant,
  extractPreferences, formatPreferencesContext, mergeParsedPreferences, REVEAL_CHAR_MS,
} from '../../voice.js';
import { announce, bind, button, h } from '../dom.js';
import { icon } from '../icons.js';
import { message } from '../messages.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ERROR_KEYS = {
  microphone: 'ai.error.microphone',
  sdk: 'ai.error.sdk',
  connection: 'ai.error.connection',
  dictation: 'ai.error.dictation',
  age: 'ai.error.ageRestricted',
};

const PROPOSAL_OPEN_KEYS = {
  map: 'ai.proposal.openMap',
  list: 'ai.proposal.openList',
  plan: 'ai.proposal.openPlan',
};

function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours > 0 && rest > 0) return t('ai.profile.durationHoursMin', { hours, minutes: rest });
  if (hours > 0) return t('ai.profile.durationHours', { hours });
  return t('ai.profile.durationMin', { minutes: rest });
}

/** Buduje listę widocznych, półprzezroczystych wierszy profilu dla lewego dolnego rogu ekranu AI. */
function profileHudEntries(prefs, profile = state.profile) {
  if (!prefs) return [];
  const entries = [];
  if (profile?.ageGroup) {
    entries.push(['age', t('profile.ageGroup', { group: t(`profile.age.${profile.ageGroup}`) })]);
  }
  if (prefs.district) {
    entries.push(['start', t('ai.profile.start', { value: prefs.district })]);
  }
  const allActivities = [
    ...(prefs.interests ?? []).map((id) => t(`category.${id}`)),
    ...(profile?.otherInterests ?? []),
  ];
  if (allActivities.length > 0) {
    entries.push(['activity', t('ai.profile.activity', { value: [...new Set(allActivities)].join(', ') })]);
  }
  if (prefs.from) {
    const hoursValue = prefs.to ? `${prefs.from}\u2013${prefs.to}` : t('ai.profile.hoursFrom', { from: prefs.from });
    entries.push(['hours', t('ai.profile.hours', { value: hoursValue })]);
  }
  if (prefs.durationMinutes) {
    entries.push(['duration', t('ai.profile.duration', { value: formatDuration(prefs.durationMinutes) })]);
  }
  if (typeof prefs.budget === 'number') {
    const budgetValue = prefs.budget === 0
      ? t('profile.freeOnly')
      : t('profile.upTo', { amount: formatPrice(prefs.budget) });
    entries.push(['budget', t('ai.profile.budget', { value: budgetValue })]);
  }
  const needs = [
    prefs.slow && t('profile.slow'),
    prefs.stepFree && t('profile.stepFree'),
    prefs.indoorOnly && t('profile.indoor'),
  ].filter(Boolean);
  if (needs.length > 0) {
    entries.push(['needs', t('ai.profile.needs', { value: needs.join(', ') })]);
  }
  return entries;
}

function inspectorContext(currentPrefs = null) {
  const prefs = currentPrefs ?? extractPreferences(state.results?.params ?? state.search?.params, state.profile);
  return [
    `persona: ${t('ai.tagline')}.`,
    formatPreferencesContext(prefs, state.today),
    'Reply aloud in the user language (pl/uk/en). Follow the system prompt and tool results strictly.',
  ].join(' ');
}

/** Tekst stanu rozmowy (używany przy łączeniu i błędach). */
function statusText({ status, mode, error }) {
  if (status === 'connecting') return t('ai.status.connecting');
  if (status === 'error') return t(ERROR_KEYS[error] ?? ERROR_KEYS.connection);
  if (status === 'connected') return t(mode === 'speaking' ? 'ai.status.speaking' : 'ai.status.listening');
  return t('ai.status.idle');
}

/** Pytanie w propozycji przełączenia widoku w czacie. */
function proposalText(proposal) {
  if (proposal.view === 'map') {
    return proposal.title ? t('ai.proposal.mapItem', { title: proposal.title }) : t('ai.proposal.map');
  }
  if (proposal.view === 'plan') return t('ai.proposal.plan');
  return t('ai.proposal.list');
}

/** Ikona 3 kropeczek cyklicznie zmieniających się 1 → 2 → 3 → 1. */
function cyclingDots(extraClass = '') {
  return h(
    'span',
    { class: `ai-dots${extraClass ? ` ${extraClass}` : ''}`, 'aria-hidden': 'true' },
    h('span', { class: 'ai-dots__dot ai-dots__dot--1' }),
    h('span', { class: 'ai-dots__dot ai-dots__dot--2' }),
    h('span', { class: 'ai-dots__dot ai-dots__dot--3' }),
  );
}

/**
 * Neonowa obwódka SVG dla pola tekstowego: dwie symetryczne nitki startujące z lewego
 * dolnego rogu, spotykające się w prawym górnym rogu i odbijające się z powrotem.
 */
function createNeonBorder() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ai-composer__neon');
  svg.setAttribute('viewBox', '0 0 400 132');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const paths = [
    'M 10 122 Q 2 114 2 102 L 2 30 Q 2 2 30 2 L 370 2 Q 382 2 390 10',
    'M 10 122 Q 18 130 30 130 L 370 130 Q 398 130 398 102 L 398 30 Q 398 18 390 10',
  ];
  for (const d of paths) {
    const pathEl = document.createElementNS(SVG_NS, 'path');
    pathEl.setAttribute('class', 'ai-composer__neon-path');
    pathEl.setAttribute('d', d);
    pathEl.setAttribute('pathLength', '100');
    svg.append(pathEl);
  }
  return svg;
}

/** Klonuje logo Śledzia z nagłówka do małego pływającego wskaźnika. */
function cloneLogo() {
  const source = document.querySelector('.brand__mark');
  if (!source) return null;
  const copy = source.cloneNode(true);
  copy.setAttribute('class', 'brand__mark voice-pill__logo');
  return copy;
}

/** Wiersz napisów: kto mówi i co. Treść wstawiamy jako tekst, nigdy jako HTML. */
function transcriptRow({ role, text, live = false, speaking = false }) {
  const rowClass = `transcript__row transcript__row--${role}${live ? ' transcript__row--live' : ''}`;
  const head = h(
    'span',
    { class: 'transcript__head' },
    h('span', { class: 'transcript__who', text: () => t(role === 'user' ? 'ai.you' : 'ai.agent') }),
    role === 'agent' && speaking && cyclingDots('ai-dots--agent'),
  );
  return h('li', { class: rowClass }, head, h('span', { class: 'transcript__text', text }));
}

/** @returns {{ element: HTMLElement, refresh?: () => void }} */
export function createAiPage() {
  let snapshot = {
    status: 'idle',
    mode: null,
    error: null,
    transcript: [],
    liveUser: '',
    liveAgent: '',
    agentReveal: null,
    inputLevel: 0,
    micMuted: false,
  };
  let enabled = null;
  let userScrolledUp = false;
  let hintsDismissed = false;
  let pendingProposal = null;
  /** Propozycja zmiany języka: najwyżej raz na rozmowę dla danego języka. */
  let languageOffer = null;
  const offeredLanguages = new Set();
  let checkedMessages = 0;
  let dictationState = { active: false, text: '', level: 0, error: null };

  const status = h('p', { class: 'voice-status', role: 'status', hidden: true, text: () => statusText(snapshot) });
  const scrollHint = h('p', { class: 'ai-chat__hint', hidden: true, text: () => t('ai.scrollHistory') });
  const transcript = h('ol', {
    class: 'transcript ai-transcript',
    tabindex: '0',
    'aria-live': 'polite',
    'aria-relevant': 'additions text',
    'aria-label': () => t('ai.transcript'),
    on: {
      scroll: () => {
        const distanceFromBottom = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight;
        userScrolledUp = distanceFromBottom > 24;
      },
    },
  });

  const proposalMessage = h('p', { class: 'ai-proposal__text' });
  const proposalOpen = button({
    label: () => t(PROPOSAL_OPEN_KEYS[pendingProposal?.view] ?? 'ai.proposal.openMap'),
    variant: 'primary',
    on: {
      click: () => {
        const chosen = pendingProposal;
        if (!chosen) return;
        clearProposal();
        assistant.setPaused(true);
        actions.openResults(chosen.view, chosen.id);
      },
    },
  });
  const proposalStay = button({
    label: () => t('ai.proposal.stay'),
    variant: 'secondary',
    on: {
      click: () => {
        if (!pendingProposal) return;
        clearProposal();
        assistant.sendContext('user_stayed_in_chat');
      },
    },
  });
  const proposalCard = h(
    'div',
    { class: 'ai-proposal', role: 'group', hidden: true },
    proposalMessage,
    h('div', { class: 'ai-proposal__actions' }, proposalOpen, proposalStay),
  );

  // Tekst propozycji jest w języku rozmówcy, a nie w bieżącym języku aplikacji.
  const languageMessage = h('p', { class: 'ai-proposal__text' });
  const languageSwitch = button({
    label: () => (languageOffer ? translate(languageOffer, 'ai.language.switch') : ''),
    variant: 'primary',
    on: {
      click: () => {
        const lang = languageOffer;
        if (!lang) return;
        clearLanguageOffer();
        chooseLanguage(lang);
        assistant.sendContext(`ui_language: ${lang}`);
      },
    },
  });
  const languageDismiss = button({
    label: () => (languageOffer ? translate(languageOffer, 'ai.language.dismiss') : ''),
    variant: 'secondary',
    on: { click: () => clearLanguageOffer() },
  });
  const languageCard = h(
    'div',
    { class: 'ai-proposal ai-language', role: 'group', hidden: true },
    languageMessage,
    h('div', { class: 'ai-proposal__actions' }, languageSwitch, languageDismiss),
  );

  const chatBox = h('div', { class: 'ai-chat', hidden: true }, scrollHint, transcript, proposalCard, languageCard);

  const hints = h(
    'ul',
    { class: 'ai-hints', 'aria-hidden': 'true' },
    h('li', { text: () => t('ai.prompt1') }),
    h('li', { text: () => t('ai.prompt2') }),
    h('li', { text: () => t('ai.prompt3') }),
  );

  const textInput = h('textarea', {
    id: 'ai-text',
    class: 'ai-composer__input',
    rows: '3',
    maxlength: '500',
    autocomplete: 'off',
    on: {
      pointerdown: () => {
        if (dictation.active) dictation.stop();
      },
      focus: () => {
        if (dictation.active) dictation.stop();
      },
      input: () => {
        if (dictation.active) dictation.stop();
        syncComposer();
        if (isConversationActive() && !snapshot.micMuted) {
          assistant.setMicMuted(true);
        }
      },
      keydown: (event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          form.requestSubmit();
        }
      },
    },
  });

  const sendButton = button({ label: () => t('ai.send'), type: 'submit', variant: 'secondary', disabled: true });
  sendButton.classList.add('ai-composer__send');

  const composerField = h(
    'div',
    { class: 'ai-composer__field' },
    createNeonBorder(),
    textInput,
    hints,
    sendButton,
  );

  const talkLead = h('span', { class: 'ai-talk__lead', text: () => t('ai.talkLead') });
  const levelDots = [
    h('span', { class: 'ai-level-dots__dot' }),
    h('span', { class: 'ai-level-dots__dot' }),
    h('span', { class: 'ai-level-dots__dot' }),
  ];
  const levelMeter = h('span', { class: 'ai-level-dots', 'aria-hidden': 'true', hidden: true }, ...levelDots);
  const micIcon = icon('mic');
  const talkButton = h(
    'button',
    {
      type: 'button',
      class: 'button button--primary ai-mic-button',
      'aria-label': () => t('ai.start'),
      title: () => t('ai.start'),
    },
    micIcon,
    levelMeter,
  );
  const stopButton = h(
    'button',
    {
      type: 'button',
      class: 'button button--secondary ai-mic-button ai-mic-button--stop',
      'aria-label': () => t('ai.stop'),
      title: () => t('ai.stop'),
      hidden: true,
    },
    icon('close'),
  );

  // Miniaturowy szklany push-up w prawym dolnym rogu — widoczny tylko poza sekcją AI podczas aktywnej rozmowy.
  const pillBack = h(
    'button',
    {
      type: 'button',
      class: 'button button--secondary voice-pill__back',
      'aria-label': () => t('ai.showConversation'),
      title: () => t('ai.showConversation'),
      on: { click: () => showSection('ai') },
    },
    icon('back'),
  );
  const pill = h(
    'div',
    { class: 'voice-bar voice-pill', role: 'region', 'aria-label': () => t('ai.barLabel'), hidden: true },
    cloneLogo(),
    h(
      'p',
      { class: 'voice-pill__text' },
      h('span', { text: () => t('ai.interacting') }),
      cyclingDots('ai-dots--inline'),
    ),
    pillBack,
  );
  document.body.append(pill);

  function isConversationActive() {
    return snapshot.status === 'connecting' || snapshot.status === 'connected';
  }

  function syncPillVisibility() {
    const onAiView = state.view === 'ai';
    pill.hidden = !isConversationActive() || onAiView;
    if (!isConversationActive()) return;
    if (!onAiView && !snapshot.paused) assistant?.setPaused(true);
    else if (onAiView && snapshot.paused) assistant?.setPaused(false);
  }

  subscribe(['view'], syncPillVisibility);

  function syncComposer() {
    const hasText = textInput.value.length > 0;
    hints.hidden = hintsDismissed || hasText;
    bind(textInput, 'placeholder', hintsDismissed ? () => t('ai.placeholder') : null);
    sendButton.disabled = textInput.value.trim().length === 0;
    composerField.classList.toggle('ai-composer__field--has-text', hasText);
  }

  function updateLevelDots(level, listening) {
    levelMeter.hidden = !listening;
    if (!listening) return;
    const weights = [0.72, 1, 0.82];
    const thresholds = [0.06, 0.24, 0.5];
    levelDots.forEach((dot, idx) => {
      const intensity = Math.max(0, Math.min(1, (level - thresholds[idx]) / 0.45));
      const scale = 0.72 + intensity * 0.68 * weights[idx];
      dot.style.transform = `scale(${scale.toFixed(2)})`;
      dot.style.opacity = (0.52 + intensity * 0.48).toFixed(2);
    });
  }

  function renderProposal() {
    if (!pendingProposal) {
      proposalCard.hidden = true;
      return;
    }
    bind(proposalMessage, 'text', () => proposalText(pendingProposal));
    bind(proposalOpen.querySelector('span'), 'text', () => t(PROPOSAL_OPEN_KEYS[pendingProposal.view] ?? 'ai.proposal.openMap'));
    proposalCard.hidden = false;
    chatBox.hidden = false;
  }

  function showProposal(proposal) {
    pendingProposal = proposal;
    renderProposal();
  }

  function clearProposal() {
    pendingProposal = null;
    proposalCard.hidden = true;
    chatBox.hidden = transcript.childElementCount === 0 && !languageOffer;
  }

  function showLanguageOffer(lang) {
    languageOffer = lang;
    const question = translate(lang, 'ai.language.offer');
    languageCard.lang = lang;
    languageCard.setAttribute('aria-label', question);
    bind(languageMessage, 'text', question);
    bind(languageSwitch.querySelector('span'), 'text', translate(lang, 'ai.language.switch'));
    bind(languageDismiss.querySelector('span'), 'text', translate(lang, 'ai.language.dismiss'));
    languageCard.hidden = false;
    chatBox.hidden = false;
    announce(question);
  }

  function clearLanguageOffer() {
    languageOffer = null;
    languageCard.hidden = true;
  }

  /**
   * Sprawdza nowe wypowiedzi użytkownika. Gdy mówi w innym obsługiwanym języku niż aplikacja,
   * proponuje zmianę. Język zmienia się dopiero po kliknięciu; „Nie, dziękuję” nie wraca.
   */
  function checkSpokenLanguage(messages) {
    if (messages.length < checkedMessages) checkedMessages = 0;
    for (const { role, text } of messages.slice(checkedMessages)) {
      const lang = role === 'user' ? detectSpeechLanguage(text) : null;
      if (!lang || lang === getLanguage() || offeredLanguages.has(lang)) continue;
      offeredLanguages.add(lang);
      showLanguageOffer(lang);
    }
    checkedMessages = messages.length;
  }

  function syncStatusDisplay() {
    const activeError = dictationState.error ?? (snapshot.status === 'error' ? (snapshot.error ?? 'connection') : null);
    const showStatus = snapshot.status === 'connecting' || Boolean(activeError);
    bind(status, 'text', () => (
      activeError ? t(ERROR_KEYS[activeError] ?? ERROR_KEYS.connection) : statusText(snapshot)
    ));
    status.hidden = !showStatus;
    status.classList.toggle('voice-status--error', Boolean(activeError));
  }

  function renderDictation(nextDictation) {
    const prevError = dictationState.error;
    dictationState = nextDictation;
    textInput.readOnly = nextDictation.active;
    if (nextDictation.text && nextDictation.text !== textInput.value) {
      textInput.value = nextDictation.text;
    }
    syncComposer();
    talkLead.hidden = nextDictation.active || isConversationActive();
    talkButton.classList.toggle('ai-mic-button--active', nextDictation.active);
    updateLevelDots(nextDictation.level, nextDictation.active);
    syncStatusDisplay();
    if (nextDictation.error && nextDictation.error !== prevError) {
      announce(t(ERROR_KEYS[nextDictation.error] ?? ERROR_KEYS.dictation));
    }
  }

  let livePrefs = extractPreferences(state.results?.params ?? state.search?.params, state.profile);
  const hudItems = new Map();
  const profileHud = h('ul', {
    class: 'ai-profile-hud',
    'aria-live': 'polite',
    'aria-label': () => t('ai.profile.label'),
    hidden: true,
  });

  function renderProfileHud() {
    const entries = profileHudEntries(livePrefs);
    const activeKeys = new Set(entries.map(([key]) => key));
    for (const [key, item] of [...hudItems.entries()]) {
      if (!activeKeys.has(key)) {
        item.li.remove();
        hudItems.delete(key);
      }
    }
    entries.forEach(([key, text], index) => {
      let item = hudItems.get(key);
      if (!item) {
        const li = h('li', { class: 'ai-profile-hud__item', text });
        item = { li, text };
        hudItems.set(key, item);
      } else if (item.text !== text) {
        item.text = text;
        item.li.textContent = text;
        item.li.classList.remove('ai-profile-hud__item--updated');
        void item.li.offsetWidth;
        item.li.classList.add('ai-profile-hud__item--updated');
      }
      if (profileHud.children[index] !== item.li) {
        profileHud.insertBefore(item.li, profileHud.children[index] ?? null);
      }
    });
    profileHud.hidden = entries.length === 0;
  }

  function syncPrefsFromState() {
    const base = extractPreferences(state.results?.params ?? state.search?.params, state.profile);
    const from = base.from ?? livePrefs.from;
    const to = base.to ?? livePrefs.to;
    livePrefs = { ...base, from, to, durationMinutes: computeDurationMinutes(from, to) };
    renderProfileHud();
  }

  subscribe(['profile', 'search', 'results'], syncPrefsFromState);
  renderProfileHud();

  let assistant = null;
  let parsedUserTurns = 0;
  let pendingTypedText = null;

  async function captureFromMessage(text) {
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!trimmed) return;
    try {
      const parsed = await parseQuestion({
        text: trimmed,
        lang: getLanguage(),
        ...(state.today ? { selectedDate: state.today } : {}),
      });
      const merged = mergeParsedPreferences(parsed, {
        currentPrefs: livePrefs,
        currentProfile: state.profile,
        text: trimmed,
      });
      if (merged.changed) {
        livePrefs = merged.preferences;
        renderProfileHud();
        assistant?.sendContext(formatPreferencesContext(livePrefs, state.today));
      }
    } catch {
      // Cichy odczyt preferencji z wypowiedzi nie przerywa rozmowy.
    }
  }

  const dictation = createDictation({ onChange: renderDictation });

  function render(next) {
    const previousStatus = snapshot.status;
    snapshot = next;
    const active = next.status === 'connecting' || next.status === 'connected';
    const agentSpeaking = next.status === 'connected'
      && (next.mode === 'speaking' || Boolean(next.liveAgent) || next.agentReveal !== null);

    if (!hintsDismissed && (next.liveUser || next.transcript.some(({ role }) => role === 'user'))) {
      hintsDismissed = true;
      syncComposer();
    }

    const userTurns = next.transcript.filter(({ role }) => role === 'user');
    if (userTurns.length < parsedUserTurns) parsedUserTurns = userTurns.length;
    while (parsedUserTurns < userTurns.length) {
      const spoken = userTurns[parsedUserTurns].text;
      parsedUserTurns += 1;
      if (pendingTypedText !== null && spoken.trim() === pendingTypedText) {
        pendingTypedText = null;
      } else {
        captureFromMessage(spoken);
      }
    }

    syncStatusDisplay();
    talkLead.hidden = dictation.active || active;
    stopButton.hidden = !active;
    talkButton.classList.toggle('ai-mic-button--active', dictation.active);
    updateLevelDots(dictationState.level, dictation.active);

    syncPillVisibility();
    if (!active && pendingProposal) clearProposal();
    // Nowa rozmowa: propozycje języka mogą się pojawić znowu.
    if (next.status === 'connecting' && previousStatus !== 'connecting') {
      offeredLanguages.clear();
      clearLanguageOffer();
      checkedMessages = next.transcript.length;
    }
    checkSpokenLanguage(next.transcript);

    const lastAgentIdx = next.transcript.findLastIndex(({ role }) => role === 'agent');
    const rows = next.transcript.map((item, index) => {
      const isRevealing = index === next.transcript.length - 1
        && item.role === 'agent'
        && next.agentReveal !== null;
      const isSpeakingRow = !next.liveAgent && index === lastAgentIdx && agentSpeaking;
      const text = isRevealing ? item.text.slice(0, next.agentReveal) : item.text;
      return transcriptRow({ role: item.role, text, live: isRevealing, speaking: isSpeakingRow });
    });
    if (next.liveUser) {
      rows.push(transcriptRow({ role: 'user', text: next.liveUser, live: true }));
    }
    if (next.liveAgent) {
      rows.push(transcriptRow({ role: 'agent', text: next.liveAgent, live: true, speaking: true }));
    }
    transcript.replaceChildren(...rows);

    const hasMessages = rows.length > 0;
    chatBox.hidden = !hasMessages && !pendingProposal && !languageOffer;
    scrollHint.hidden = rows.length <= 2;

    if (hasMessages && !userScrolledUp) {
      transcript.scrollTop = transcript.scrollHeight;
    }

    if (previousStatus !== next.status && next.status === 'error') announce(statusText(next));
  }

  const tools = createClientTools({
    confirmView: showProposal,
    onPreferencesChange: (prefs) => {
      livePrefs = prefs;
      renderProfileHud();
    },
    onProfileUpdate: (patch) => {
      const base = { ...EMPTY_PROFILE, ...(state.profile ?? {}) };
      const mergedInterests = Array.isArray(patch.interests)
        ? [...new Set([...(base.interests ?? []), ...patch.interests])]
        : base.interests;
      const next = {
        ...base,
        ...(patch.start && { start: patch.start }),
        ...(patch.preferredName !== undefined && { preferredName: patch.preferredName }),
        ...(patch.simpleMode !== undefined && { simpleMode: patch.simpleMode }),
        interests: mergedInterests,
      };
      saveProfile(next);
      livePrefs = {
        ...livePrefs,
        district: next.start?.label ?? livePrefs.district,
        interests: [...next.interests],
      };
      renderProfileHud();
    },
  });
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  assistant = createVoiceAssistant(
    { onChange: render, context: () => inspectorContext(livePrefs) },
    { tools, revealMs: reducedMotion ? 0 : REVEAL_CHAR_MS },
  );

  talkButton.addEventListener('click', () => {
    if (dictation.active) {
      dictation.stop();
      return;
    }
    if (isConversationActive() && !snapshot.micMuted) assistant.setMicMuted(true);
    dictation.start(textInput.value);
  });
  stopButton.addEventListener('click', () => {
    if (dictation.active) dictation.stop();
    assistant.stop();
  });

  const form = h(
    'form',
    {
      class: 'ai-composer',
      on: {
        submit: (event) => {
          event.preventDefault();
          if (dictation.active) dictation.stop();
          const text = textInput.value.trim();
          if (!text) return;
          userScrolledUp = false;
          hintsDismissed = true;
          textInput.value = '';
          syncComposer();
          pendingTypedText = text;
          captureFromMessage(text);
          assistant.startWithText(text);
        },
      },
    },
    h('label', { class: 'visually-hidden', for: 'ai-text', text: () => t('ai.textLabel') }),
    composerField,
  );

  const talkRow = h('div', { class: 'ai-talk' }, talkLead, talkButton, stopButton);
  const disabledNotice = message('info', h('p', { text: () => t('ai.disabled') }));
  disabledNotice.hidden = true;

  const panel = h(
    'div',
    { class: 'voice-panel ai-stage', hidden: true },
    chatBox,
    form,
    talkRow,
    status,
  );

  getAgentConfig()
    .then(({ enabled: value }) => { enabled = value; })
    .catch(() => { enabled = false; })
    .finally(() => {
      panel.hidden = !enabled;
      disabledNotice.hidden = enabled;
    });

  const element = h(
    'section',
    { class: 'view view--ai', 'aria-labelledby': 'ai-title' },
    h('h2', { id: 'ai-title', class: 'ai-tagline', tabindex: '-1', text: () => t('ai.tagline') }),
    disabledNotice,
    panel,
    profileHud,
  );
  return { element, refresh: renderProfileHud };
}
