import { getAgentConfig } from '../api.js';
import { findDistrict } from '../flow.js';
import { getLanguage, LANGUAGE_NAMES, LANGUAGES, t } from '../i18n.js';
import { chooseLanguage } from '../language.js';
import { ageGroupForAge, canUseElevenLabs, INTERESTS } from '../profile.js';
import { createVoiceAssistant } from '../voice.js';
import { state, subscribe } from '../state.js';
import { saveProfile } from '../userData.js';
import { bind, button, h } from './dom.js';
import { districtField } from './startPicker.js';

const LIVE_INTERESTS = INTERESTS.slice(0, 6);
const CATEGORY_INTERESTS = INTERESTS.slice(6);

/** Pierwsza konfiguracja profilu. @param {() => void} onComplete */
export function createProfileSetup(onComplete) {
  let step = 0;
  let ageValue = '';
  let aiEnabled = false;
  let manualEditing = false;
  let aiStatus = { status: 'idle', mode: null, error: null, transcript: [] };
  let assistant;
  const draft = {
    ageGroup: state.profile.ageGroup ?? null,
    preferredName: state.profile.preferredName ?? '',
    interests: [...state.profile.interests],
    otherInterests: [...(state.profile.otherInterests ?? [])],
    start: state.profile.start,
    simpleMode: state.profile.simpleMode,
  };

  const status = h('p', { class: 'page-status', role: 'status', 'aria-live': 'polite' });
  const ageGroupText = h('p', { class: 'hint', role: 'status', text: () => (
    draft.ageGroup ? t(`profile.age.${draft.ageGroup}`) : t('setup.ageGroupPending')
  ) });
  const name = h('input', {
    id: 'setup-name', class: 'control', maxlength: 60, autocomplete: 'nickname',
    placeholder: () => t('setup.namePlaceholder'),
    on: { input: () => { draft.preferredName = name.value; } },
  });
  const age = h('input', {
    id: 'setup-age', class: 'control', type: 'number', min: 0, max: 120, step: 1, inputmode: 'numeric',
    on: { input: () => {
      ageValue = age.value;
      draft.ageGroup = ageValue.trim() ? ageGroupForAge(Number(ageValue)) : null;
      if (!canUseElevenLabs(draft.ageGroup) && aiStatus.status !== 'idle') assistant?.stop();
      render();
    } },
  });
  const ageField = h('div', { class: 'field' },
    h('label', { class: 'label', for: 'setup-age', text: () => t('setup.age') }), age, ageGroupText,
    h('p', { class: 'hint', text: () => t('setup.ageHelp') }),
    h('p', { class: 'hint', text: () => t('setup.ageAccess') }));
  const interestControls = new Map(INTERESTS.map((interest) => [interest, []]));
  const makeInterestControl = (interest) => {
    const control = h('button', {
      type: 'button', class: 'toggle interest-tile', 'aria-pressed': 'false',
      on: { click: () => {
        draft.interests = draft.interests.includes(interest)
          ? draft.interests.filter((value) => value !== interest)
          : [...draft.interests, interest];
        render();
      } },
    }, h('span', { text: () => t(`category.${interest}`) }));
    interestControls.get(interest).push(control);
    return control;
  };
  const aiInterests = new Map(LIVE_INTERESTS.map((interest) => [interest, makeInterestControl(interest)]));
  const manualInterests = new Map(LIVE_INTERESTS.map((interest) => [interest, makeInterestControl(interest)]));
  const extraInterests = new Map(CATEGORY_INTERESTS.map((interest) => [interest, makeInterestControl(interest)]));

  const customInterest = h('input', {
    id: 'setup-other-interest', class: 'control', maxlength: 80, autocomplete: 'off',
    placeholder: () => t('setup.otherPlaceholder'),
    on: { change: () => {
      const value = customInterest.value.trim();
      if (value && !draft.otherInterests.includes(value)) draft.otherInterests.push(value);
      customInterest.value = '';
      render();
    }, keydown: (event) => {
      if (event.key === 'Enter') { event.preventDefault(); customInterest.dispatchEvent(new Event('change')); }
    } },
  });
  const customInterestList = h('ul', { class: 'chip-list' });
  const district = districtField({
    id: 'setup-district',
    onChange: (id) => { draft.start = findDistrict(id); },
  });
  const simpleYes = h('button', {
    type: 'button', class: 'toggle', 'aria-pressed': 'false',
    on: { click: () => { draft.simpleMode = true; render(); } },
  }, h('span', { text: () => t('setup.yes') }));
  const simpleNo = h('button', {
    type: 'button', class: 'toggle', 'aria-pressed': 'false',
    on: { click: () => { draft.simpleMode = false; render(); } },
  }, h('span', { text: () => t('setup.no') }));
  const languageButtons = LANGUAGES.map((lang) => h('button', {
    type: 'button', class: 'toggle toggle--lang', lang,
    'aria-pressed': () => String(getLanguage() === lang),
    on: { click: () => chooseLanguage(lang) },
  }, h('span', { text: LANGUAGE_NAMES[lang].full })));

  const transcript = h('ol', { class: 'transcript', 'aria-live': 'polite', 'aria-relevant': 'additions' });
  const voiceStatus = h('p', { class: 'voice-status', role: 'status' });
  const profileSummary = h('p', { class: 'hint setup-profile-summary' });
  const startConversation = button({ label: () => t('setup.startConversation'), icon: 'ai', variant: 'primary', on: {
    click: () => assistant.start(),
  } });
  const stopConversation = button({ label: () => t('ai.stop'), icon: 'close', hidden: true, on: {
    click: () => assistant.stop(),
  } });
  const chatInput = h('input', {
    id: 'setup-chat', class: 'control', maxlength: 500, autocomplete: 'off', disabled: true,
    placeholder: () => t('setup.chatPlaceholder'),
  });
  const chatSend = button({ label: () => t('ai.send'), type: 'button', disabled: true, on: {
    click: () => sendChatMessage(),
  } });
  const chatForm = h('form', { class: 'setup-ai__form', on: { submit: (event) => {
    event.preventDefault();
    sendChatMessage();
  } } },
  h('label', { class: 'label', for: 'setup-chat', text: () => t('setup.chatLabel') }),
  h('div', { class: 'setup-ai__row' }, chatInput, chatSend));
  const aiPanel = h('div', { class: 'setup-ai' },
    h('p', { class: 'hint', text: () => t('setup.aiHelp') }),
    h('div', { class: 'button-row' }, startConversation, stopConversation),
    voiceStatus,
    transcript,
    profileSummary,
    h('h3', { class: 'legend', text: () => t('setup.interests') }),
    h('div', { class: 'choices', 'aria-label': () => t('setup.interests') }, ...aiInterests.values()),
    chatForm,
  );
  const manualButton = button({ label: () => t('setup.manualFallback'), on: { click: () => {
    manualEditing = true;
    assistant.stop();
    render();
  } } });

  const firstStep = h('div', { class: 'stack', 'aria-labelledby': 'setup-first-title' },
    h('h3', { id: 'setup-first-title', class: 'legend', text: () => t('setup.step1') }),
    h('div', { class: 'field' },
      h('label', { class: 'label', for: 'setup-name', text: () => t('setup.name') }), name),
    h('div', { class: 'fieldset', role: 'group', 'aria-labelledby': 'setup-interests-title' },
      h('h3', { id: 'setup-interests-title', class: 'legend', text: () => t('setup.interests') }),
      h('div', { class: 'choices' }, ...manualInterests.values())),
  );
  const secondStep = h('div', { class: 'stack', hidden: true, 'aria-labelledby': 'setup-second-title' },
    h('h3', { id: 'setup-second-title', class: 'legend', text: () => t('setup.step2') }),
    district.field,
    h('div', { class: 'fieldset', role: 'group', 'aria-labelledby': 'setup-simple-title' },
      h('h3', { id: 'setup-simple-title', class: 'legend', text: () => t('setup.simple') }),
      h('div', { class: 'button-row' }, simpleYes, simpleNo)),
    h('div', { class: 'fieldset', role: 'group', 'aria-labelledby': 'setup-language-title' },
      h('h3', { id: 'setup-language-title', class: 'legend', text: () => t('setup.language') }),
      h('div', { class: 'languages' }, languageButtons)),
  );
  const extraStep = h('div', { class: 'stack', hidden: true, 'aria-labelledby': 'setup-extra-title' },
    h('h3', { id: 'setup-extra-title', class: 'legend', text: () => t('setup.extraInterests') }),
    h('div', { class: 'choices' }, ...extraInterests.values()),
    h('div', { class: 'field' },
      h('label', { class: 'label', for: 'setup-other-interest', text: () => t('setup.otherInterests') }),
      customInterest, customInterestList),
  );

  const next = button({ label: () => t('setup.next'), variant: 'primary', on: { click: () => {
    if (!draft.ageGroup) {
      bind(status, 'text', () => t('setup.ageRequired'));
      age.focus();
      return;
    }
    step = 1;
    bind(status, 'text', '');
    render();
  } } });
  const back = button({ label: () => t('setup.back'), on: { click: () => {
    step = Math.max(0, step - 1);
    bind(status, 'text', '');
    render();
  } } });
  const finish = button({ label: () => t('setup.next'), variant: 'primary', on: { click: () => {
    step = 2;
    render();
  } } });
  const save = button({ label: () => t('setup.finish'), variant: 'primary', on: { click: () => saveDraft() } });
  const actions = h('div', { class: 'button-row' }, next, back, finish);
  const manual = h('div', { class: 'stack', hidden: true }, firstStep, secondStep, actions);

  function sendChatMessage() {
    if (assistant.sendText(chatInput.value)) chatInput.value = '';
  }

  function onProfileUpdate(patch, finished) {
    Object.assign(draft, patch);
    if (finished) {
      step = 2;
      assistant?.stop();
    }
    render();
  }

  function saveDraft() {
    if (!draft.ageGroup) {
      bind(status, 'text', () => t('setup.ageRequired'));
      return;
    }
    const saved = saveProfile({ ...state.profile, ...draft, preferredName: draft.preferredName.trim(), setupComplete: true });
    if (!saved) {
      bind(status, 'text', () => t('profile.failed'));
      return;
    }
    assistant.stop();
    onComplete();
  }

  function renderVoice(next = aiStatus) {
    aiStatus = next;
    const active = next.status === 'connecting' || next.status === 'connected';
    startConversation.hidden = active;
    stopConversation.hidden = !active;
    chatInput.disabled = next.status !== 'connected';
    chatSend.disabled = next.status !== 'connected';
    bind(voiceStatus, 'text', () => next.status === 'connected'
      ? t(next.mode === 'speaking' ? 'ai.status.speaking' : 'ai.status.listening')
      : next.status === 'connecting' ? t('ai.status.connecting')
      : next.status === 'error' ? t(next.error === 'age' ? 'ai.error.ageRestricted' : 'ai.error.connection') : '');
    transcript.replaceChildren(...next.transcript.map(({ role, text }) => h('li', { class: `transcript__row transcript__row--${role}` },
      h('span', { class: 'transcript__who', text: () => t(role === 'user' ? 'ai.you' : 'ai.agent') }),
      h('span', { class: 'transcript__text', text }))));
    render();
  }

  assistant = createVoiceAssistant({ onChange: renderVoice }, {
    profileMode: true,
    onProfileUpdate,
    canStart: () => canUseElevenLabs(draft.ageGroup),
  });

  function render() {
    const canUseAi = aiEnabled && canUseElevenLabs(draft.ageGroup);
    aiPanel.hidden = !canUseAi || manualEditing;
    manualButton.hidden = !canUseAi || manualEditing;
    manual.hidden = canUseAi && !manualEditing;
    firstStep.hidden = step !== 0;
    secondStep.hidden = step !== 1;
    extraStep.hidden = step !== 2;
    next.hidden = step !== 0;
    back.hidden = step === 0;
    finish.hidden = step !== 1;
    save.hidden = step !== 2;
    age.value = ageValue;
    bind(ageGroupText, 'text', () => (
      draft.ageGroup ? t(`profile.age.${draft.ageGroup}`) : t('setup.ageGroupPending')
    ));
    bind(profileSummary, 'text', () => [
      draft.ageGroup ? t(`profile.age.${draft.ageGroup}`) : '',
      draft.preferredName ? t('setup.nameSummary', { name: draft.preferredName }) : '',
    ].filter(Boolean).join(' · ') || t('setup.answersPending'));
    if (name.value !== draft.preferredName) name.value = draft.preferredName;
    district.setValue(draft.start?.kind === 'district' ? draft.start.id : '');
    for (const [interest, controls] of interestControls) {
      for (const control of controls) bind(control, 'aria-pressed', String(draft.interests.includes(interest)));
    }
    bind(simpleYes, 'aria-pressed', String(draft.simpleMode));
    bind(simpleNo, 'aria-pressed', String(!draft.simpleMode));
    customInterestList.replaceChildren(...draft.otherInterests.map((value) => h('li', { class: 'chip', text: value })));
  }

  getAgentConfig().then(({ enabled }) => {
    aiEnabled = Boolean(enabled);
    render();
  }).catch(() => {
    aiEnabled = false;
    render();
  });

  const root = h('section', { class: 'view view--form setup', 'aria-labelledby': 'setup-title' },
    h('h2', { id: 'setup-title', class: 'title title--start', tabindex: '-1', text: () => t('setup.title') }),
    h('p', { class: 'hint', text: () => t('setup.privacy') }),
    ageField,
    aiPanel, manualButton, manual, extraStep, save, status);
  render();
  subscribe(['districts'], render);
  return root;
}
