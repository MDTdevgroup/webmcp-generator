/**
 * Browser-native WebMCP Polyfill
 * Conforms to the W3C Web Model Context Protocol (WebMCP Imperative API):
 * https://developer.chrome.com/docs/ai/webmcp/imperative-api
 *
 * Implements:
 * - document.modelContext.registerTool(tool, options)
 * - document.modelContext.getTools(options)
 * - document.modelContext.executeTool(tool, args, options)
 * - document.modelContext.addEventListener('toolchange', callback)
 */

(function installWebMcpPolyfill() {
  const targetScope = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);

  if (!targetScope.navigator) {
    try {
      targetScope.navigator = {};
    } catch {}
  }

  if (!targetScope.document) {
    try {
      targetScope.document = {};
    } catch {}
  }

  if (targetScope.document && targetScope.document.modelContext && !targetScope.__WEBMCP_FORCE_POLYFILL__) {
    return;
  }

  class ModelContextRegistry {
    constructor() {
      this.tools = new Map();
      this.listeners = new Map();
    }

    addEventListener(event, callback) {
      if (!this.listeners.has(event)) {
        this.listeners.set(event, new Set());
      }
      this.listeners.get(event).add(callback);
    }

    removeEventListener(event, callback) {
      if (this.listeners.has(event)) {
        this.listeners.get(event).delete(callback);
      }
    }

    _dispatchEvent(event, detail) {
      const callbacks = this.listeners.get(event);
      if (callbacks) {
        for (const cb of callbacks) {
          try {
            cb({ type: event, detail });
          } catch (e) {
            console.error(`[WebMCP Polyfill] Event listener error:`, e);
          }
        }
      }
    }

    /**
     * Registers a WebMCP tool.
     */
    async registerTool(tool, options = {}) {
      if (!tool || typeof tool !== 'object') {
        throw new TypeError('Tool definition must be an object');
      }
      if (!tool.name || typeof tool.name !== 'string') {
        throw new TypeError('Tool name must be a non-empty string');
      }
      if (typeof tool.execute !== 'function') {
        throw new TypeError(`Tool '${tool.name}' must have an execute function`);
      }

      const annotations = tool.annotations || {};
      const record = {
        name: tool.name,
        description: tool.description || '',
        inputSchema: tool.inputSchema || { type: 'object', properties: {} },
        annotations: {
          readOnlyHint: Boolean(annotations.readOnlyHint ?? tool.readOnlyHint),
          consequentialHint: Boolean(annotations.consequentialHint ?? tool.consequentialHint),
          untrustedContentHint: Boolean(annotations.untrustedContentHint ?? tool.untrustedContentHint),
          debugging: Boolean(annotations.debugging ?? tool.debugging),
        },
        execute: tool.execute,
        signal: options.signal,
      };

      if (options.signal) {
        options.signal.addEventListener('abort', () => {
          this.tools.delete(tool.name);
          this._dispatchEvent('toolchange', { removed: tool.name });
        });
      }

      this.tools.set(tool.name, record);
      this._dispatchEvent('toolchange', { added: tool.name });
      return true;
    }

    /**
     * Unregisters a WebMCP tool by name.
     */
    async unregisterTool(name) {
      const deleted = this.tools.delete(name);
      if (deleted) {
        this._dispatchEvent('toolchange', { removed: name });
      }
      return deleted;
    }

    /**
     * Retrieves all registered tools.
     */
    async getTools() {
      return Array.from(this.tools.values()).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: t.annotations,
      }));
    }

    /**
     * Backward-compatible alias for getTools.
     */
    async listTools() {
      return this.getTools();
    }

    /**
     * Validates params against JSON schema properties and required fields.
     */
    validateParams(schema, params = {}) {
      if (!schema || typeof schema !== 'object') return;

      if (Array.isArray(schema.required)) {
        for (const req of schema.required) {
          if (params[req] === undefined || params[req] === null) {
            throw new Error(`Missing required parameter: '${req}'`);
          }
        }
      }

      if (schema.properties && typeof schema.properties === 'object') {
        for (const [key, prop] of Object.entries(schema.properties)) {
          const val = params[key];
          if (val === undefined) continue;

          if (Array.isArray(prop.enum) && !prop.enum.includes(val)) {
            throw new Error(`Invalid value for parameter '${key}': '${val}'. Allowed values: ${prop.enum.join(', ')}`);
          }
        }
      }
    }

    /**
     * Executes a registered tool.
     */
    async executeTool(toolOrName, params = {}, options = {}) {
      const name = typeof toolOrName === 'string' ? toolOrName : toolOrName?.name;
      const tool = this.tools.get(name);
      if (!tool) {
        throw new Error(`[WebMCP Polyfill] Tool '${name}' is not registered`);
      }

      this.validateParams(tool.inputSchema, params);
      return await tool.execute(params, { signal: options.signal });
    }

    /**
     * Backward-compatible alias for executeTool.
     */
    async invokeTool(name, params = {}, options = {}) {
      return this.executeTool(name, params, options);
    }
  }

  const instance = new ModelContextRegistry();

  try {
    targetScope.document.modelContext = instance;
  } catch {
    Object.defineProperty(targetScope.document, 'modelContext', {
      value: instance,
      writable: true,
      configurable: true,
    });
  }

  if (targetScope.navigator) {
    try {
      targetScope.navigator.modelContext = instance;
    } catch {
      Object.defineProperty(targetScope.navigator, 'modelContext', {
        value: instance,
        writable: true,
        configurable: true,
      });
    }
  }

  targetScope.__modelContext = instance;
  console.info('[WebMCP Polyfill] Initialized document.modelContext');
})();
