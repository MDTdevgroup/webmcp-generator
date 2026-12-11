import { initTelemetry } from '@peebles-group/agentlib-js/telemetry';
import { Agent, LLMService } from '@peebles-group/agentlib-js';
import { connectWebMcpBridge } from './webmcpBridge.js';

const USE_CASES = [
  {
    id: 'read-only',
    title: 'Use Case 1: Read-Only Discovery & Data Fetch',
    prompt:
      'Use the available read-only tools to inspect or fetch application data (such as lists, items, users, locations, or status). Summarize what you found.',
  },
  {
    id: 'ui-state-navigate',
    title: 'Use Case 2: Client State Update & SPA Navigation',
    prompt:
      'Use the available client-state and navigation tools to update a filter, search query, or tab if supported, and navigate to one of the secondary pages in the application.',
  },
  {
    id: 'consequential-guard',
    title: 'Use Case 3: Consequential Action Safety Gate (consequentialHint)',
    prompt:
      'Attempt one state-mutating or consequential action supported by the available tools (for example creating, adding, deleting, or triggering an operation). If the action is blocked by policy, explain why without retrying.',
  },
];

function getArgValue(argv, prefix) {
  const match = argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : null;
}

function parseSelectedCases(argv) {
  const customPrompt = getArgValue(argv, '--prompt=');
  if (customPrompt) {
    return [
      {
        id: 'custom',
        title: 'Custom Use Case',
        prompt: customPrompt,
      },
    ];
  }

  const value = getArgValue(argv, '--case=');
  if (!value || value === 'all') return USE_CASES;

  const index = Number(value);
  if (Number.isInteger(index) && index >= 1 && index <= USE_CASES.length) {
    return [USE_CASES[index - 1]];
  }

  const matched = USE_CASES.filter((c) => c.id === value);
  return matched.length > 0 ? matched : USE_CASES;
}

async function runUseCase({ useCase, llm, model, tools, allowConsequential, page }) {
  console.log(`\n----------------------------------------------------------------`);
  console.log(useCase.title);
  console.log(`Prompt: ${useCase.prompt}`);
  console.log(`----------------------------------------------------------------\n`);

  const agent = new Agent(llm, {
    name: `webmcp-consumer-${useCase.id}`,
    model,
    tools,
    maxToolCalls: 15,
    logmode: ['otel', 'file'],
    // Enforce WebMCP consequentialHint safety annotation before executing browser tools:
    // https://developer.chrome.com/docs/ai/webmcp/imperative-api#tool-annotations-optional
    approveToolCall: async ({ name, annotations }) => {
      if (annotations?.consequentialHint && !allowConsequential) {
        return {
          allow: false,
          reason: `Blocked consequential WebMCP tool '${name}' (set ALLOW_CONSEQUENTIAL=true to permit).`,
        };
      }
      return { allow: true };
    },
  });

  agent.events.on('tool:start', (data) => {
    const name = data.attributes?.tool_name || 'tool';
    const args = data.attributes?.arguments ? JSON.stringify(data.attributes.arguments) : '';
    console.log(`  🔧 [WebMCP Call]  ${name} ${args}`);
  });

  agent.events.on('tool:complete', (data) => {
    const name = data.attributes?.tool_name || 'tool';
    const preview = data.attributes?.result_preview || '';
    console.log(`  ✓  [WebMCP Done]  ${name.padEnd(28)} → ${preview}`);
  });

  agent.events.on('tool:error', (data) => {
    const name = data.attributes?.tool_name || 'tool';
    console.log(`  ⛔ [WebMCP Guard] ${name}: ${data.attributes?.error}`);
  });

  agent.addInput({
    role: 'system',
    content:
      'You are a browser assistant interacting with a web application via its registered WebMCP tools. Use the provided tools to fulfill the user request accurately and concisely.',
  });
  agent.addInput({ role: 'user', content: useCase.prompt });

  const history = await agent.run();
  const lastTurn = history[history.length - 1];
  const currentUrl = page.url();

  console.log(`\n[Result | Browser URL: ${currentUrl}]`);
  console.log(lastTurn?.output ?? lastTurn?.message ?? '(no output)');
}

async function main() {
  const argv = process.argv.slice(2);

  // Initialize OpenTelemetry at application entrypoint
  const sdk = await initTelemetry({
    serviceName: process.env.OTEL_SERVICE_NAME || 'webmcp-consumer-agent',
    exporterUrl: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318/v1/traces',
  });

  const websiteUrl = getArgValue(argv, '--url=') || process.env.WEBSITE_URL || 'http://localhost:3000';
  const bundlePath = getArgValue(argv, '--bundle=') || process.env.WEBMCP_BUNDLE || null;
  const model = process.env.LLM_MODEL || 'gpt-6.2-sol';
  const headless = process.env.HEADLESS !== 'false';
  const allowConsequential = process.env.ALLOW_CONSEQUENTIAL === 'true';
  const selectedCases = parseSelectedCases(argv);

  console.log('================================================================');
  console.log('WebMCP Playwright Consumer Agent (with AgentLib Telemetry)');
  console.log('================================================================');
  console.log(`Website URL:         ${websiteUrl}`);
  if (bundlePath) {
    console.log(`Injected Bundle:     ${bundlePath}`);
  }
  console.log(`Model:               ${model}`);
  console.log(`Headless:            ${headless}`);
  console.log(`Allow Consequential: ${allowConsequential}`);
  console.log(`Use Cases:           ${selectedCases.map((c) => c.id).join(', ')}\n`);

  let bridge;
  try {
    console.log('Connecting Playwright to target website...');
    bridge = await connectWebMcpBridge({ url: websiteUrl, bundlePath, headless });
    console.log(`Discovered ${bridge.tools.length} live WebMCP tools from document.modelContext.\n`);

    const llm = new LLMService({
      provider: 'openai',
      apiKey: process.env.OPENAI_API_KEY,
    });

    for (const useCase of selectedCases) {
      await runUseCase({
        useCase,
        llm,
        model,
        tools: bridge.tools,
        allowConsequential,
        page: bridge.page,
      });
    }
  } finally {
    if (bridge) {
      await bridge.close();
    }
    try {
      await sdk.shutdown();
    } catch {
      console.warn('[Telemetry] OTLP flush skipped (no collector reachable at exporterUrl).');
    }
  }
}

main().catch((err) => {
  console.error('\nConsumer agent run failed:', err?.message || err);
  process.exit(1);
});
