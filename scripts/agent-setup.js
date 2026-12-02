import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElevenLabsClient, ElevenLabsError } from '../server/core/elevenlabs.js';
import {
  ENABLE_PLAN_TOOLS,
  MANAGED_TOOL_DEFINITIONS,
  buildAgentPayload,
  getEnabledToolDefinitions,
} from './agent/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AGENT_ID_PATTERN = /^[a-z0-9_-]{1,100}$/;
const TOOL_ID_PATTERN = /^[a-z0-9_-]{1,100}$/;
const PAGE_SIZE = '100';

/** Wczytuje .env jak serwer; brak pliku jest prawidłowy. */
export function loadEnvFile({ root = ROOT, load = process.loadEnvFile } = {}) {
  try {
    load(path.join(root, '.env'));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw new Error('Nie udało się odczytać pliku .env.', { cause: error });
  }
}

/**
 * Konfiguracja do podglądu nie zawiera sekretu ani identyfikatorów wymagających API.
 * @returns {object}
 */
export function dryRunConfiguration() {
  const toolIds = getEnabledToolDefinitions().map(({ name }) => `<tool-id:${name}>`);
  const agentBody = buildAgentPayload(toolIds);
  return {
    host: 'https://api.elevenlabs.io',
    note: 'Bez połączenia z API identyfikatory narzędzi i ustawienia istniejącego agenta są symboliczne; skrypt zachowa jego niezarządzane pola.',
    planToolsEnabled: ENABLE_PLAN_TOOLS,
    toolReconciliation: {
      listWorkspace: { method: 'GET', path: '/v1/convai/tools', query: { page_size: PAGE_SIZE } },
      listOwned: { method: 'GET', path: '/v1/convai/tools', query: { created_by_user_id: '@me', page_size: PAGE_SIZE } },
      listAgentTools: { method: 'GET', path: '/v1/convai/tools', query: { used_by_agent_id: '<ELEVENLABS_AGENT_ID>', page_size: PAGE_SIZE } },
      create: { method: 'POST', path: '/v1/convai/tools', body: { tool_config: '<konfiguracja narzędzia>' } },
      update: { method: 'PATCH', path: '/v1/convai/tools/<tool_id>', body: { tool_config: '<konfiguracja narzędzia>' } },
    },
    tools: getEnabledToolDefinitions().map(({ tool_config }) => tool_config),
    createAgent: {
      method: 'POST',
      path: '/v1/convai/agents/create',
      body: agentBody,
    },
    updateAgent: {
      method: 'PATCH',
      path: '/v1/convai/agents/<ELEVENLABS_AGENT_ID>',
      body: agentBody,
    },
    disabledToolDefinitions: MANAGED_TOOL_DEFINITIONS
      .filter(({ enabled }) => !enabled)
      .map(({ tool_config }) => tool_config),
  };
}

/**
 * Uruchamia konfigurację z wstrzykniętym klientem fabrycznym, co pozwala testować ją bez sieci.
 * @param {{ env?: Record<string, string | undefined>, argv?: string[], stdout?: (text: string) => void,
 *   stderr?: (text: string) => void, createClient?: (apiKey: string) => ReturnType<typeof createElevenLabsClient> }} [options]
 * @returns {Promise<number>} kod zakończenia procesu
 */
export async function runAgentSetup({
  env = process.env,
  argv = [],
  stdout = console.log,
  stderr = console.error,
  createClient = (apiKey) => createElevenLabsClient({ apiKey }),
} = {}) {
  if (argv.some((arg) => arg !== '--dry-run') || argv.filter((arg) => arg === '--dry-run').length > 1) {
    stderr('Nieznana opcja. Dostępna opcja: --dry-run.');
    return 1;
  }

  if (argv.includes('--dry-run')) {
    stdout(JSON.stringify(dryRunConfiguration(), null, 2));
    return 0;
  }

  const apiKey = env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    stderr('Brak ELEVENLABS_API_KEY. Dodaj klucz do pliku .env i uruchom skrypt ponownie.');
    return 1;
  }

  const agentId = env.ELEVENLABS_AGENT_ID?.trim() || null;
  if (agentId && !AGENT_ID_PATTERN.test(agentId)) {
    stderr('Nieprawidłowe ELEVENLABS_AGENT_ID. Skopiuj ID agenta z ElevenLabs.');
    return 1;
  }

  try {
    const client = createClient(apiKey);
    const result = await synchronizeAgent({ client, agentId });
    if (result.created) {
      stdout(`Utworzono agenta. ID: ${result.agentId}`);
      stdout(`Wpisz do .env: ELEVENLABS_AGENT_ID=${result.agentId}`);
    } else {
      stdout(`Zaktualizowano agenta ${result.agentId}.`);
    }
    return 0;
  } catch (error) {
    stderr(error instanceof ElevenLabsError ? error.message : 'Nie udało się skonfigurować agenta ElevenLabs. Sprawdź dostęp API i spróbuj ponownie.');
    return 1;
  }
}

/**
 * Synchronizuje zarządzane narzędzia, a następnie tworzy agenta albo aktualizuje wskazany.
 * @param {{ client: ReturnType<typeof createElevenLabsClient>, agentId: string | null }} options
 */
async function synchronizeAgent({ client, agentId }) {
  const ownedTools = await listTools(client, { created_by_user_id: '@me' });
  const workspaceTools = await listTools(client, {});
  const attachedTools = agentId ? await listTools(client, { used_by_agent_id: agentId }) : [];
  const ownedIds = new Set(ownedTools.map(({ id }) => id));
  const activeDefinitions = getEnabledToolDefinitions();
  const activeToolIds = [];

  for (const definition of activeDefinitions) {
    const attached = findNamedTool(attachedTools, definition.name);
    const owned = attached ? null : findNamedTool(ownedTools, definition.name);
    const workspace = attached || owned ? null : findNamedTool(workspaceTools, definition.name);
    const existing = attached ?? owned ?? workspace;
    if (existing) {
      const toolId = readSafeId(existing.id, 'narzędzia');
      if (!ownedIds.has(toolId)) {
        if (!matchesConfig(existing.tool_config, definition.tool_config)) {
          throw new Error(`Narzędzie „${definition.name}” już istnieje i jest współdzielone, ale ma inną konfigurację. Nie zmieniono go.`);
        }
        activeToolIds.push(toolId);
        continue;
      }
      await client.request('PATCH', `/v1/convai/tools/${toolId}`, {
        body: { tool_config: definition.tool_config },
      });
      activeToolIds.push(toolId);
      continue;
    }

    const created = await client.request('POST', '/v1/convai/tools', {
      body: { tool_config: definition.tool_config },
    });
    activeToolIds.push(readSafeId(created?.id, 'narzędzia'));
  }

  const managedNames = new Set(MANAGED_TOOL_DEFINITIONS.map(({ name }) => name));
  const managedIds = new Set(
    [...ownedTools, ...attachedTools]
      .filter((tool) => managedNames.has(toolName(tool)))
      .map((tool) => tool.id)
      .filter((id) => typeof id === 'string'),
  );

  if (!agentId) {
    const created = await client.request('POST', '/v1/convai/agents/create', {
      body: buildAgentPayload(activeToolIds),
    });
    return { created: true, agentId: readSafeId(created?.agent_id, 'agenta') };
  }

  const current = await client.request('GET', `/v1/convai/agents/${agentId}`);
  const body = buildUpdatePayload(current, activeToolIds, managedIds);
  const updated = await client.request('PATCH', `/v1/convai/agents/${agentId}`, { body });
  return { created: false, agentId: readSafeId(updated?.agent_id ?? agentId, 'agenta') };
}

/** Pobiera wszystkie strony listy zgodnie z kontraktem API ElevenLabs. */
async function listTools(client, filters) {
  const tools = [];
  const cursors = new Set();
  let cursor;
  let done = false;
  while (!done) {
    const response = await client.request('GET', '/v1/convai/tools', {
      query: { ...filters, page_size: PAGE_SIZE, ...(cursor ? { cursor } : {}) },
    });
    if (!Array.isArray(response?.tools)) throw new Error('Niepoprawna odpowiedź listy narzędzi.');
    tools.push(...response.tools);
    if (!response.has_more) {
      done = true;
      continue;
    }
    cursor = response.next_cursor;
    if (typeof cursor !== 'string' || cursor === '' || cursors.has(cursor)) {
      throw new Error('Niepoprawna paginacja listy narzędzi.');
    }
    cursors.add(cursor);
  }
  return tools;
}

/** @param {unknown[]} tools @param {string} name */
function findNamedTool(tools, name) {
  const matches = tools.filter((tool) => toolName(tool) === name && tool?.tool_config?.type === 'client');
  if (matches.length > 1) throw new Error(`Znaleziono kilka narzędzi „${name}”; popraw duplikaty w ElevenLabs.`);
  return matches[0] ?? null;
}

/** Współdzielone narzędzie można podpiąć bez zmian tylko wtedy, gdy zawiera naszą konfigurację. */
function matchesConfig(actual, expected) {
  if (!actual || typeof actual !== 'object') return false;
  return Object.entries(expected).every(([key, value]) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return matchesConfig(actual[key], value);
    }
    if (Array.isArray(value)) return JSON.stringify(actual[key]) === JSON.stringify(value);
    return actual[key] === value;
  });
}

/** @param {any} tool */
function toolName(tool) {
  return tool?.tool_config?.name ?? tool?.name ?? null;
}

/** @param {unknown} value @param {string} kind */
function readSafeId(value, kind) {
  if (typeof value !== 'string' || !TOOL_ID_PATTERN.test(value)) {
    throw new Error(`API nie zwróciło prawidłowego ID ${kind}.`);
  }
  return value;
}

/**
 * PATCH zachowuje inne ustawienia agenta i niezarządzane narzędzia, ale zastępuje nasze pola.
 * @param {any} current
 * @param {string[]} activeToolIds
 * @param {Set<string>} managedToolIds
 */
function buildUpdatePayload(current, activeToolIds, managedToolIds) {
  const currentConversation = current?.conversation_config ?? {};
  const currentAgent = currentConversation.agent ?? {};
  const currentPrompt = { ...(currentAgent.prompt ?? {}) };
  delete currentPrompt.tools; // pole jest przestarzałe i nie może współistnieć z tool_ids

  const existingToolIds = Array.isArray(currentAgent.prompt?.tool_ids)
    ? currentAgent.prompt.tool_ids.filter((id) => typeof id === 'string' && !managedToolIds.has(id))
    : [];
  const builtInTools = { ...(currentAgent.prompt?.built_in_tools ?? {}) };
  const configured = buildAgentPayload(activeToolIds).conversation_config;
  const managedAgent = configured.agent;
  const managedBuiltIns = managedAgent.prompt.built_in_tools;
  const languagePresets = { ...(currentConversation.language_presets ?? {}) };
  for (const [language, preset] of Object.entries(configured.language_presets)) {
    languagePresets[language] = { ...(languagePresets[language] ?? {}), ...preset };
  }

  return {
    name: 'Śledź Gdańsk',
    conversation_config: {
      ...currentConversation,
      conversation: {
        ...(currentConversation.conversation ?? {}),
        ...(configured.conversation ?? {}),
      },
      turn: {
        ...(currentConversation.turn ?? {}),
        ...(configured.turn ?? {}),
      },
      language_presets: languagePresets,
      agent: {
        ...currentAgent,
        ...managedAgent,
        prompt: {
          ...currentPrompt,
          ...managedAgent.prompt,
          tool_ids: [...new Set([...existingToolIds, ...activeToolIds])],
          built_in_tools: { ...builtInTools, ...managedBuiltIns },
        },
      },
    },
    platform_settings: {
      ...(current?.platform_settings ?? {}),
      auth: { enable_auth: true },
    },
  };
}

/** Uruchomienie skryptu bez wpływu na import modułu w testach. */
async function main() {
  try {
    loadEnvFile();
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  return runAgentSetup({ argv: process.argv.slice(2) });
}

function isRunDirectly() {
  const entry = process.argv[1];
  return Boolean(entry) && existsSync(entry)
    && realpathSync.native(entry) === realpathSync.native(fileURLToPath(import.meta.url));
}

if (isRunDirectly()) process.exitCode = await main();
