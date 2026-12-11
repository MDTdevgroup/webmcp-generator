import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { zodTextFormat } from '../../agentlib/node_modules/openai/helpers/zod.mjs';

import {
  resolveSafePath,
  toRelativePath,
  createListFilesTool,
  createReadFileTool,
  createCodebaseTools,
} from '../src/tools/index.js';
import {
  CapabilitiesOutputSchema,
  parseCapabilitiesOutput,
} from '../src/agent.js';
import {
  createWebMcpTool,
  registerCapabilities,
  generateWebMcpBundle,
} from '../src/generator/index.js';
import { toAgentLibTool } from '../examples/webmcpBridge.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PULSE_FRONTEND_ROOT = path.resolve(__dirname, '../../pulse/frontend');
const GENERATED_JSON_PATH = path.resolve(__dirname, '../generated/discovered-capabilities.json');
const GENERATED_BUNDLE_PATH = path.resolve(__dirname, '../generated/pulse.webmcp.js');

describe('1. Sandboxed Path Helpers & Filesystem Tools', () => {
  it('resolves valid frontend paths and blocks parent/backend traversal or sibling-prefix bypasses', () => {
    const apiPath = resolveSafePath(PULSE_FRONTEND_ROOT, 'src/services/api.js');
    assert.equal(toRelativePath(PULSE_FRONTEND_ROOT, apiPath), 'src/services/api.js');

    // Leading slash should resolve inside rootDir, not OS root "/"
    const leadingSlashPath = resolveSafePath(PULSE_FRONTEND_ROOT, '/src/App.jsx');
    assert.equal(toRelativePath(PULSE_FRONTEND_ROOT, leadingSlashPath), 'src/App.jsx');

    // Block escaping into ../backend
    assert.throws(
      () => resolveSafePath(PULSE_FRONTEND_ROOT, '../backend/src/application/dto/Event.dto.js'),
      /Access denied/
    );

    // Block sibling-prefix bypass (e.g. ../frontend-evil)
    assert.throws(
      () => resolveSafePath(PULSE_FRONTEND_ROOT, '../frontend-evil/secret.js'),
      /Access denied/
    );
  });

  it('list_files lists entries, suffixes directories with "/", and hides ignored folders', async () => {
    const listFiles = createListFilesTool(PULSE_FRONTEND_ROOT);

    // Passing { signal: null } mimics agentlib's default context
    const rootListing = await listFiles.func({ dirPath: '.' }, { signal: null });
    assert.equal(rootListing.dirPath, '.');
    assert.ok(Array.isArray(rootListing.entries));
    assert.ok(rootListing.entries.includes('src/'));
    assert.ok(!rootListing.entries.includes('node_modules/'));
    assert.ok(!rootListing.entries.includes('.git/'));

    // Calling list_files on a regular file returns an error object (ENOTDIR) instead of crashing
    const fileAsDir = await listFiles.func({ dirPath: 'src/App.jsx' }, { signal: null });
    assert.ok(fileAsDir.error, 'Expected ENOTDIR error when listing a file');
  });

  it('read_file handles { signal: null }, clamps line ranges, and rejects invalid bounds', async () => {
    const readFileTool = createReadFileTool(PULSE_FRONTEND_ROOT);

    // 1. Standard read with { signal: null }
    const fullRead = await readFileTool.func({ filePath: 'src/App.jsx' }, { signal: null });
    assert.equal(fullRead.filePath, 'src/App.jsx');
    assert.equal(fullRead.error, undefined);
    assert.equal(fullRead.truncated, false);
    assert.ok(fullRead.totalLines > 50);
    assert.match(fullRead.content, /^1: /);

    // 2. Programmatic line range clamping
    const sliceRead = await readFileTool.func(
      { filePath: 'src/App.jsx', startLine: 10, endLine: 15 },
      { signal: null }
    );
    assert.equal(sliceRead.startLine, 10);
    assert.equal(sliceRead.endLine, 15);
    assert.equal(sliceRead.truncated, true);
    assert.match(sliceRead.content, /^10: /);

    // 3. Rejects endLine < startLine via withValidation
    await assert.rejects(
      () => readFileTool.func({ filePath: 'src/App.jsx', startLine: 20, endLine: 10 }, { signal: null }),
      /ToolArgumentInvalid/
    );

    // 4. Honors AbortSignal cancellation
    const abortController = new AbortController();
    abortController.abort();
    await assert.rejects(
      () => readFileTool.func({ filePath: 'src/App.jsx' }, { signal: abortController.signal }),
      /AbortError/
    );

    // 5. createCodebaseTools returns [list_files, read_file] directly
    const tools = createCodebaseTools(PULSE_FRONTEND_ROOT);
    assert.deepEqual(
      tools.map((t) => t.name),
      ['list_files', 'read_file']
    );
  });
});

describe('2. OpenAI Strict Zod Schema & WebMCP Normalization', () => {
  it('compiles CapabilitiesOutputSchema cleanly with OpenAI strict zodTextFormat', () => {
    const format = zodTextFormat(CapabilitiesOutputSchema, 'output');
    assert.equal(format.strict, true);
    assert.equal(format.type, 'json_schema');
  });

  it('transforms DiscoveredCapabilitySchema records into WebMCP inputSchema and annotations', () => {
    const rawFromLlm = {
      capabilities: [
        {
          name: 'pulse_fetch_events',
          description: 'Fetch events with optional city and impact filters',
          parameters: [
            {
              name: 'city',
              type: 'string',
              description: 'City name',
              required: true,
              enumValues: null,
            },
            {
              name: 'impactLevel',
              type: 'string',
              description: 'Impact level filter',
              required: false,
              enumValues: ['low', 'medium', 'high'],
            },
          ],
          annotations: {
            readOnlyHint: true,
            consequentialHint: false,
            untrustedContentHint: false,
            debugging: false,
          },
          implementation: {
            type: 'service_call',
            method: 'fetchEvents',
            httpMethod: null,
            url: null,
            action: null,
            route: null,
            module: 'src/services/api.js',
          },
        },
      ],
    };

    const normalized = parseCapabilitiesOutput(JSON.stringify(rawFromLlm));
    assert.equal(normalized.length, 1);

    const cap = normalized[0];
    assert.equal(cap.name, 'pulse_fetch_events');
    assert.deepEqual(cap.inputSchema, {
      type: 'object',
      properties: {
        city: { type: 'string', description: 'City name' },
        impactLevel: {
          type: 'string',
          description: 'Impact level filter',
          enum: ['low', 'medium', 'high'],
        },
      },
      required: ['city'],
    });
    assert.deepEqual(cap.annotations, {
      readOnlyHint: true,
      consequentialHint: false,
      untrustedContentHint: false,
      debugging: false,
    });
  });
});

describe('3. WebMCP Polyfill, Adapter Blueprint & Generated Pulse Bundle', () => {
  it('installs document.modelContext polyfill and executes service_call, redux_action, and router_navigate tools', async () => {
    globalThis.__WEBMCP_FORCE_POLYFILL__ = true;
    await import('../src/generator/polyfill.js');

    assert.ok(globalThis.document?.modelContext, 'Expected document.modelContext to be installed');

    // Create mock Pulse runtime (ApiService, Redux Store, Window History)
    const calls = [];
    const mockApi = {
      async fetchEvents(filters = {}) {
        calls.push({ kind: 'api.fetchEvents', filters });
        return { data: [{ id: '1', city: filters.city || 'All' }] };
      },
      async fetchEventById(id) {
        calls.push({ kind: 'api.fetchEventById', id });
        return { data: { id, title: 'SXSW' } };
      },
      async addFavorite(city, state, country, nextEvent, forecast) {
        calls.push({ kind: 'api.addFavorite', args: [city, state, country, nextEvent, forecast] });
        return { success: true, city, country };
      },
    };

    const dispatchedActions = [];
    const mockStore = {
      dispatch(action) {
        dispatchedActions.push(action);
        return action;
      },
    };

    const pushedRoutes = [];
    globalThis.window = globalThis;
    globalThis.__PULSE_API__ = mockApi;
    globalThis.__PULSE_STORE__ = mockStore;
    globalThis.history = {
      pushState(_state, _title, url) {
        pushedRoutes.push(url);
      },
    };

    // Verify generated/discovered-capabilities.json is valid if present
    if (fs.existsSync(GENERATED_JSON_PATH)) {
      const generatedCaps = JSON.parse(fs.readFileSync(GENERATED_JSON_PATH, 'utf8'));
      assert.ok(Array.isArray(generatedCaps) && generatedCaps.length > 0, 'Expected non-empty generated capabilities');
    }

    // Use a representative fixture capability set so tests stay independent of the last explored repo
    const capabilities = [
      {
        name: 'app_fetch_events',
        description: 'Fetch events',
        inputSchema: { type: 'object', properties: { city: { type: 'string' } }, required: [] },
        annotations: { readOnlyHint: true, consequentialHint: false, untrustedContentHint: false, debugging: false },
        implementation: { type: 'service_call', method: 'fetchEvents', action: null, route: null, module: 'src/services/api.js' },
      },
      {
        name: 'app_fetch_event_by_id',
        description: 'Fetch event by ID',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        annotations: { readOnlyHint: true, consequentialHint: false, untrustedContentHint: false, debugging: false },
        implementation: { type: 'service_call', method: 'fetchEventById', action: null, route: null, module: 'src/services/api.js' },
      },
      {
        name: 'app_add_favorite',
        description: 'Add favorite location',
        inputSchema: {
          type: 'object',
          properties: {
            city: { type: 'string' },
            state: { type: 'string' },
            country: { type: 'string' },
            nextEvent: { type: 'string' },
            forecast: { type: 'string' },
          },
          required: ['city', 'country'],
        },
        annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false, debugging: false },
        implementation: { type: 'service_call', method: 'addFavorite', action: null, route: null, module: 'src/services/api.js' },
      },
      {
        name: 'app_update_event_filters',
        description: 'Update event filters',
        inputSchema: { type: 'object', properties: { city: { type: 'string' }, impactLevel: { type: 'string' } }, required: [] },
        annotations: { readOnlyHint: false, consequentialHint: false, untrustedContentHint: false, debugging: false },
        implementation: { type: 'redux_action', method: null, action: 'events/setFilters', route: null, module: 'src/store/slices/eventSlice.js' },
      },
      {
        name: 'app_navigate_analytics',
        description: 'Navigate to analytics',
        inputSchema: { type: 'object', properties: {}, required: [] },
        annotations: { readOnlyHint: false, consequentialHint: false, untrustedContentHint: false, debugging: false },
        implementation: { type: 'router_navigate', method: null, action: null, route: '/analytics', module: 'src/App.jsx' },
      },
    ];

    // Compile bundle string and verify it generates cleanly
    const bundleCode = generateWebMcpBundle(capabilities, { appName: 'test-app' });
    assert.ok(bundleCode.includes('app_fetch_events'));

    // Register capabilities onto document.modelContext
    const registeredCount = await registerCapabilities(capabilities);
    assert.equal(registeredCount, capabilities.length);

    const registeredTools = await globalThis.document.modelContext.getTools();
    assert.equal(registeredTools.length, capabilities.length);

    // 1. Execute filter-object service_call (fetchEvents)
    const eventsResult = await globalThis.document.modelContext.executeTool('app_fetch_events', {
      city: 'Austin',
    });
    assert.equal(eventsResult.isError, undefined);
    assert.equal(calls[0].kind, 'api.fetchEvents');
    assert.equal(calls[0].filters.city, 'Austin');

    // 2. Execute single-arg positional service_call (fetchEventById)
    const eventByIdResult = await globalThis.document.modelContext.executeTool('app_fetch_event_by_id', {
      id: 'evt-99',
    });
    assert.equal(eventByIdResult.isError, undefined);
    assert.equal(calls[1].kind, 'api.fetchEventById');
    assert.equal(calls[1].id, 'evt-99');

    // 3. Execute multi-arg positional service_call (addFavorite)
    const addFavResult = await globalThis.document.modelContext.executeTool('app_add_favorite', {
      city: 'Austin',
      state: 'TX',
      country: 'USA',
      nextEvent: 'ACL Fest',
      forecast: '+18%',
    });
    assert.equal(addFavResult.isError, undefined);
    assert.equal(calls[2].kind, 'api.addFavorite');
    assert.deepEqual(calls[2].args, ['Austin', 'TX', 'USA', 'ACL Fest', '+18%']);

    // 4. Execute redux_action (events/setFilters)
    const reduxResult = await globalThis.document.modelContext.executeTool('app_update_event_filters', {
      city: 'Miami',
      impactLevel: 'high',
    });
    assert.equal(reduxResult.isError, undefined);
    assert.equal(dispatchedActions[0].type, 'events/setFilters');
    assert.equal(dispatchedActions[0].payload.city, 'Miami');

    // 5. Execute router_navigate (/analytics)
    const navResult = await globalThis.document.modelContext.executeTool('app_navigate_analytics', {});
    assert.equal(navResult.isError, undefined);
    assert.equal(pushedRoutes[0], '/analytics');
  });

  it('supports AbortSignal tool unregistration in document.modelContext.registerTool', async () => {
    const controller = new AbortController();
    const tempTool = createWebMcpTool({
      name: 'pulse_temp_tool',
      description: 'Temporary tool',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      implementation: { type: 'router_navigate', route: '/map' },
    });

    await globalThis.document.modelContext.registerTool(tempTool, { signal: controller.signal });
    let tools = await globalThis.document.modelContext.getTools();
    assert.ok(tools.some((t) => t.name === 'pulse_temp_tool'));

    // Aborting the signal removes the tool from document.modelContext
    controller.abort();
    tools = await globalThis.document.modelContext.getTools();
    assert.ok(!tools.some((t) => t.name === 'pulse_temp_tool'));
  });

  it('bridges WebMCP tool descriptors into agentlib tools via Playwright page.evaluate', async () => {
    const evaluatedCalls = [];
    const mockPage = {
      async evaluate(fn, payload) {
        evaluatedCalls.push(payload);
        return { content: [{ type: 'text', text: 'ok' }], data: { city: payload.toolArgs.city } };
      },
    };

    const agentTool = toAgentLibTool(
      {
        name: 'pulse_fetch_events',
        description: 'Fetch events',
        inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
        annotations: { readOnlyHint: true, consequentialHint: false },
      },
      mockPage
    );

    assert.equal(agentTool.name, 'pulse_fetch_events');
    assert.equal(agentTool.annotations.readOnlyHint, true);

    const result = await agentTool.func({ city: 'Austin' }, { signal: null });
    assert.equal(evaluatedCalls.length, 1);
    assert.deepEqual(evaluatedCalls[0], {
      toolName: 'pulse_fetch_events',
      toolArgs: { city: 'Austin' },
    });
    assert.deepEqual(result.data, { city: 'Austin' });
  });

  it('executes http_fetch capabilities with path placeholders, query params, and JSON bodies', async () => {
    const fetchCalls = [];
    const mockFetch = async (url, options) => {
      fetchCalls.push({ url, options });
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ ok: true, url }),
      };
    };

    const getTool = createWebMcpTool(
      {
        name: 'app_fetch_todos',
        description: 'Fetch todos',
        inputSchema: { type: 'object', properties: { userId: { type: 'integer' } }, required: [] },
        annotations: { readOnlyHint: true, consequentialHint: false },
        implementation: {
          type: 'http_fetch',
          httpMethod: 'GET',
          url: 'https://jsonplaceholder.typicode.com/todos?_limit=20',
        },
      },
      { fetch: mockFetch }
    );

    const getRes = await getTool.execute({ userId: 1 });
    assert.equal(getRes.isError, undefined);
    assert.equal(fetchCalls[0].url, 'https://jsonplaceholder.typicode.com/todos?_limit=20&userId=1');
    assert.equal(fetchCalls[0].options.method, 'GET');

    const patchTool = createWebMcpTool(
      {
        name: 'app_toggle_todo',
        description: 'Toggle todo',
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'integer' }, completed: { type: 'boolean' } },
          required: ['id', 'completed'],
        },
        annotations: { readOnlyHint: false, consequentialHint: true },
        implementation: {
          type: 'http_fetch',
          httpMethod: 'PATCH',
          url: 'https://jsonplaceholder.typicode.com/todos/{id}',
        },
      },
      { fetch: mockFetch }
    );

    const patchRes = await patchTool.execute({ id: 42, completed: true });
    assert.equal(patchRes.isError, undefined);
    assert.equal(fetchCalls[1].url, 'https://jsonplaceholder.typicode.com/todos/42');
    assert.equal(fetchCalls[1].options.method, 'PATCH');
    assert.equal(fetchCalls[1].options.body, JSON.stringify({ completed: true }));
  });
});
