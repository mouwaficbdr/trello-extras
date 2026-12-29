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

test('describes every tool to the client', async () => {
  const client = await connect();

  const { tools } = await client.listTools();

  expect(tools.map(({ name }) => name)).toEqual([
    'assign_members',
    'unassign_members',
    'list_archived_lists',
    'move_all_cards',
    'archive_all_cards',
    'copy_list',
    'copy_board',
    'add_board_member',
    'restore',
    'list_notifications',
    'mark_notifications_read',
    'set_custom_field',
    'set_card_dates',
    'set_card_cover',
    'copy_card',
    'copy_checklist',
    'add_attachment',
    'read_attachment',
  ]);
  for (const { title, description, annotations } of tools) {
    expect(title).toBeTruthy();
    expect(description).toBeTruthy();
    expect(annotations).toEqual({
      readOnlyHint: expect.any(Boolean),
      destructiveHint: expect.any(Boolean),
      idempotentHint: expect.any(Boolean),
      openWorldHint: expect.any(Boolean),
    });
  }
});
