import { defineTool, withValidation } from '@peebles-group/agentlib-js';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_IGNORE_LIST = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.DS_Store',
  'coverage',
  'test-results',
  'package-lock.json',
]);

const DEFAULT_ROOT_DIR = path.resolve(process.cwd(), '../pulse/frontend');

/**
 * Resolves targetPath relative to rootDir and throws if the result escapes rootDir.
 */
export function resolveSafePath(rootDir = DEFAULT_ROOT_DIR, targetPath = '.') {
  const resolvedRoot = path.resolve(rootDir);
  const cleanTarget = targetPath.startsWith('/') ? targetPath.slice(1) : targetPath;
  const resolvedTarget = path.resolve(resolvedRoot, cleanTarget);

  const isInsideRoot =
    resolvedTarget === resolvedRoot ||
    resolvedTarget.startsWith(resolvedRoot + path.sep);

  if (!isInsideRoot) {
    throw new Error(`Access denied: path '${targetPath}' escapes the repository root.`);
  }

  return resolvedTarget;
}

/**
 * Formats an absolute path back into a path relative to rootDir.
 */
export function toRelativePath(rootDir = DEFAULT_ROOT_DIR, fullPath) {
  const rel = path.relative(path.resolve(rootDir), fullPath);
  return rel === '' ? '.' : rel;
}

const listFilesDeclaration = {
  type: 'function',
  name: 'list_files',
  description:
    'List files and directories inside a directory path (resolved relative to the frontend root directory). Directories end with "/".',
  parameters: {
    type: 'object',
    properties: {
      dirPath: {
        type: 'string',
        description: 'Relative path from the frontend root directory (defaults to ".").',
        default: '.',
      },
    },
    required: [],
  },
};

export function createListFilesTool(rootDir = DEFAULT_ROOT_DIR) {
  const resolvedRoot = path.resolve(rootDir);

  function validateArgs(args = {}) {
    const rawPath = args.dirPath ?? args.path ?? '.';
    const dirPath = typeof rawPath === 'string' && rawPath.trim() ? rawPath.trim() : '.';
    const fullPath = resolveSafePath(resolvedRoot, dirPath);
    return { dirPath, fullPath };
  }

  async function listFiles({ fullPath }, context) {
    context?.signal?.throwIfAborted?.();

    const relativeDir = toRelativePath(resolvedRoot, fullPath);
    try {
      const dirents = await readdir(fullPath, { withFileTypes: true });
      const entries = dirents
        .filter((entry) => !DEFAULT_IGNORE_LIST.has(entry.name))
        .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
        .sort();

      return {
        dirPath: relativeDir,
        entries,
      };
    } catch (err) {
      return {
        dirPath: relativeDir,
        error: err.message,
      };
    }
  }

  return defineTool(listFilesDeclaration, withValidation(validateArgs, listFiles));
}
