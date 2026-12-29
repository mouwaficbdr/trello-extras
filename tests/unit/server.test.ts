import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { expect, test } from 'vitest';
import packageJson from '../../package.json' with { type: 'json' };
import { loadOptions } from '../../src/config.js';
import { createServer } from '../../src/server.js';

async function connect(): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await createServer(loadOptions({ TRELLO_API_KEY: 'key', TRELLO_TOKEN: 'token' })).connect(
    serverSide,
  );
  await client.connect(clientSide);
  return client;
}

test('introduces itself with the package name and version', async () => {
  const client = await connect();

  expect(client.getServerVersion()).toMatchObject({
    name: packageJson.name,
    version: packageJson.version,
  });
});

test('answers a ping tool call', async () => {
  const client = await connect();

  const result = await client.callTool({ name: 'ping', arguments: {} });

  expect(result.content).toEqual([{ type: 'text', text: 'pong' }]);
});
