import path from 'node:path';
import { chromium } from 'playwright';
import { defineTool } from '@peebles-group/agentlib-js';

/**
 * Converts a WebMCP tool descriptor (from document.modelContext.getTools())
 * into an agentlib-compatible tool backed by Playwright page.evaluate().
 * Reference: https://developer.chrome.com/docs/ai/webmcp/imperative-api
 *
 * @param {object} webMcpTool - Tool descriptor { name, description, inputSchema, annotations }.
 * @param {import('playwright').Page} page - Connected Playwright page.
 * @returns {object} Fused agentlib tool record.
 */
export function toAgentLibTool(webMcpTool, page) {
  const declaration = {
    type: 'function',
    name: webMcpTool.name,
    description: webMcpTool.description || `Execute WebMCP tool ${webMcpTool.name}`,
    parameters: webMcpTool.inputSchema || { type: 'object', properties: {} },
    annotations: webMcpTool.annotations || {},
  };

  async function executeInBrowser(args = {}, context = {}) {
    context?.signal?.throwIfAborted?.();

    return await page.evaluate(
      async ({ toolName, toolArgs }) => {
        const ctx = document.modelContext || navigator.modelContext;
        if (!ctx || typeof ctx.executeTool !== 'function') {
          throw new Error('document.modelContext.executeTool is not available on this page.');
        }
        return await ctx.executeTool(toolName, toolArgs);
      },
      { toolName: webMcpTool.name, toolArgs: args }
    );
  }

  return defineTool(declaration, executeInBrowser);
}

/**
 * Launches Playwright, navigates to the target website, optionally injects a
 * generated .webmcp.js bundle, waits for document.modelContext tools, and bridges
 * them into agentlib tools.
 *
 * @param {object} [options]
 * @param {string} [options.url='http://localhost:3000'] - Target website URL.
 * @param {string} [options.bundlePath] - Optional path to a generated .webmcp.js file to inject.
 * @param {boolean} [options.headless=true] - Whether to run Chromium headlessly.
 * @param {number} [options.timeoutMs=15000] - Navigation & registration timeout in ms.
 * @returns {Promise<{ browser: any, page: any, webMcpTools: Array<object>, tools: Array<object>, close: Function }>}
 */
export async function connectWebMcpBridge(options = {}) {
  const url = options.url || 'http://localhost:3000';
  const bundlePath = options.bundlePath ? path.resolve(process.cwd(), options.bundlePath) : null;
  const headless = options.headless ?? true;
  const timeoutMs = options.timeoutMs || 15000;

  const browser = await chromium.launch({ headless });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });

    if (bundlePath) {
      await page.addScriptTag({ path: bundlePath, type: 'module' });
    }

    const deadline = Date.now() + timeoutMs;
    let webMcpTools = [];
    while (Date.now() < deadline) {
      webMcpTools = await page.evaluate(async () => {
        const mc = document.modelContext || navigator.modelContext;
        if (!mc || typeof mc.getTools !== 'function') return [];
        const tools = await mc.getTools();
        return Array.isArray(tools) ? tools : [];
      });
      if (webMcpTools.length > 0) break;
      await page.waitForTimeout(50);
    }

    if (webMcpTools.length === 0) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for WebMCP tools on ${url}.`);
    }

    const tools = webMcpTools.map((t) => toAgentLibTool(t, page));

    return {
      browser,
      page,
      webMcpTools,
      tools,
      close: async () => {
        await browser.close();
      },
    };
  } catch (err) {
    await browser.close();
    throw err;
  }
}
