import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createServer } from '../../../src/server.js';
import type { TrelloClient } from '../../../src/trello/client.js';

async function connect(trello: TrelloClient, allowDeletes = false): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: 'test', version: '0.0.0' });
  await createServer({ trello, allowDeletes }).connect(serverSide);
  await mcp.connect(clientSide);
  return mcp;
}

/** Calls a tool the way a client does, and returns the text it answers. */
export async function callTool(
  trello: TrelloClient,
  name: string,
  args: Record<string, unknown>,
  options: { allowDeletes?: boolean } = {},
) {
  const mcp = await connect(trello, options.allowDeletes);
  const { content, isError } = await mcp.callTool({ name, arguments: args });
  const [first] = content;
  if (first?.type !== 'text') throw new Error('Expected a text result');
  return { text: first.text, content, isError: isError === true };
}

/** What a client reads before it decides to use a tool. */
export async function describeTool(
  trello: TrelloClient,
  name: string,
  options: { allowDeletes?: boolean } = {},
): Promise<string> {
  const { tools } = await (await connect(trello, options.allowDeletes)).listTools();
  return tools.find((tool) => tool.name === name)?.description ?? '';
}
