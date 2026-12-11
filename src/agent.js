import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { Agent, LLMService, PromptLoader } from '@peebles-group/agentlib-js';
import { createCodebaseTools } from './tools/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_PROMPT_PATH = path.resolve(__dirname, '../prompts/explorer.md');
const DEFAULT_PULSE_ROOT = path.resolve(__dirname, '../../pulse/frontend');

/**
 * Schema for a single tool parameter.
 * Uses fixed keys so OpenAI Strict Structured Outputs (additionalProperties: false) accepts it.
 */
export const ParameterPropertySchema = z.object({
  name: z.string().describe('Flattened parameter name (e.g. city, impactLevel, keyId; never a generic wrapper like filters or payload)'),
  type: z.enum(['string', 'number', 'integer', 'boolean', 'array']).describe('JSON Schema primitive or array type (flatten object parameters into individual properties)'),
  description: z.string().describe('Description of the parameter'),
  required: z.boolean().describe('Whether this parameter is required'),
  enumValues: z.array(z.string()).nullable().describe('Optional list of allowed enum values, or null if not an enum'),
});

/**
 * WebMCP Tool Annotations schema:
 * https://developer.chrome.com/docs/ai/webmcp/imperative-api#tool-annotations-optional
 */
export const ToolAnnotationsSchema = z.object({
  readOnlyHint: z.boolean().describe('true when the tool only reads information and does not modify state'),
  consequentialHint: z.boolean().describe('true when executing the tool results in significant or non-reversible state changes'),
  untrustedContentHint: z.boolean().describe('true when the tool output contains untrusted external or user-generated content'),
  debugging: z.boolean().describe('true when the tool is designed specifically for developer debugging rather than end-user interactions'),
});

/**
 * Strict Zod schema for a single discovered WebMCP capability.
 * Mirrors the tool registration contract and safety annotations defined in the
 * WebMCP Imperative API: https://developer.chrome.com/docs/ai/webmcp/imperative-api
 */
export const DiscoveredCapabilitySchema = z.object({
  name: z.string().describe('snake_case WebMCP tool name (e.g. pulse_fetch_events)'),
  description: z.string().describe('Clear summary of what the tool does'),
  parameters: z.array(ParameterPropertySchema).describe('List of input parameters for this tool'),
  annotations: ToolAnnotationsSchema.describe('WebMCP safety and audience annotations'),
  implementation: z.object({
    type: z.enum(['service_call', 'http_fetch', 'redux_action', 'router_navigate']).describe('Runtime execution type'),
    method: z.string().nullable().describe('Exported method name on an API service singleton (for service_call), or null'),
    httpMethod: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).nullable().describe('HTTP verb (for http_fetch), or null'),
    url: z.string().nullable().describe('Endpoint URL or path template with {param} placeholders (for http_fetch), or null'),
    action: z.string().nullable().describe('Exact Redux action.type string or exported store function name (for redux_action), or null'),
    route: z.string().nullable().describe('Destination route string (for router_navigate), or null'),
    module: z.string().nullable().describe('Relative source file where capability is implemented, or null'),
  }),
});

/**
 * Root Zod schema passed to the agent for structured output generation.
 * Reference: https://developer.chrome.com/docs/ai/webmcp/imperative-api
 */
export const CapabilitiesOutputSchema = z.object({
  capabilities: z.array(DiscoveredCapabilitySchema).describe('List of discovered WebMCP capabilities'),
});

/**
 * Converts a validated capability (with a parameters array) into the standard WebMCP
 * tool structure ({ name, description, inputSchema, annotations, implementation }).
 * Reference: https://developer.chrome.com/docs/ai/webmcp/imperative-api#provide-model-context
 *
 * @param {object} capability - Capability record from DiscoveredCapabilitySchema.
 * @returns {object} Normalized capability with WebMCP inputSchema and annotations.
 */
export function toWebMcpCapability(capability) {
  const properties = {};
  const required = [];

  for (const param of capability.parameters || []) {
    const propSchema = {
      type: param.type,
      description: param.description,
    };
    if (Array.isArray(param.enumValues) && param.enumValues.length > 0) {
      propSchema.enum = param.enumValues;
    }
    properties[param.name] = propSchema;
    if (param.required) {
      required.push(param.name);
    }
  }

  return {
    name: capability.name,
    description: capability.description,
    inputSchema: {
      type: 'object',
      properties,
      required,
    },
    annotations: {
      readOnlyHint: Boolean(capability.annotations?.readOnlyHint),
      consequentialHint: Boolean(capability.annotations?.consequentialHint),
      untrustedContentHint: Boolean(capability.annotations?.untrustedContentHint),
      debugging: Boolean(capability.annotations?.debugging),
    },
    implementation: capability.implementation,
  };
}

/**
 * Creates a configured Explorer Agent with codebase exploration tools
 * and strict structured output validation via Zod.
 *
 * @param {object} [options]
 * @param {string} [options.rootDir] - Path to the target repository (defaults to ../pulse).
 * @param {string} [options.promptPath] - Path to markdown prompts file.
 * @param {string} [options.model] - Model name.
 * @param {string} [options.apiKey] - OpenAI API key (defaults to env OPENAI_API_KEY).
 * @param {string} [options.appName] - Application name for template formatting.
 * @param {number} [options.maxToolCalls] - Maximum turns allowed for exploration.
 * @param {z.ZodType} [options.outputSchema] - Custom Zod schema (defaults to CapabilitiesOutputSchema).
 * @returns {Promise<{ agent: Agent, workspace: object, promptLoader: PromptLoader, tools: Array<object> }>}
 */
export async function createExplorerAgent(options = {}) {
  const rootDir = path.resolve(options.rootDir || DEFAULT_PULSE_ROOT);
  const promptPath = options.promptPath || DEFAULT_PROMPT_PATH;
  const model = options.model || process.env.LLM_MODEL || 'gpt-6.2-sol';
  const apiKey = options.apiKey || process.env.OPENAI_API_KEY;
  const appName = options.appName || path.basename(rootDir);
  const maxToolCalls = options.maxToolCalls || 50;
  const outputSchema = options.outputSchema || CapabilitiesOutputSchema;

  // 1. Load prompt template using agentlib's PromptLoader
  const promptLoader = await PromptLoader.create(promptPath);
  const systemPromptTemplate = promptLoader.getPrompt('explorer_system');
  const userPromptTemplate = promptLoader.getPrompt('explorer_user');

  if (!systemPromptTemplate) {
    throw new Error(`Section '# explorer_system' not found in prompt file: ${promptPath}`);
  }

  const systemContent = systemPromptTemplate.format({ appName });
  const userContent = userPromptTemplate
    ? userPromptTemplate.format({ appName })
    : 'Explore the codebase and output the WebMCP tools catalog.';

  // 2. Initialize LLM Service
  const llm = new LLMService({
    provider: 'openai',
    apiKey,
  });

  // 3. Initialize sandboxed codebase tools
  const tools = createCodebaseTools(rootDir);

  // 4. Initialize Agent with Zod structured output schema
  const agent = new Agent(llm, {
    name: 'codebase-explorer',
    model,
    tools,
    outputSchema,
    maxToolCalls,
    logmode: 'file'
  });

  // 5. Seed conversation context
  agent.addInput({ role: 'system', content: systemContent });
  agent.addInput({ role: 'user', content: userContent });

  return {
    agent,
    rootDir,
    promptLoader,
    tools,
    outputSchema,
  };
}

/**
 * Validates and normalizes raw model output into a verified capabilities array using Zod.
 * Handles parsed objects, JSON strings, and wrapper objects automatically.
 *
 * @param {any} raw - Output from the agent's final turn.
 * @returns {Array<object>} Validated array of WebMCP capabilities (with inputSchema and annotations).
 */
export function parseCapabilitiesOutput(raw) {
  if (raw === undefined || raw === null || raw === '') {
    throw new Error('Agent returned empty output (check if maxToolCalls limit was reached before completion).');
  }

  let parsed = raw;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      parsed = JSON.parse(match ? match[1].trim() : trimmed);
    }
  }

  const items =
    parsed && typeof parsed === 'object' && Array.isArray(parsed.capabilities)
      ? CapabilitiesOutputSchema.parse(parsed).capabilities
      : Array.isArray(parsed)
        ? z.array(DiscoveredCapabilitySchema).parse(parsed)
        : null;

  if (!items) {
    throw new Error(`Expected an array of capabilities or a { capabilities: [...] } object, got ${typeof parsed}`);
  }

  return items.map(toWebMcpCapability);
}

/**
 * Runs the explorer agent to completion and returns validated capabilities.
 *
 * @param {object} [options] - Options passed to createExplorerAgent.
 * @returns {Promise<{ capabilities: Array<object>, rawOutput: any, history: Array<object> }>}
 */
export async function runExplorer(options = {}) {
  const { agent, rootDir } = await createExplorerAgent(options);

  const history = await agent.run();
  const lastTurn = history[history.length - 1];

  const rawOutput = lastTurn?.output ?? lastTurn?.message;
  const capabilities = parseCapabilitiesOutput(rawOutput);

  return {
    capabilities,
    rawOutput,
    history,
    rootDir,
  };
}
