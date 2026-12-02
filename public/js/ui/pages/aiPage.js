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
import {
  createOnboardingFlow,
  extractProfilePatchFromUtterance,
  findDiscussedActivity,
  isOffTopicRequest,
  parseYesNo,
  splitStructuredReply,
  toneProfileForUser,
} from '../../onboarding.js';
import { canUseElevenLabs, EMPTY_PROFILE } from '../../profile.js';
import { detectSpeechLanguage } from '../../speechLanguage.js';
import { state, subscribe } from '../../state.js';
import { saveProfile } from '../../userData.js';
import {
  computeDurationMinutes, createClientTools, createDictation, createVoiceAssistant,
  extractPreferences, formatPreferencesContext, mergeParsedPreferences, REVEAL_CHAR_MS,
} from '../../voice.js';
import { announce, bind, button, h } from '../dom.js';
import { createHerring } from '../herring.js';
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
function profileHudEntries(prefs, profile = state.profile, ageYears = null) {
  const entries = [];
  if (profile?.preferredName) {
    entries.push(['name', t('ai.profile.name', { value: profile.preferredName })]);
  }
  if (ageYears !== null) {
    entries.push(['age', t('ai.profile.age', { value: ageYears })]);
  } else if (profile?.ageGroup) {
    entries.push(['age', t('ai.profile.age', { value: t(`profile.age.${profile.ageGroup}`) })]);
  }
  if (!prefs) return entries;
  if (prefs.district) {
    entries.push(['start', t('ai.profile.start', { value: prefs.district })]);
  }
  const activityNames = [
    ...(prefs.interests ?? []).map((id) => t(`category.${id}`)),
    ...(profile?.otherInterests ?? []),
  ];
  if (activityNames.length > 0) {
    entries.push(['activity', t('ai.profile.activity', { value: activityNames.join(', ') })]);
  }
  const isWholeDay = prefs.from === '00:00' && prefs.to === '23:59';
  if (prefs.from && !isWholeDay) {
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

function onboardingDirective(onboardingState) {
  if (!onboardingState || !onboardingState.active) return 'onboarding_complete: true';
  if (onboardingState.step === 'name') {
    return `onboarding_complete: false; onboarding_step: name. Ask ONLY: "${t('ai.onboarding.q1')}". Do NOT ask about district/time or suggest events yet.`;
  }
  if (onboardingState.step === 'age') {
    return `onboarding_complete: false; onboarding_step: age. Ask ONLY: "${t('ai.onboarding.q2', { name: onboardingState.name })}". Do NOT suggest events yet.`;
  }
  if (onboardingState.step === 'simple') {
    return `onboarding_complete: false; onboarding_step: simple_mode. The user is 60+. Ask ONLY: "${t('ai.onboarding.simpleQuestion')}". If the user says yes, call update_profile with simpleMode: true. Do NOT suggest events yet.`;
  }
  if (onboardingState.step === 'interests') {
    return `onboarding_complete: false; onboarding_step: interests. Ask ONLY: "${t('ai.onboarding.q3')}". Do NOT suggest events yet.`;
  }
  return `onboarding_complete: false; onboarding_step: today. Profile is ready. Ask ONLY: "${t('ai.onboarding.q4')}". Do NOT suggest events until the user answers.`;
}

function inspectorContext(currentPrefs = null, onboardingState = null) {
  const prefs = currentPrefs ?? extractPreferences(state.results?.params ?? state.search?.params, state.profile);
  const tone = toneProfileForUser(state.profile?.ageGroup, onboardingState?.ageYears ?? null);
  const profileParts = [
    state.profile?.preferredName && `user_name: ${state.profile.preferredName}`,
    state.profile?.ageGroup && `age_group: ${state.profile.ageGroup}`,
    tone.directive,
    onboardingState && onboardingDirective(onboardingState),
    onboardingState?.mode && `interaction_mode: ${onboardingState.mode}`,
  ].filter(Boolean);
  return [
    `persona: ${t('ai.tagline')}.`,
    ...profileParts,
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

/** Wiersz napisów: kto mówi i co. Treść wstawiamy wyłącznie jako węzły DOM/tekst, nigdy jako HTML. */
function transcriptRow({ role, text, live = false, speaking = false }) {
  const rowClass = `transcript__row transcript__row--${role}${live ? ' transcript__row--live' : ''}`;
  const head = h(
    'span',
    { class: 'transcript__head' },
    h('span', { class: 'transcript__who', text: () => t(role === 'user' ? 'ai.you' : 'ai.agent') }),
    role === 'agent' && speaking && cyclingDots('ai-dots--agent'),
  );
  const structured = role === 'agent' ? splitStructuredReply(text) : null;
  if (!structured) {
    return h('li', { class: rowClass }, head, h('span', { class: 'transcript__text', text }));
  }
  const body = h(
    'div',
    { class: 'transcript__text' },
    structured.lead && h('p', { class: 'transcript__part', text: structured.lead }),
    h(
      'ul',
      { class: 'transcript__list' },
      structured.items.map((item) => h('li', { text: item })),
    ),
    structured.tail && h('p', { class: 'transcript__part', text: structured.tail }),
  );
  return h('li', { class: rowClass }, head, body);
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
  /** Czas ostatniego przewinięcia przez użytkownika; zdarzenie `scroll` liczymy jako jego tylko krótko po nim. */
  let lastUserScrollAt = 0;
  const USER_SCROLL_WINDOW_MS = 800;
  const markUserScroll = () => { lastUserScrollAt = Date.now(); };
  /** Liczba wypowiedzi przy ostatnim rysowaniu; nowa wypowiedź zawsze przewija na dół. */
  let shownMessageCount = 0;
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
      // Tylko ruch użytkownika (kółko, palec, klawisze) może zatrzymać przewijanie na dół.
      // Zdarzenia `scroll` z naszego przewijania albo zmiany układu (np. okienko wyboru) tego nie robią.
      wheel: () => markUserScroll(),
      touchmove: () => markUserScroll(),
      keydown: (event) => {
        if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) markUserScroll();
      },
      scroll: () => {
        const distanceFromBottom = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight;
        // Powrót na dół zawsze wznawia śledzenie rozmowy.
        if (distanceFromBottom <= 24) userScrolledUp = false;
        else if (Date.now() - lastUserScrollAt < USER_SCROLL_WINDOW_MS) userScrolledUp = true;
      },
    },
  });
  /** Przewija rozmowę na sam dół od razu, bez animacji, żeby nic nie wyglądało na ruch użytkownika. */
  const scrollTranscriptToEnd = () => {
    if (typeof transcript.scrollTo === 'function') transcript.scrollTo({ top: transcript.scrollHeight, behavior: 'instant' });
    else transcript.scrollTop = transcript.scrollHeight;
  };

  const proposalMessage = h('p', { class: 'ai-proposal__text' });
  const proposalOpen = button({
    label: () => t(PROPOSAL_OPEN_KEYS[pendingProposal?.view] ?? 'ai.proposal.openMap'),
    variant: 'primary',
    on: {
      click: () => acceptProposal(),
    },
  });
  const proposalStay = button({
    label: () => t('ai.proposal.stay'),
    variant: 'secondary',
    on: {
      click: () => declineProposal(),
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
      click: () => acceptLanguageOffer(),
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

  // Inspektor Śledź (zdjęcie) pojawia się nad rozmową z pierwszą odpowiedzią i rusza pyskiem, gdy mówi.
  const speakerHerring = createHerring({ className: 'ai-speaker__herring' });
  const speaker = h(
    'div',
    { class: 'ai-speaker', hidden: true },
    speakerHerring,
    h('span', { class: 'ai-speaker__name', text: () => t('ai.agent') }),
  );
  const chatBox = h('div', { class: 'ai-chat', hidden: true }, speaker, scrollHint, transcript, proposalCard, languageCard);

  const hints = h(
    'ul',
    { class: 'ai-hints', 'aria-hidden': 'true' },
    h('li', { text: () => t('ai.prompt1') }),
    h('li', { text: () => t('ai.prompt2') }),
    h('li', { text: () => t('ai.prompt3') }),
  );

  /**
   * `true`, gdy dyktowanie zatrzymał użytkownik (klik w mikrofon, pisanie, „Wyślij”, „Zakończ”).
   * Gdy przeglądarka sama kończy nasłuch po przerwie w mówieniu, powiedziany tekst wysyłamy od razu,
   * tak jak po 1 s ciszy, żeby rozmowa nie utknęła na przycisku „Wyślij”.
   */
  let dictationStoppedByUser = false;
  /**
   * Mikrofon jest przełącznikiem: słucha tylko wtedy, gdy użytkownik go włączył (przycisk
   * mikrofonu albo „Pogadać”), i aż do wyłączenia. Nic nie włącza go samo z siebie.
   */
  let micWanted = false;
  const stopDictationByUser = () => {
    micWanted = false;
    renderMicButton();
    if (!dictation.active) return;
    dictationStoppedByUser = true;
    dictation.stop();
  };
  const startDictation = (initial = '') => {
    dictationStoppedByUser = false;
    return dictation.start(initial);
  };

  const textInput = h('textarea', {
    id: 'ai-text',
    class: 'ai-composer__input',
    rows: '3',
    maxlength: '500',
    autocomplete: 'off',
    on: {
      pointerdown: () => {
        stopDictationByUser();
      },
      focus: () => {
        stopDictationByUser();
      },
      input: () => {
        stopDictationByUser();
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
  /** Czy aplikacja teraz słucha: dyktowanie albo niewyciszony mikrofon w rozmowie z agentem. */
  const isListening = () => micWanted || dictation.active
    || (isConversationActive() && !snapshot.micMuted && !snapshot.paused);
  function renderMicButton() {
    const on = isListening();
    talkButton.classList.toggle('ai-mic-button--active', on);
    talkButton.setAttribute('aria-pressed', String(on));
    const label = t(on ? 'ai.micOff' : 'ai.start');
    talkButton.setAttribute('aria-label', label);
    talkButton.setAttribute('title', label);
  }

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
  const pillHerring = createHerring({ className: 'voice-pill__logo' });
  const pill = h(
    'div',
    { class: 'voice-bar voice-pill', role: 'region', 'aria-label': () => t('ai.barLabel'), hidden: true },
    pillHerring,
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

  const onboarding = createOnboardingFlow();

  function renderOnboardingMessages() {
    const flow = onboarding.getState();
    const hasAgentHistory = snapshot.transcript.length > 0 || Boolean(snapshot.liveUser) || Boolean(snapshot.liveAgent);
    // W trybie głosowym ElevenLabs pełna rozmowa (agent + użytkownik) jest w `snapshot.transcript`;
    // lokalne wiadomości pokazujemy tylko dopóki nie ma historii ElevenLabs albo w trybie tekstowym.
    const localMessages = hasAgentHistory && flow.mode === 'voice' ? [] : flow.messages;
    const items = [...localMessages, ...snapshot.transcript];
    if (items.length === 0 && !hasAgentHistory) return;
    const active = isConversationActive();
    const agentSpeaking = snapshot.status === 'connected'
      && (snapshot.mode === 'speaking' || Boolean(snapshot.liveAgent) || snapshot.agentReveal !== null);
    const lastAgentIdx = items.findLastIndex(({ role }) => role === 'agent');
    const rows = items.map((item, index) => {
      const isLiveVoiceRow = index >= localMessages.length;
      const isRevealing = isLiveVoiceRow && index === items.length - 1
        && item.role === 'agent'
        && snapshot.agentReveal !== null;
      const isSpeakingRow = isLiveVoiceRow && !snapshot.liveAgent && index === lastAgentIdx && agentSpeaking;
      const text = isRevealing ? item.text.slice(0, snapshot.agentReveal) : item.text;
      return transcriptRow({ role: item.role, text, live: isRevealing, speaking: isSpeakingRow && active });
    });
    if (snapshot.liveUser) {
      rows.push(transcriptRow({ role: 'user', text: snapshot.liveUser, live: true }));
    }
    if (snapshot.liveAgent) {
      rows.push(transcriptRow({ role: 'agent', text: snapshot.liveAgent, live: true, speaking: true }));
    }
    transcript.replaceChildren(...rows);
    speaker.hidden = !items.some(({ role }) => role === 'agent') && !snapshot.liveAgent;
    speakerHerring.classList.toggle('is-talking', agentSpeaking);
    pillHerring.classList.toggle('is-talking', agentSpeaking);
    chatBox.hidden = rows.length === 0 && !pendingProposal && !languageOffer;
    scrollHint.hidden = rows.length <= 2;
    // Nowa wypowiedź (Twoja albo AI, także ta dopiero mówiona) zawsze pokazuje bieżącą rozmowę.
    if (rows.length > shownMessageCount) userScrolledUp = false;
    shownMessageCount = rows.length;
    if (rows.length > 0 && !userScrolledUp) scrollTranscriptToEnd();
  }

  const onboardingTalk = button({
    label: () => t('ai.onboarding.talk'),
    icon: 'mic',
    variant: 'primary',
    on: {
      click: () => {
        onboarding.chooseMode('voice');
        onboardingModal.hidden = true;
        hintsDismissed = true;
        syncComposer();
        renderOnboardingMessages();
        // Zachowujemy dotychczasowy skonfigurowany głos agenta ElevenLabs bez nadpisywania overrides sesji.
        micWanted = true;
        if (enabled !== false) {
          assistant.start({ muted: false });
        } else if (!dictation.active) {
          startDictation('');
        }
        renderMicButton();
      },
    },
  });
  const onboardingChat = button({
    label: () => t('ai.onboarding.chat'),
    icon: 'edit',
    variant: 'secondary',
    on: {
      click: () => {
        onboarding.chooseMode('text');
        onboardingModal.hidden = true;
        hintsDismissed = true;
        syncComposer();
        renderOnboardingMessages();
        textInput.focus();
      },
    },
  });
  const onboardingModal = h(
    'div',
    {
      class: 'ai-onboarding',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'ai-onboarding-title',
      hidden: !onboarding.getState().needsChoice,
    },
    h(
      'div',
      { class: 'ai-onboarding__card' },
      createHerring({ className: 'voice-pill__logo' }),
      h('h3', { id: 'ai-onboarding-title', class: 'ai-onboarding__title', text: () => t('ai.onboarding.question') }),
      h('div', { class: 'ai-onboarding__actions' }, onboardingTalk, onboardingChat),
    ),
  );

  const hero = h('p', { class: 'ai-hero', text: () => t('ai.hero') });

  function syncComposer() {
    const hasText = textInput.value.length > 0;
    const hasOnboarding = onboarding.getState().messages.length > 0 || !onboardingModal.hidden;
    hints.hidden = hintsDismissed || hasText || hasOnboarding;
    hero.hidden = hintsDismissed || hasText || hasOnboarding || dictation.active || isConversationActive();
    bind(textInput, 'placeholder', hintsDismissed || hasOnboarding ? () => t('ai.placeholder') : null);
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
    keepConversationInView(proposalCard);
  }

  /** Po pokazaniu okienka: rozmowa na dole, a okienko w widoku strony. */
  function keepConversationInView(card) {
    if (!userScrolledUp) scrollTranscriptToEnd();
    card.scrollIntoView?.({ block: 'nearest' });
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
    keepConversationInView(languageCard);
    announce(question);
  }

  function clearLanguageOffer() {
    languageOffer = null;
    languageCard.hidden = true;
    chatBox.hidden = transcript.childElementCount === 0 && !pendingProposal;
  }

  function acceptProposal() {
    const chosen = pendingProposal;
    if (!chosen) return;
    clearProposal();
    assistant.setPaused(true);
    // Propozycja bez wskazanego punktu: zaznaczamy ten, o którym właśnie rozmawialiśmy, jeśli jest jasne który.
    const discussed = chosen.view === 'map' && !chosen.id
      ? findDiscussedActivity([...onboarding.getState().messages, ...snapshot.transcript], state.results.items)
      : null;
    actions.openResults(chosen.view, chosen.id ?? discussed);
  }

  function declineProposal() {
    if (!pendingProposal) return;
    clearProposal();
    assistant.sendContext('user_stayed_in_chat');
  }

  function acceptLanguageOffer() {
    const lang = languageOffer;
    if (!lang) return;
    clearLanguageOffer();
    chooseLanguage(lang);
    assistant.sendContext(`ui_language: ${lang}`);
  }

  /**
   * Okienko wyboru zostaje, aż użytkownik naprawdę wybierze: przyciskiem albo mówiąc lub pisząc
   * „tak” (to samo co przycisk) albo „nie” (zamyka). Inne wypowiedzi, X, mikrofon i zmiana
   * zakładki go nie usuwają, żeby można było spokojnie zastanowić się nad wyborem.
   * @param {string} text kolejna wypowiedź użytkownika (po pokazaniu okienka)
   * @returns {boolean} czy wypowiedź była odpowiedzią „tak” albo „nie” na okienko
   */
  function resolveChoiceCards(text) {
    if (!pendingProposal && !languageOffer) return false;
    const answer = parseYesNo(text);
    if (answer === null) return false;
    if (pendingProposal) {
      if (answer) acceptProposal();
      else declineProposal();
    } else if (languageOffer) {
      if (answer) acceptLanguageOffer();
      else clearLanguageOffer();
    }
    return true;
  }

  /**
   * Sprawdza nowe wypowiedzi użytkownika. Gdy mówi w innym obsługiwanym języku niż aplikacja,
   * proponuje zmianę. Język zmienia się dopiero po kliknięciu; „Nie, dziękuję” nie wraca.
   */
  function checkSpokenLanguage(messages) {
    if (messages.length < checkedMessages) checkedMessages = 0;
    for (const { role, text } of messages.slice(checkedMessages)) {
      // Najpierw odpowiedź na okienko pokazane wcześniej, potem ewentualna nowa propozycja języka.
      if (role === 'user') resolveChoiceCards(text);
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
    const wasActive = dictationState.active;
    const prevError = dictationState.error;
    dictationState = nextDictation;
    textInput.readOnly = nextDictation.active;
    if (nextDictation.text && nextDictation.text !== textInput.value) {
      textInput.value = nextDictation.text;
    }
    syncComposer();
    talkLead.hidden = nextDictation.active || isConversationActive();
    renderMicButton();
    updateLevelDots(nextDictation.level, nextDictation.active);
    syncStatusDisplay();
    if (nextDictation.error && nextDictation.error !== prevError) {
      announce(t(ERROR_KEYS[nextDictation.error] ?? ERROR_KEYS.dictation));
    }
    const endedOnItsOwn = nextDictation.autoSubmitted || !dictationStoppedByUser;
    if (wasActive && !nextDictation.active && nextDictation.error) {
      // Błąd mikrofonu: nie próbujemy słuchać dalej, dopóki użytkownik nie włączy go znowu.
      micWanted = false;
      renderMicButton();
    } else if (wasActive && !nextDictation.active && endedOnItsOwn) {
      const spoken = textInput.value.trim();
      if (spoken) {
        textInput.value = '';
        syncComposer();
        // Po odpowiedzi słuchamy dalej, ale tylko gdy mikrofon jest nadal włączony.
        Promise.resolve(handleUserSubmit(spoken, { spoken: true })).finally(resumeListening);
      } else {
        resumeListening();
      }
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
    const entries = profileHudEntries(livePrefs, state.profile, onboarding.getState().ageYears);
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

  let lastToneStyle = toneProfileForUser(state.profile?.ageGroup, onboarding.getState().ageYears).style;

  function syncVoiceUtteranceToProfile(text) {
    const { patch, ageYears } = extractProfilePatchFromUtterance(text, state.profile);
    if (ageYears !== null) onboarding.setAgeYears(ageYears);
    if (!patch) {
      if (ageYears !== null) renderProfileHud();
      return;
    }
    const nextProfile = { ...EMPTY_PROFILE, ...state.profile, ...patch };
    if (nextProfile.ageGroup && nextProfile.preferredName && (nextProfile.interests?.length > 0 || nextProfile.otherInterests?.length > 0)) {
      nextProfile.setupComplete = true;
    }
    saveProfile(nextProfile);
    renderProfileHud();
    const nextTone = toneProfileForUser(nextProfile.ageGroup, onboarding.getState().ageYears);
    if (nextTone.style !== lastToneStyle) {
      lastToneStyle = nextTone.style;
      // Aktualizujemy ton delikatnie po zakończeniu bieżącego zdarzenia, nie przerywając mowy agenta.
      setTimeout(() => {
        if (isConversationActive()) assistant?.sendContext(nextTone.directive);
      }, 150);
    }
  }

  function render(next) {
    const previousStatus = snapshot.status;
    snapshot = next;
    const active = next.status === 'connecting' || next.status === 'connected';

    if (!hintsDismissed && (next.liveUser || next.transcript.some(({ role }) => role === 'user'))) {
      hintsDismissed = true;
    }
    syncComposer();

    const userTurns = next.transcript.filter(({ role }) => role === 'user');
    if (userTurns.length < parsedUserTurns) parsedUserTurns = userTurns.length;
    while (parsedUserTurns < userTurns.length) {
      const spoken = userTurns[parsedUserTurns].text;
      parsedUserTurns += 1;
      if (pendingTypedText !== null && spoken.trim() === pendingTypedText) {
        pendingTypedText = null;
      } else {
        // Jednocześnie wyświetlamy wiadomość w transkrypcji i aktualizujemy profil bez przerywania tury agenta.
        syncVoiceUtteranceToProfile(spoken);
        captureFromMessage(spoken);
      }
    }

    syncStatusDisplay();
    talkLead.hidden = dictation.active || active;
    stopButton.hidden = !active;
    // Rozmowa z agentem: mikrofon słucha tylko po włączeniu przez użytkownika.
    if (!active) micWanted = micWanted && !isConversationActive();
    renderMicButton();
    updateLevelDots(dictationState.level, dictation.active);

    syncPillVisibility();
    // Okienka wyboru zostają po zakończeniu rozmowy (X), wyłączeniu mikrofonu i zmianie zakładki:
    // znikają dopiero po wyborze. Nowa rozmowa pozwala tylko znowu zaproponować inny język.
    if (next.status === 'connecting' && previousStatus !== 'connecting') {
      offeredLanguages.clear();
      if (languageOffer) offeredLanguages.add(languageOffer);
      checkedMessages = next.transcript.length;
    }
    checkSpokenLanguage(next.transcript);

    renderOnboardingMessages();

    if (previousStatus !== next.status && next.status === 'error') announce(statusText(next));
  }

  const tools = createClientTools({
    confirmView: showProposal,
    onPreferencesChange: (prefs) => {
      livePrefs = prefs;
      renderProfileHud();
    },
    onProfileUpdate: (patch) => {
      const nextProfile = { ...EMPTY_PROFILE, ...state.profile, ...patch };
      if (Array.isArray(patch.interests) && patch.interests.length > 0) {
        nextProfile.interests = [...new Set([...(state.profile?.interests ?? []), ...patch.interests])];
      }
      saveProfile(nextProfile);
      renderProfileHud();
    },
  });
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  assistant = createVoiceAssistant(
    { onChange: render, context: () => inspectorContext(livePrefs, onboarding.getState()) },
    {
      tools,
      revealMs: reducedMotion ? 0 : REVEAL_CHAR_MS,
      canStart: () => state.profile?.ageGroup === null || canUseElevenLabs(state.profile?.ageGroup),
    },
  );

  async function showLocalProposals(text) {
    if (isOffTopicRequest(text)) {
      onboarding.appendAgentReply(t('ai.onboarding.offTopic'));
      renderOnboardingMessages();
      return;
    }
    await captureFromMessage(text);
    let rainDetected = false;
    if (state.today) {
      try {
        const forecast = await actions.weather({ date: state.today });
        rainDetected = forecast?.rainRisk === true;
      } catch {
        rainDetected = false;
      }
    }
    const searchQuery = [state.profile?.start?.label, text].filter(Boolean).join(' ');
    try {
      await actions.search({ text: searchQuery || text, navigate: false });
      const rawItems = state.results?.items ?? [];
      const filtered = rainDetected ? rawItems.filter((item) => item.indoor === true) : rawItems;
      const items = filtered.slice(0, 3);
      if (items.length === 0) {
        onboarding.appendAgentReply(t(rainDetected ? 'ai.onboarding.localNoIndoorRain' : 'ai.onboarding.localEmpty'));
        renderOnboardingMessages();
        return;
      }
      const list = items.map((item, idx) => `${idx + 1}. ${item.title}`).join('\n');
      onboarding.appendAgentReply(t(rainDetected ? 'ai.onboarding.localPicksRain' : 'ai.onboarding.localPicks', { list }));
      renderOnboardingMessages();
      showProposal({ view: 'map' });
    } catch {
      onboarding.appendAgentReply(t('ai.onboarding.localEmpty'));
      renderOnboardingMessages();
    }
  }

  /**
   * @param {string} text
   * @param {{ spoken?: boolean }} [options] `spoken`: tekst z dyktowania, więc rozmowa ma zostać głosowa
   */
  /** Ciągła rozmowa: włączony mikrofon wraca do słuchania po każdej wypowiedzi. */
  function resumeListening() {
    if (micWanted && !dictation.active && !isConversationActive()) startDictation('');
  }

  async function handleUserSubmit(text, { spoken = false } = {}) {
    const voice = { muted: !spoken };
    const trimmed = String(text ?? '').trim();
    if (!trimmed) return;
    userScrolledUp = false;
    hintsDismissed = true;
    syncComposer();

    // Gdy sesja głosowa ElevenLabs jest aktywna (np. po wyborze „Pogadać”), ZAWSZE przekazujemy
    // odpowiedź do agenta (aby pojawiła się w czacie i agent kontynuował rozmowę) oraz równolegle
    // aktualizujemy profil z esencji wypowiedzi.
    if (isConversationActive()) {
      pendingTypedText = trimmed;
      syncVoiceUtteranceToProfile(trimmed);
      if (!isOffTopicRequest(trimmed)) captureFromMessage(trimmed);
      assistant.startWithText(trimmed, voice);
      return;
    }

    // Poza rozmową z agentem wypowiedź nie trafia do transkrypcji, więc okienko rozstrzygamy tutaj.
    // „Tak” albo „nie” na okienko to odpowiedź, a nie nowe pytanie o wydarzenia.
    if (resolveChoiceCards(trimmed)) return;

    const flowBefore = onboarding.getState();
    if (flowBefore.active) {
      let parsedInterests = [];
      if (flowBefore.step === 'interests' && !isOffTopicRequest(trimmed)) {
        try {
          const parsed = await parseQuestion({
            text: trimmed,
            lang: getLanguage(),
            ...(state.today ? { selectedDate: state.today } : {}),
          });
          parsedInterests = Array.isArray(parsed?.params?.interests) ? parsed.params.interests : [];
        } catch {
          // Lokalne dopasowanie kategorii z onboarding.js działa także bez API.
        }
      }
      const result = onboarding.submitAnswer(trimmed, parsedInterests);
      renderProfileHud();
      renderOnboardingMessages();
      if (!result.handoff) return;
      // Krok 4 („Co chcesz dzisiaj robić?”) zakończony — dopiero teraz przechodzimy do propozycji.
      pendingTypedText = trimmed;
      await captureFromMessage(trimmed);
      if (enabled && canUseElevenLabs(state.profile?.ageGroup)) {
        assistant.startWithText(trimmed, voice);
      } else {
        await showLocalProposals(trimmed);
      }
      return;
    }

    pendingTypedText = trimmed;
    if (!isOffTopicRequest(trimmed)) captureFromMessage(trimmed);
    if (enabled && canUseElevenLabs(state.profile?.ageGroup)) {
      assistant.startWithText(trimmed, voice);
    } else {
      onboarding.appendUserMessage(trimmed);
      renderOnboardingMessages();
      await showLocalProposals(trimmed);
    }
  }

  talkButton.addEventListener('click', () => {
    // Włączony: wyłączamy słuchanie (dyktowanie i mikrofon rozmowy z agentem).
    if (isListening()) {
      stopDictationByUser();
      if (isConversationActive() && !snapshot.micMuted) assistant.setMicMuted(true);
      renderMicButton();
      return;
    }
    micWanted = true;
    // W rozmowie z agentem mikrofon słucha głosem, więc wystarczy mówić, bez „Wyślij”.
    if (isConversationActive() && !textInput.value.trim()) {
      assistant.setMicMuted(false);
      renderMicButton();
      return;
    }
    startDictation(textInput.value);
    renderMicButton();
  });
  stopButton.addEventListener('click', () => {
    stopDictationByUser();
    assistant.stop();
  });

  const form = h(
    'form',
    {
      class: 'ai-composer',
      on: {
        submit: (event) => {
          event.preventDefault();
          stopDictationByUser();
          const text = textInput.value.trim();
          if (!text) return;
          textInput.value = '';
          syncComposer();
          handleUserSubmit(text);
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
    { class: 'voice-panel ai-stage' },
    hero,
    chatBox,
    form,
    talkRow,
    status,
  );

  getAgentConfig()
    .then(({ enabled: value }) => { enabled = value; })
    .catch(() => { enabled = false; })
    .finally(() => {
      disabledNotice.hidden = enabled || onboarding.getState().active;
    });

  const element = h(
    'section',
    { class: 'view view--ai', 'aria-labelledby': 'ai-title' },
    h('h2', { id: 'ai-title', class: 'ai-tagline', tabindex: '-1', text: () => t('ai.tagline') }),
    disabledNotice,
    panel,
    profileHud,
    onboardingModal,
  );
  syncComposer();
  return { element, refresh: renderProfileHud };
}
