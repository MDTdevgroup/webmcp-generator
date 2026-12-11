/**
 * WebMCP Adapter Blueprint
 * Conforms to the W3C Web Model Context Protocol (WebMCP Imperative API):
 * https://developer.chrome.com/docs/ai/webmcp/imperative-api
 *
 * Translates declarative capability records into standard WebMCP tool objects
 * with inputSchema, annotations (readOnlyHint, consequentialHint), signal cancellation,
 * and runtime execution bindings (service calls, redux state actions, SPA router).
 */

/**
 * Creates a standard WebMCP tool definition from a discovered capability.
 * Reference: https://developer.chrome.com/docs/ai/webmcp/imperative-api#provide-model-context
 *
 * @param {object} capability - Capability record discovered by the agent.
 * @param {object} [runtime] - Live application singletons in the browser.
 * @param {object} [runtime.api] - Pulse ApiService singleton.
 * @param {object} [runtime.store] - Redux store singleton.
 * @param {object} [runtime.window] - Window object (defaults to global window).
 * @returns {object} WebMCP tool object ready for document.modelContext.registerTool().
 */
export function createWebMcpTool(capability, runtime = {}) {
  const win = runtime.window || (typeof window !== 'undefined' ? window : globalThis);
  const api = runtime.api || (win && (win.__PULSE_API__ || win.apiService));
  const store = runtime.store || (win && (win.__PULSE_STORE__ || win.store));

  const {
    name,
    description,
    inputSchema = { type: 'object', properties: {} },
    annotations = {},
    readOnlyHint = false,
    consequentialHint = false,
    untrustedContentHint = false,
    debugging = false,
    implementation = {},
  } = capability;

  return {
    name,
    description,
    inputSchema,
    // WebMCP Tool Annotations: https://developer.chrome.com/docs/ai/webmcp/imperative-api#tool-annotations-optional
    annotations: {
      readOnlyHint: Boolean(annotations.readOnlyHint ?? readOnlyHint),
      consequentialHint: Boolean(annotations.consequentialHint ?? consequentialHint),
      untrustedContentHint: Boolean(annotations.untrustedContentHint ?? untrustedContentHint),
      debugging: Boolean(annotations.debugging ?? debugging),
    },
    // WebMCP Cancellation via AbortSignal: https://developer.chrome.com/docs/ai/webmcp/imperative-api#handle-tool-cancellation
    execute: async (params = {}, { signal } = {}) => {
      signal?.throwIfAborted?.();

      try {
        console.debug(`[WebMCP] Executing ${name}:`, params);
        let result;

        // 1. Service API call (e.g. api.fetchEvents(params) or positional args)
        if (implementation.type === 'service_call') {
          if (!api) {
            throw new Error(`[WebMCP] Cannot execute '${name}': ApiService is not available in current window.`);
          }
          const methodName = implementation.method || implementation.methodName;
          const fn = api[methodName];
          if (typeof fn !== 'function') {
            throw new Error(`[WebMCP] Method '${methodName}' not found on ApiService.`);
          }
          const propKeys = Object.keys(inputSchema?.properties || {});
          if (fn.length > 2 || (fn.length === 1 && propKeys.length === 1 && params && typeof params === 'object' && propKeys[0] in params)) {
            const positionalArgs = propKeys.map((k) => params[k]);
            result = await fn.apply(api, [...positionalArgs, { signal }]);
          } else {
            result = await fn.call(api, params, { signal });
          }
        }

        // 1b. Direct HTTP fetch (for apps using inline fetch / TanStack Query / axios)
        else if (implementation.type === 'http_fetch') {
          if (!implementation.url) {
            throw new Error(`[WebMCP] Missing 'url' for http_fetch tool '${name}'.`);
          }
          const httpMethod = (implementation.httpMethod || 'GET').toUpperCase();
          const consumedKeys = new Set();
          let resolvedUrl = implementation.url.replace(/\{([^}]+)\}/g, (_match, key) => {
            consumedKeys.add(key);
            if (params[key] === undefined || params[key] === null) {
              throw new Error(`[WebMCP] Missing path parameter '${key}' for '${name}'.`);
            }
            return encodeURIComponent(String(params[key]));
          });

          const remaining = {};
          for (const [key, val] of Object.entries(params || {})) {
            if (!consumedKeys.has(key) && val !== undefined) {
              remaining[key] = val;
            }
          }

          const fetchOptions = { method: httpMethod };
          if (signal) fetchOptions.signal = signal;

          if (httpMethod === 'GET' || httpMethod === 'DELETE') {
            const qs = new URLSearchParams();
            for (const [k, v] of Object.entries(remaining)) {
              qs.append(k, String(v));
            }
            const queryStr = qs.toString();
            if (queryStr) {
              resolvedUrl += (resolvedUrl.includes('?') ? '&' : '?') + queryStr;
            }
          } else {
            fetchOptions.headers = { 'Content-Type': 'application/json' };
            if (Object.keys(remaining).length > 0) {
              fetchOptions.body = JSON.stringify(remaining);
            }
          }

          const fetchFn = runtime.fetch || (typeof fetch === 'function' ? fetch : win.fetch);
          const response = await fetchFn(resolvedUrl, fetchOptions);
          if (!response.ok) {
            throw new Error(`HTTP ${response.status} ${response.statusText || ''}`.trim());
          }
          const contentType = response.headers?.get?.('content-type') || '';
          result = contentType.includes('application/json') ? await response.json() : await response.text();
        }

        // 2. Redux / Store state action (e.g. store.dispatch({ type, payload }) or store[action](...))
        else if (implementation.type === 'redux_action') {
          if (!store || typeof store.dispatch !== 'function') {
            throw new Error(`[WebMCP] Cannot execute '${name}': Redux store is not available in current window.`);
          }
          const actionType = implementation.action || implementation.actionType;
          result = store.dispatch({ type: actionType, payload: params });
        }

        // 3. SPA Client Router Navigation (e.g. history.pushState)
        else if (implementation.type === 'router_navigate') {
          const dest = implementation.route || params.page || params.route || '/';
          if (win && win.history && typeof win.history.pushState === 'function') {
            win.history.pushState({}, '', dest);
            if (typeof PopStateEvent !== 'undefined' && typeof win.dispatchEvent === 'function') {
              win.dispatchEvent(new PopStateEvent('popstate'));
            }
          }
          result = { navigatedTo: dest };
        } else {
          throw new Error(`[WebMCP] Unknown implementation type: '${implementation.type}'`);
        }

        return {
          content: [
            {
              type: 'text',
              text: typeof result === 'string' ? result : JSON.stringify(result, null, 2),
            },
          ],
          data: result,
        };
      } catch (err) {
        console.error(`[WebMCP] Execution error in '${name}':`, err);
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Error in ${name}: ${err.message || String(err)}`,
            },
          ],
        };
      }
    },
  };
}

/**
 * Registers an array of capabilities to document.modelContext.
 *
 * @param {Array<object>} capabilities - Discovered capability records.
 * @param {object} [options]
 * @param {string} [options.apiImportPath='/src/services/api.js']
 * @param {string} [options.storeImportPath='/src/store/index.js']
 * @returns {Promise<number>} Number of successfully registered tools.
 */
export async function registerCapabilities(capabilities = [], options = {}) {
  const win = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});
  const doc = typeof document !== 'undefined' ? document : (win.document || {});

  // Resolve modelContext (targets standard document.modelContext with navigator fallback)
  const modelContext = doc.modelContext || (win.navigator && win.navigator.modelContext) || win.__modelContext;

  if (!modelContext || typeof modelContext.registerTool !== 'function') {
    console.warn('[WebMCP] document.modelContext.registerTool is not available. Please install the WebMCP polyfill.');
    return 0;
  }

  // Resolve application API service singleton in browser context
  let api = win.__PULSE_API__ || win.apiService;
  if (!api && options.apiImportPath) {
    try {
      const imported = await import(/* @vite-ignore */ options.apiImportPath);
      api = imported.default || imported.apiService || imported;
    } catch {
      // Dynamic import may fail if not in Vite dev mode; fall back to mock or window
    }
  }

  // Resolve application Redux store singleton in browser context
  let store = win.__PULSE_STORE__ || win.store;
  if (!store && options.storeImportPath) {
    try {
      const importedStore = await import(/* @vite-ignore */ options.storeImportPath);
      store = importedStore.default || importedStore.store || importedStore;
    } catch {
      // Dynamic import may fail if not in Vite dev mode; fall back to window.store
    }
  }

  const runtime = { api, store, window: win };
  let count = 0;

  for (const capability of capabilities) {
    try {
      const tool = createWebMcpTool(capability, runtime);
      await modelContext.registerTool(tool);
      count++;
    } catch (err) {
      console.warn(`[WebMCP] Failed to register tool '${capability.name}':`, err.message);
    }
  }

  console.info(`[WebMCP] Registered ${count} tools with document.modelContext`);
  return count;
}
