import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createServer } from '../../../src/server.js';
import type { TrelloClient } from '../../../src/trello/client.js';

async function connect(trello: TrelloClient): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: 'test', version: '0.0.0' });
  await createServer({ trello, allowDeletes: false }).connect(serverSide);
  await mcp.connect(clientSide);
  return mcp;
}

/** Calls a tool the way a client does, and returns the text it answers. */
export async function callTool(trello: TrelloClient, name: string, args: Record<string, unknown>) {
  const { content, isError } = await (await connect(trello)).callTool({ name, arguments: args });
  const [first] = content;
  if (first?.type !== 'text') throw new Error('Expected a text result');
  return { text: first.text, content, isError: isError === true };
}

/** What a client reads before it decides to use a tool. */
export async function describeTool(trello: TrelloClient, name: string): Promise<string> {
  const { tools } = await (await connect(trello)).listTools();
  return tools.find((tool) => tool.name === name)?.description ?? '';
}
