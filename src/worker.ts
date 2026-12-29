import { createMcpHandler } from '@modelcontextprotocol/server';
import { isAuthorized, readAccessKey } from './access.js';
import { type Env, loadOptions } from './config.js';
import { createServer } from './server.js';
import { TrelloClient } from './trello/client.js';
import { TrelloError } from './trello/errors.js';
import { warmUp, warmUpHttp } from './warm-up.js';

/** What Workers Free allows one invocation to send. */
const MAX_SUBREQUESTS = 50;

prepare().catch((error) => console.error(`Warm-up failed: ${error}`));

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    switch (new URL(request.url).pathname) {
      case '/health':
        return Response.json({ status: 'ok' });
      case '/mcp':
        return serveMcp(request, env);
      default:
        return refuse(404, 'Not found.');
    }
  },
};

/**
 * Runs the code that a request goes through, without a real request or a secret.
 * It is async so that no failure in here can keep the Worker from starting.
 */
async function prepare(): Promise<void> {
  const trello = new TrelloClient({ apiKey: 'warm-up', token: 'warm-up', maxRequests: 0 });
  const newServer = () => createServer({ trello, allowDeletes: true });
  await warmUp(newServer());
  await warmUpHttp(newServer);
  await isAuthorized(new Headers({ authorization: 'Bearer warm-up' }), 'warm-up');
  try {
    await trello.request('GET', '/members/me', { query: { fields: 'id' } });
  } catch (error) {
    // The expected end, because this client may not send anything.
    if (!(error instanceof TrelloError && error.kind === 'budget_exceeded')) throw error;
  }
}

async function serveMcp(request: Request, env: Env): Promise<Response> {
  let accessKey: string;
  let options: ReturnType<typeof loadOptions>;
  try {
    accessKey = readAccessKey(env.MCP_ACCESS_KEY);
    options = loadOptions(env, { maxRequests: MAX_SUBREQUESTS });
  } catch (error) {
    console.error(`Refusing to serve: ${error instanceof Error ? error.message : 'unknown error'}`);
    return refuse(503, 'This server is not configured. Its logs say what is missing.');
  }

  if (!(await isAuthorized(request.headers, accessKey))) {
    return refuse(
      401,
      'Missing or wrong access key. Send it as "Authorization: Bearer <key>" or "x-api-key: <key>".',
      { 'www-authenticate': 'Bearer' },
    );
  }

  return createMcpHandler(() => createServer(options)).fetch(request);
}

function refuse(status: number, error: string, headers: Record<string, string> = {}): Response {
  return Response.json({ error }, { status, headers });
}
