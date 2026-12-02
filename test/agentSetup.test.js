import assert from 'node:assert/strict';
import test from 'node:test';
import { createElevenLabsClient } from '../server/core/elevenlabs.js';
import {
  AGENT_MAX_TOKENS,
  AGENT_TEMPERATURE,
  ENABLE_PLAN_TOOLS,
  MANAGED_TOOL_DEFINITIONS,
  MAX_CONVERSATION_SECONDS,
  SPECULATIVE_TURN,
  TURN_EAGERNESS,
  TURN_TIMEOUT_SECONDS,
} from '../scripts/agent/config.js';
import { dryRunConfiguration, loadEnvFile, runAgentSetup } from '../scripts/agent-setup.js';

const TEST_KEY = 'test-key-never-log-this';

function makeApi({ failAt = null } = {}) {
  const calls = [];
  const tools = new Map();
  const agents = new Map();
  let nextTool = 0;
  let nextAgent = 0;
  let failed = false;

  const fetch = async (input, options) => {
    const url = new URL(input);
    calls.push({ url, options });
    assert.equal(url.origin, 'https://api.elevenlabs.io');
    assert.equal(options.headers['xi-api-key'], TEST_KEY);
    assert.equal(options.redirect, 'error');

    if (failAt && !failed) {
      failed = true;
      return new Response('sensitive upstream body', { status: 500 });
    }

    const method = options.method;
    const requestBody = options.body ? JSON.parse(options.body) : null;
    const toolMatch = /^\/v1\/convai\/tools\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    const agentMatch = /^\/v1\/convai\/agents\/([A-Za-z0-9_-]+)$/.exec(url.pathname);

    if (method === 'GET' && url.pathname === '/v1/convai/tools') {
      let found = [...tools.values()];
      const owner = url.searchParams.get('created_by_user_id');
      const usedBy = url.searchParams.get('used_by_agent_id');
      if (owner === '@me') found = found.filter(({ owned }) => owned);
      if (usedBy) {
        const agent = agents.get(usedBy);
        const ids = new Set(agent?.conversation_config?.agent?.prompt?.tool_ids ?? []);
        found = found.filter(({ id }) => ids.has(id));
      }
      return json({ tools: found, has_more: false, next_cursor: null });
    }

    if (method === 'POST' && url.pathname === '/v1/convai/tools') {
      const id = `tool_${++nextTool}`;
      const tool = { id, tool_config: requestBody.tool_config, owned: true };
      tools.set(id, tool);
      return json({ id, tool_config: tool.tool_config });
    }

    if (method === 'PATCH' && toolMatch) {
      const tool = tools.get(toolMatch[1]);
      if (!tool) return json({ error: 'missing' }, 404);
      tool.tool_config = requestBody.tool_config;
      return json({ id: tool.id, tool_config: tool.tool_config });
    }

    if (method === 'POST' && url.pathname === '/v1/convai/agents/create') {
      const agent_id = `agent_${++nextAgent}`;
      agents.set(agent_id, requestBody);
      return json({ agent_id });
    }

    if (method === 'GET' && agentMatch) {
      const agent = agents.get(agentMatch[1]);
      return agent ? json({ agent_id: agentMatch[1], ...agent }) : json({ error: 'missing' }, 404);
    }

    if (method === 'PATCH' && agentMatch) {
      const existing = agents.get(agentMatch[1]);
      if (!existing) return json({ error: 'missing' }, 404);
      agents.set(agentMatch[1], merge(existing, requestBody));
      return json({ agent_id: agentMatch[1] });
    }

    assert.fail(`Nieoczekiwane żądanie: ${method} ${url.pathname}`);
  };

  return {
    calls,
    tools,
    agents,
    client: createElevenLabsClient({ apiKey: TEST_KEY, fetch }),
  };
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function merge(left, right) {
  const result = { ...left, ...right };
  for (const key of ['conversation_config', 'platform_settings']) {
    if (left[key] && right[key]) result[key] = { ...left[key], ...right[key] };
  }
  if (left.conversation_config?.agent && right.conversation_config?.agent) {
    result.conversation_config.agent = {
      ...left.conversation_config.agent,
      ...right.conversation_config.agent,
      prompt: {
        ...left.conversation_config.agent.prompt,
        ...right.conversation_config.agent.prompt,
      },
    };
  }
  return result;
}

function capture() {
  const out = [];
  const err = [];
  return { out, err, stdout: (text) => out.push(text), stderr: (text) => err.push(text) };
}

test('brak klucza kończy się polskim komunikatem i kodem błędu bez tworzenia klienta', async () => {
  const output = capture();
  let clientCreated = false;
  const code = await runAgentSetup({
    env: {},
    stdout: output.stdout,
    stderr: output.stderr,
    createClient: () => { clientCreated = true; throw new Error('nie powinno się wykonać'); },
  });

  assert.equal(code, 1);
  assert.match(output.err.join('\n'), /ELEVENLABS_API_KEY/);
  assert.equal(clientCreated, false);
});

test('--dry-run wypisuje konfigurację i nie wysyła żądań', async () => {
  const api = makeApi();
  const output = capture();
  const code = await runAgentSetup({
    env: {},
    argv: ['--dry-run'],
    stdout: output.stdout,
    stderr: output.stderr,
    createClient: () => api.client,
  });

  const printed = output.out.join('\n');
  assert.equal(code, 0);
  assert.equal(api.calls.length, 0);
  assert.match(printed, /\/v1\/convai\/agents\/create/);
  assert.match(printed, /search_activities/);
  assert.doesNotMatch(printed, new RegExp(TEST_KEY));
  assert.deepEqual(JSON.parse(printed), dryRunConfiguration());
});

test('bez ID tworzy agenta prywatnego z polską konfiguracją i wszystkimi 8 narzędziami', async () => {
  const api = makeApi();
  const output = capture();
  const code = await runAgentSetup({
    env: { ELEVENLABS_API_KEY: TEST_KEY },
    stdout: output.stdout,
    stderr: output.stderr,
    createClient: () => api.client,
  });

  assert.equal(code, 0);
  assert.equal(api.agents.size, 1);
  assert.equal(api.tools.size, 8);
  assert.match(output.out.join('\n'), /Wpisz do \.env: ELEVENLABS_AGENT_ID=agent_1/);
  assert.doesNotMatch([...output.out, ...output.err].join('\n'), new RegExp(TEST_KEY));

  const createCall = api.calls.find(({ url, options }) => options.method === 'POST' && url.pathname === '/v1/convai/agents/create');
  const body = JSON.parse(createCall.options.body);
  const agent = body.conversation_config.agent;
  const expectedNames = [
    'build_day_plan', 'get_travel', 'get_weather', 'modify_plan', 'search_activities', 'show_on_map', 'switch_view',
    'update_profile',
  ];
  const attachedTools = [...api.tools.values()];

  assert.equal(agent.language, 'pl');
  assert.equal(agent.first_message, 'Jak się do ciebie zwracać?');
  assert.match(agent.prompt.prompt, /Nie zgaduj położenia ani odległości/);
  assert.match(agent.prompt.prompt, /dataMissing: true/);
  assert.match(agent.prompt.prompt, /next\.date/);
  assert.doesNotMatch(agent.prompt.prompt, /w menu/);
  assert.match(agent.prompt.prompt, /needs_confirmation/);
  assert.match(agent.prompt.prompt, /TOP 3/);
  assert.match(agent.prompt.prompt, /noResults: true/);
  assert.deepEqual(Object.keys(body.conversation_config.language_presets).sort(), ['en', 'uk']);
  // API odrzuca język bez `overrides` (422).
  for (const preset of Object.values(body.conversation_config.language_presets)) {
    assert.equal(typeof preset.overrides?.agent?.first_message, 'string');
  }
  assert.equal(body.platform_settings.auth.enable_auth, true);
  assert.equal(body.conversation_config.conversation.max_duration_seconds, MAX_CONVERSATION_SECONDS);
  assert.equal(body.conversation_config.turn.turn_timeout, TURN_TIMEOUT_SECONDS);
  assert.equal(body.conversation_config.turn.turn_eagerness, TURN_EAGERNESS);
  assert.equal(body.conversation_config.turn.speculative_turn, SPECULATIVE_TURN);
  assert.equal(agent.disable_first_message_interruptions, false);
  assert.equal(agent.prompt.max_tokens, AGENT_MAX_TOKENS);
  assert.equal(agent.prompt.temperature, AGENT_TEMPERATURE);
  assert.equal(agent.prompt.built_in_tools.language_detection.params.system_tool_type, 'language_detection');
  assert.deepEqual(
    attachedTools.map(({ tool_config }) => tool_config.name).sort(),
    expectedNames,
  );
  const switchViewTool = attachedTools.find(({ tool_config }) => tool_config.name === 'switch_view');
  assert.deepEqual(switchViewTool.tool_config.parameters.properties.view.enum, ['list', 'map', 'plan']);
  assert.ok(attachedTools.every(({ tool_config }) => tool_config.type === 'client' && tool_config.expects_response));
  assert.deepEqual(agent.prompt.tool_ids, attachedTools.map(({ id }) => id));
  assert.equal(ENABLE_PLAN_TOOLS, true);
  assert.deepEqual(MANAGED_TOOL_DEFINITIONS.filter(({ enabled }) => !enabled), []);
  assert.equal(createCall.options.headers['xi-api-key'], TEST_KEY);
});

test('z podanym ID aktualizuje agenta i ponowne uruchomienie nie tworzy duplikatów narzędzi', async () => {
  const api = makeApi();
  const firstOutput = capture();
  const firstCode = await runAgentSetup({
    env: { ELEVENLABS_API_KEY: TEST_KEY },
    stdout: firstOutput.stdout,
    stderr: firstOutput.stderr,
    createClient: () => api.client,
  });
  assert.equal(firstCode, 0);

  const agentId = 'agent_1';
  const stored = api.agents.get(agentId);
  stored.conversation_config.agent.prompt.tool_ids.push('unmanaged_tool_id');
  const secondOutput = capture();
  const secondCode = await runAgentSetup({
    env: { ELEVENLABS_API_KEY: TEST_KEY, ELEVENLABS_AGENT_ID: agentId },
    stdout: secondOutput.stdout,
    stderr: secondOutput.stderr,
    createClient: () => api.client,
  });

  assert.equal(secondCode, 0);
  assert.equal(api.agents.size, 1);
  assert.equal(api.tools.size, 8);
  assert.match(secondOutput.out.join('\n'), /Zaktualizowano agenta agent_1/);
  assert.doesNotMatch([...firstOutput.out, ...secondOutput.out, ...secondOutput.err].join('\n'), new RegExp(TEST_KEY));
  assert.ok(api.calls.some(({ url, options }) => options.method === 'PATCH' && url.pathname === '/v1/convai/agents/agent_1'));
  assert.equal(api.agents.get(agentId).conversation_config.agent.prompt.tool_ids.includes('unmanaged_tool_id'), true);
});

test('drugie tworzenie bez zapisanego ID używa ponownie własnych narzędzi', async () => {
  const api = makeApi();
  for (let i = 0; i < 2; i += 1) {
    const output = capture();
    const code = await runAgentSetup({
      env: { ELEVENLABS_API_KEY: TEST_KEY },
      stdout: output.stdout,
      stderr: output.stderr,
      createClient: () => api.client,
    });
    assert.equal(code, 0);
  }

  assert.equal(api.tools.size, 8);
  assert.equal(api.agents.size, 2);
  assert.equal(api.calls.filter(({ url, options }) => options.method === 'POST' && url.pathname === '/v1/convai/tools').length, 8);
});

test('zgodne współdzielone narzędzie jest ponownie użyte, a nie duplikowane ani zmieniane', async () => {
  const api = makeApi();
  const search = MANAGED_TOOL_DEFINITIONS.find(({ name }) => name === 'search_activities');
  api.tools.set('tool_shared', {
    id: 'tool_shared',
    tool_config: structuredClone(search.tool_config),
    owned: false,
  });
  const output = capture();
  const code = await runAgentSetup({
    env: { ELEVENLABS_API_KEY: TEST_KEY },
    stdout: output.stdout,
    stderr: output.stderr,
    createClient: () => api.client,
  });

  assert.equal(code, 0);
  assert.equal(api.tools.size, 8);
  assert.ok(api.calls.some(({ url, options }) => options.method === 'POST' && url.pathname === '/v1/convai/agents/create'));
  assert.equal(api.calls.some(({ url, options }) => options.method === 'PATCH' && url.pathname === '/v1/convai/tools/tool_shared'), false);
  const body = JSON.parse(api.calls.find(({ url, options }) => options.method === 'POST' && url.pathname === '/v1/convai/agents/create').options.body);
  assert.ok(body.conversation_config.agent.prompt.tool_ids.includes('tool_shared'));
});

test('klucz API nie trafia do logów także po błędzie API', async () => {
  const api = makeApi({ failAt: 'first-request' });
  const output = capture();
  const code = await runAgentSetup({
    env: { ELEVENLABS_API_KEY: TEST_KEY },
    stdout: output.stdout,
    stderr: output.stderr,
    createClient: () => api.client,
  });

  assert.equal(code, 1);
  assert.doesNotMatch([...output.out, ...output.err].join('\n'), new RegExp(TEST_KEY));
  assert.match(output.err.join('\n'), /API ElevenLabs odpowiedziało kodem 500/);
  assert.doesNotMatch(output.err.join('\n'), /sensitive upstream body/);
});

test('brak pliku .env nie jest błędem', () => {
  assert.doesNotThrow(() => loadEnvFile({
    root: 'C:\\nie-istnieje',
    load: () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); },
  }));
});
