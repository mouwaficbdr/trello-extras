import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import type { TrelloClient } from '../trello/client.js';
import { TrelloError } from '../trello/errors.js';
import { parseId } from '../trello/ids.js';
import { path } from '../trello/path.js';
import { inline } from '../trello/text.js';
import { answer } from './answer.js';
import { toolInput } from './input.js';
import { MAX_RESTORED } from './restore.js';

const MAX_LISTED = 200;

const list = z.string().min(1).max(500);

const archivedInput = toolInput(
  z.object({
    board: z.string().min(1).max(500).describe('The board: ARI, URL, short link or ID.'),
  }),
);

const moveInput = toolInput(
  z.object({
    from: list.describe('The list to empty: ARI or ID.'),
    to: list.describe('The list that receives the cards: ARI or ID. It may be on another board.'),
  }),
);

const archiveInput = toolInput(z.object({ list: list.describe('The list to empty: ARI or ID.') }));

const copyInput = toolInput(
  z.object({
    list: list.describe('The list to copy: ARI or ID.'),
    name: z
      .string()
      .min(1)
      .max(16_384)
      .optional()
      .describe('The name of the copy. By default, the same name.'),
  }),
);

export function registerListTools(server: McpServer, trello: TrelloClient): void {
  server.registerTool(
    'list_archived_lists',
    {
      title: 'Show archived lists',
      description:
        'Show the archived lists of a Trello board. The official Trello connector only shows the open ones. Use restore with the ID given here to bring one back.',
      inputSchema: archivedInput,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) => listArchived(trello, input),
  );

  server.registerTool(
    'move_all_cards',
    {
      title: 'Move all the cards of a list',
      description:
        'Move every card of a Trello list to another list, in one step. Use this instead of moving the cards one by one with the official Trello connector. The cards mix with those already there, so this cannot be undone in one step.',
      inputSchema: moveInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) => moveAll(trello, input),
  );

  server.registerTool(
    'archive_all_cards',
    {
      title: 'Archive all the cards of a list',
      description:
        'Archive every card of a Trello list, in one step, and keep the list. Use this instead of archiving the cards one by one with the official Trello connector. The result gives the cards that restore needs to undo this.',
      inputSchema: archiveInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) => archiveAll(trello, input),
  );

  server.registerTool(
    'copy_list',
    {
      title: 'Copy a list',
      description:
        'Copy a Trello list and its cards to a new list on the same board. The official Trello connector cannot copy a list. Each call makes one more copy.',
      inputSchema: copyInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (input) => copy(trello, input),
  );
}

interface List {
  id: string;
  name: string;
  closed: boolean;
  idBoard: string;
}

async function listArchived(
  trello: TrelloClient,
  input: { board: string },
): Promise<CallToolResult> {
  const lists = await trello.request<List[]>(
    'GET',
    path`/boards/${parseId('board', input.board)}/lists`,
    { query: { filter: 'closed', fields: 'name' } },
  );
  if (lists.length === 0) return answer('This board has no archived lists.');
  const lines = lists.slice(0, MAX_LISTED).map(({ id, name }) => `- ${inline(name)} (${id})`);
  if (lists.length > MAX_LISTED) lines.push(`and ${lists.length - MAX_LISTED} more`);
  return answer(lines.join('\n'));
}

async function moveAll(
  trello: TrelloClient,
  input: { from: string; to: string },
): Promise<CallToolResult> {
  const [fromId, toId] = [parseId('list', input.from), parseId('list', input.to)];
  if (fromId === toId) {
    throw new TrelloError('invalid_input', 'Nothing was moved: these are the same list.');
  }
  const [from, to, moved] = await Promise.all([
    readList(trello, fromId),
    readList(trello, toId),
    readCards(trello, fromId),
  ]);
  if (to.closed) {
    throw new TrelloError(
      'invalid_input',
      `Nothing was moved: the list ${inline(to.name)} is archived, so the cards would no longer show. Restore it first.`,
    );
  }
  if (moved.length === 0) return nothingToDo(from);
  await trello.request('POST', path`/lists/${from.id}/moveAllCards`, {
    query: { idBoard: to.idBoard, idList: to.id },
  });
  const elsewhere = from.idBoard === to.idBoard ? '' : ', on another board';
  return answer(
    `Moved ${count(moved)} from the list ${inline(from.name)} to the list ${inline(to.name)}${elsewhere}.`,
  );
}

async function archiveAll(trello: TrelloClient, input: { list: string }): Promise<CallToolResult> {
  const id = parseId('list', input.list);
  const [source, cards] = await Promise.all([readList(trello, id), readCards(trello, id)]);
  if (cards.length === 0) return nothingToDo(source);
  await trello.request('POST', path`/lists/${id}/archiveAllCards`);
  const links = cards.slice(0, MAX_LISTED).map(({ shortLink }) => shortLink);
  const hidden = cards.length - links.length;
  return answer(
    `Archived ${count(cards)} of the list ${inline(source.name)}. The list itself is still there. To undo this, use restore with these cards, at most ${MAX_RESTORED} per call: ${links.join(', ')}${hidden > 0 ? ` and ${hidden} more, not listed here` : ''}`,
  );
}

async function copy(
  trello: TrelloClient,
  input: { list: string; name?: string | undefined },
): Promise<CallToolResult> {
  const source = await readList(trello, parseId('list', input.list));
  const name = input.name ?? source.name;
  const created = await trello.request<Pick<List, 'id'>>('POST', '/lists', {
    query: { name, idBoard: source.idBoard, idListSource: source.id },
  });
  return answer(
    `Copied ${inline(source.name)}, with its cards, to the new list ${inline(name)} (${created.id}).`,
  );
}

/** Trello does not say which cards it moves or archives, so they are read just before. */
function readCards(trello: TrelloClient, id: string): Promise<{ shortLink: string }[]> {
  return trello.request('GET', path`/lists/${id}/cards`, { query: { fields: 'shortLink' } });
}

function count({ length }: readonly unknown[]): string {
  return `${length} ${length === 1 ? 'card' : 'cards'}`;
}

function nothingToDo({ name }: List): CallToolResult {
  return answer(`Nothing to do: the list ${inline(name)} has no cards.`);
}

function readList(trello: TrelloClient, id: string): Promise<List> {
  return trello.request('GET', path`/lists/${id}`, { query: { fields: 'name,closed,idBoard' } });
}
