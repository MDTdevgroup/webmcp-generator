# WebMCP Playground

A proof-of-concept **Codebase-to-WebMCP compiler and test harness** built with [`@peebles-group/agentlib-js`](../agentlib). It explores a frontend repository to discover client-side capabilities, compiles them into a browser-executable adapter conforming to the [Chrome/W3C WebMCP Imperative API](https://developer.chrome.com/docs/ai/webmcp/imperative-api) (`document.modelContext.registerTool`), and verifies them end-to-end with a Playwright-bridged consumer agent.

---

## How It Works

```text
Target Frontend Repo
   │
   ▼  (1. AI Explorer: src/cli-explore.js + src/agent.js)
      Sandboxed list_files & read_file tools + strict Zod schema
   │
   ▼  generated/<app>-iter<N>/discovered-capabilities.json
   │
   ▼  (2. Deterministic Generator: src/generator/buildBundle.js)
      Zero-LLM compiler emitting a standalone ES module + auto-polyfill
   │
   ▼  generated/<app>-iter<N>/<app>.webmcp.js
   │
   ▼  (3. Browser Consumer Agent: examples/scraper-agent.js + Playwright)
      Injects bundle, discovers document.modelContext.getTools(),
      executes tools with consequentialHint policy enforcement & OTel traces
```

### 1. Explorer (`src/cli-explore.js`, `src/agent.js`, `prompts/explorer.md`)
- Runs an `agentlib` `Agent` constrained to two stateless, read-only tools (`list_files`, `read_file`) sandboxed strictly inside the target repo directory (`src/tools/`).
- Uses a discovery-first prompt to inspect `package.json`, routes, API/fetch layers, and store/Redux slices.
- Enforces OpenAI Strict Structured Outputs via Zod (`CapabilitiesOutputSchema`) and normalizes parameters into standard WebMCP `inputSchema` + safety `annotations` (`readOnlyHint`, `consequentialHint`, `untrustedContentHint`, `debugging`).
- Saves each run into an auto-incrementing folder under `generated/<app>-iter<N>/`.

### 2. Generator (`src/generator/buildBundle.js`)
- Deterministically compiles `discovered-capabilities.json` into `<app>.webmcp.js` (no LLM calls).
- Auto-installs a lightweight `document.modelContext` polyfill if Chrome's native WebMCP API is not enabled (a standalone polyfill is also available in `src/generator/polyfill.js`).
- Registers each tool with an `execute(params, { signal })` handler supporting four runtime binding types:
  - `service_call` — invokes exported API service singleton methods (`window.__WEBMCP_API__` or dynamic import).
  - `http_fetch` — executes direct `fetch()` calls with `{param}` path substitution, query merging, JSON bodies, and `AbortSignal`.
  - `redux_action` — calls exported store actions (TanStack Store / Zustand) or `store.dispatch({ type, payload })` (Redux).
  - `router_navigate` — navigates SPA routes via `window.history.pushState` + `popstate`.

### 3. Playwright Consumer Agent & Observability (`examples/scraper-agent.js`, `examples/webmcpBridge.js`)
- Opens any running website in Chromium, optionally injects a generated `.webmcp.js` bundle via `--bundle=...`, discovers live tools from `document.modelContext.getTools()`, and bridges them to an `agentlib` `Agent`.
- Enforces `consequentialHint` safety gates via `approveToolCall` (blocking mutating tools unless `ALLOW_CONSEQUENTIAL=true`).
- Initializes OpenTelemetry (`@peebles-group/agentlib-js/telemetry`) at startup and writes local span traces to `traces/`.

---

## Codebases Tested

1. **TanStack Full Demo (`sample_code/example-react`)**
   - Source: [`truongnat/example-react`](https://github.com/truongnat/example-react)
   - Stack: React 19, Vite, TanStack Start, TanStack Router (`/`, `/todos`, `/posts`, `/users`), TanStack Query (inline `fetch` against JSONPlaceholder), and TanStack Store (`setTab`, `setViewMode`, `setSearchQuery`).
   - Exercises `http_fetch`, `router_navigate`, callable store actions, and `consequentialHint` safety blocking without modifying the app's source code.
2. **Peebles Pulse Frontend (`../pulse/frontend`)**
   - Stack: React, Vite, React Router, Redux slices (`src/store/slices/`), and centralized `ApiService` (`src/services/api.js`).
   - Exercises `service_call`, `redux_action` (`store.dispatch`), and `router_navigate`.

---

## Usage

### Prerequisites
- Node.js 22+
- A `.env` file in `webmcp-playground/` with `OPENAI_API_KEY=...` (and optionally `LLM_MODEL=...`).

### 1. Explore a Repo & Compile its WebMCP Adapter
Pass the path to any frontend repository root:
```bash
npm run explore -- sample_code/example-react
```
Outputs to `generated/example-react-iter1/discovered-capabilities.json` and `generated/example-react-iter1/example-react.webmcp.js`.

### 2. Run the Playwright Consumer Agent Against a Live Website
Start the target website (e.g. `cd sample_code/example-react && npm run dev` on `http://localhost:3000`), then run:
```bash
# Run all 3 use cases in headed Chromium (consequential mutations blocked by default)
HEADLESS=false npm run example:agent -- --url=http://localhost:3000 --bundle=generated/example-react-iter1/example-react.webmcp.js

# Run a single use case (--case=1|2|3) or custom prompt
HEADLESS=false npm run example:agent -- --url=http://localhost:3000 --bundle=generated/example-react-iter1/example-react.webmcp.js --case=2
HEADLESS=false npm run example:agent -- --url=http://localhost:3000 --bundle=generated/example-react-iter1/example-react.webmcp.js --prompt="Open the todos page"

# Permit consequential tools
ALLOW_CONSEQUENTIAL=true HEADLESS=false npm run example:agent -- --url=http://localhost:3000 --bundle=generated/example-react-iter1/example-react.webmcp.js --case=3
```

### 3. Run Unit Tests
```bash
npm test
```

---

## Project Structure

```text
├── prompts/explorer.md           # Discovery-first system & user prompt templates
├── src/
│   ├── cli-explore.js            # CLI entrypoint (explores repo -> generated/<app>-iter<N>/)
│   ├── agent.js                  # Explorer agent, strict Zod schemas, WebMCP normalizer
│   ├── tools/                    # Sandboxed list_files & read_file tools
│   └── generator/                # Deterministic bundle compiler, adapter blueprint, polyfill
├── examples/
│   ├── webmcpBridge.js           # Playwright <-> document.modelContext bridge
│   └── scraper-agent.js          # Multi-use-case consumer agent with OTel telemetry
├── test/webmcp.test.js           # Unit tests (node:test)
├── sample_code/                  # Example codebases go here
└── generated/                    # Versioned explorer & compiled bundle outputs
```
