import type { ToolOptions } from './tools/index.js';

export type Env = Record<string, string | undefined>;

export function loadOptions(env: Env): ToolOptions {
  return {
    trello: {
      request: () => Promise.reject(new Error('The Trello client is not available yet')),
    },
    allowDeletes: env.ALLOW_DELETES === 'true',
  };
}
