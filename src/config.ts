import type { ToolOptions } from './tools/index.js';
import { TrelloClient } from './trello/client.js';

export type Env = Record<string, string | undefined>;

/** @throws {TrelloError} When a Trello credential is missing or malformed. */
export function loadOptions(env: Env, limits: { maxRequests?: number } = {}): ToolOptions {
  const allowDeletes = env.ALLOW_DELETES === 'true';
  return {
    trello: new TrelloClient({
      apiKey: env.TRELLO_API_KEY,
      token: env.TRELLO_TOKEN,
      allowDeletes,
      ...limits,
    }),
    allowDeletes,
  };
}
