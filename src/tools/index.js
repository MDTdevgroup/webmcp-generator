import {
  DEFAULT_IGNORE_LIST,
  resolveSafePath,
  toRelativePath,
  createListFilesTool,
} from './listFiles.js';
import { createReadFileTool } from './readFile.js';

export {
  DEFAULT_IGNORE_LIST,
  resolveSafePath,
  toRelativePath,
  createListFilesTool,
  createReadFileTool,
};

/**
 * Creates the stateless codebase exploration tools bound to rootDir.
 *
 * @param {string} [rootDir] - Path to the target frontend directory (defaults to ../pulse/frontend).
 * @returns {Array<object>} Array of agentlib tool definitions.
 */
export function createCodebaseTools(rootDir) {
  return [
    createListFilesTool(rootDir),
    createReadFileTool(rootDir),
  ];
}
