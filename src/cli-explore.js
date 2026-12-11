import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createExplorerAgent, parseCapabilitiesOutput } from './agent.js';
import { buildBundleFile } from './generator/buildBundle.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveNextRunDir(baseOutDir, slug) {
  fs.mkdirSync(baseOutDir, { recursive: true });
  const prefix = `${slug}-iter`;
  let maxIter = 0;

  for (const entry of fs.readdirSync(baseOutDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue;
    const num = Number.parseInt(entry.name.slice(prefix.length), 10);
    if (Number.isInteger(num) && num > maxIter) {
      maxIter = num;
    }
  }

  const runDir = path.join(baseOutDir, `${prefix}${maxIter + 1}`);
  fs.mkdirSync(runDir, { recursive: true });
  return runDir;
}

function resolveTargetDir(argv) {
  const flagArg = argv.find((arg) => arg.startsWith('--target='));
  const positionalArg = argv.find((arg) => !arg.startsWith('-'));
  const rawTarget = flagArg ? flagArg.slice('--target='.length) : positionalArg;

  return rawTarget
    ? path.resolve(process.cwd(), rawTarget)
    : path.resolve(__dirname, '../../pulse/frontend');
}

async function main() {
  console.log('================================================================');
  console.log('WebMCP Codebase Explorer Agent');
  console.log('================================================================\n');

  const rootDir = resolveTargetDir(process.argv.slice(2));
  const appName = path.basename(rootDir);
  const model = process.env.LLM_MODEL || 'gpt-6.2-sol';
  console.log(`Target Directory:  ${rootDir}`);
  console.log(`App Name:          ${appName}`);
  console.log(`Model:             ${model}\n`);

  console.log('Initializing agent & tools...');
  const { agent } = await createExplorerAgent({
    rootDir,
    appName,
    model,
  });

  // Attach live event listeners to watch the agent explore
  agent.events.on('tool:start', (data) => {
    const name = data.attributes?.tool_name || 'tool';
    const args = data.attributes?.arguments ? JSON.stringify(data.attributes.arguments) : '';
    console.log(`  🔧 [Calling Tool] ${name} ${args}`);
  });

  agent.events.on('tool:complete', (data) => {
    const name = data.attributes?.tool_name || 'tool';
    const preview = data.attributes?.result_preview || '';
    const isErrorResult = preview.includes('"error":');
    const icon = isErrorResult ? '⚠' : '✓';
    console.log(`  ${icon}  [Tool Done]    ${name.padEnd(12)} → ${preview}`);
  });

  agent.events.on('tool:error', (data) => {
    const name = data.attributes?.tool_name || 'tool';
    console.log(`  ⚠  [Tool Error]   ${name}: ${data.attributes?.error}`);
  });

  console.log('\nRunning explorer loop (this may take 1-2 minutes)...\n');
  const startTime = Date.now();
  const history = await agent.run();
  const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);

  console.log(`\nAgent exploration finished in ${durationSec}s across ${history.length} turns.`);

  const lastTurn = history[history.length - 1];
  const rawOutput = lastTurn?.output ?? lastTurn?.message;

  let capabilities = [];
  try {
    capabilities = parseCapabilitiesOutput(rawOutput);
  } catch (err) {
    console.error('\nFailed to validate capabilities using Zod schema:');
    console.error(err.message);
    console.log(rawOutput);
    process.exit(1);
  }

  console.log(`\n================================================================`);
  console.log(`Discovered ${capabilities.length} WebMCP Capabilities!`);
  console.log(`================================================================\n`);

  capabilities.forEach((c, idx) => {
    const isConsequential = c.annotations?.consequentialHint ?? c.consequentialHint;
    const isReadOnly = c.annotations?.readOnlyHint ?? c.readOnlyHint;
    const badge = isConsequential ? '⚠ CONSEQUENTIAL' : (isReadOnly ? '✓ READ-ONLY' : 'ℹ MUTATION');
    console.log(`[${idx + 1}] ${c.name.padEnd(32)} [${badge}]`);
    console.log(`    Summary:        ${c.description}`);
    console.log(`    Params:         ${Object.keys(c.inputSchema?.properties || {}).join(', ') || 'none'}`);
    console.log(`    Implementation: ${JSON.stringify(c.implementation || {})}`);
    console.log('');
  });

  // Save to versioned iteration folder under generated/ (e.g. generated/example-react-iter1/)
  const baseOutDir = path.resolve(__dirname, '../generated');
  const safeAppSlug = appName.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
  const slug = safeAppSlug === 'frontend' ? 'pulse' : safeAppSlug;
  const runDir = resolveNextRunDir(baseOutDir, slug);

  const outPath = path.join(runDir, 'discovered-capabilities.json');
  fs.writeFileSync(outPath, JSON.stringify(capabilities, null, 2), 'utf8');
  console.log(`Saved output to: ${outPath}`);

  // Build the executable WebMCP browser adapter inside the same run folder
  const bundlePath = path.join(runDir, `${slug}.webmcp.js`);
  const bundle = buildBundleFile(outPath, bundlePath, { appName });
  console.log(`Compiled WebMCP Adapter: ${bundle.outputJsPath} (${bundle.bundleSize} bytes)\n`);
}

main().catch((err) => {
  console.error('\nExploration run failed:', err);
  process.exit(1);
});
