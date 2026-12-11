import { defineTool, withValidation } from '@peebles-group/agentlib-js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveSafePath, toRelativePath } from './listFiles.js';

const MAX_LINES_PER_READ = 300;
const DEFAULT_ROOT_DIR = path.resolve(process.cwd(), '../pulse/frontend');

const readFileDeclaration = {
  type: 'function',
  name: 'read_file',
  description:
    'Read the text contents of a file (up to 300 lines). Each file only needs to be read once.',
  parameters: {
    type: 'object',
    properties: {
      filePath: {
        type: 'string',
        description: 'Relative path to the file from the frontend root directory (e.g. "src/services/api.js").',
      },
    },
    required: ['filePath'],
  },
};

export function createReadFileTool(rootDir = DEFAULT_ROOT_DIR) {
  const resolvedRoot = path.resolve(rootDir);

  function validateArgs(args = {}) {
    const rawPath = args.filePath ?? args.path;
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      throw new Error("Parameter 'filePath' must be a non-empty string.");
    }

    const filePath = rawPath.trim();
    const fullPath = resolveSafePath(resolvedRoot, filePath);

    const startLine = Math.max(1, Number.isInteger(args.startLine) ? args.startLine : 1);
    const requestedEnd = Number.isInteger(args.endLine)
      ? args.endLine
      : startLine + MAX_LINES_PER_READ - 1;

    if (requestedEnd < startLine) {
      throw new Error(`'endLine' (${requestedEnd}) must be >= 'startLine' (${startLine}).`);
    }

    const endLine = Math.min(requestedEnd, startLine + MAX_LINES_PER_READ - 1);

    return { filePath, fullPath, startLine, endLine };
  }

  async function readFileLines({ fullPath, startLine, endLine }, context) {
    context?.signal?.throwIfAborted?.();

    const relativeFile = toRelativePath(resolvedRoot, fullPath);
    try {
      const signal = context?.signal ?? undefined;
      const rawContent = await readFile(fullPath, { encoding: 'utf8', signal });
      const allLines = rawContent.split(/\r?\n/);
      const totalLines = allLines.length;

      const clampedEnd = Math.min(endLine, totalLines);
      const slice = allLines.slice(startLine - 1, clampedEnd);
      const numberedContent = slice
        .map((line, idx) => `${startLine + idx}: ${line}`)
        .join('\n');

      return {
        filePath: relativeFile,
        startLine,
        endLine: clampedEnd,
        totalLines,
        truncated: clampedEnd < totalLines,
        content: numberedContent,
      };
    } catch (err) {
      return {
        filePath: relativeFile,
        error: err.message,
      };
    }
  }

  return defineTool(readFileDeclaration, withValidation(validateArgs, readFileLines));
}
