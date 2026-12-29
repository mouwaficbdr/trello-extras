import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import type { TrelloClient } from '../trello/client.js';
import { parseId } from '../trello/ids.js';
import { path } from '../trello/path.js';
import { quote } from '../trello/text.js';
import {
  Batch,
  ensureBudget,
  type Failure,
  mapConcurrently,
  report,
  settle,
  unique,
} from './batch.js';
import { toolInput } from './input.js';

/** Each item takes two requests, and Workers Free allows 50 in one call. */
export const MAX_RESTORED = 25;

const restoreInput = toolInput(
  z.object({
    kind: z.enum(['card', 'list', 'board']).describe('What the items are.'),
    items: z
      .array(z.string().min(1).max(500))
      .min(1)
      .max(MAX_RESTORED)
      .describe(
        'The archived items, all of that kind: ARI or ID of each. Cards and boards also accept a URL or a short link.',
      ),
  }),
);

export function registerRestoreTool(server: McpServer, trello: TrelloClient): void {
  server.registerTool(
    'restore',
    {
      title: 'Restore archived cards, lists or boards',
      description:
        'Bring archived Trello cards or lists back to their board, or reopen closed boards. The official Trello connector can archive but not restore. To find an archived list, use list_archived_lists. Restoring a list does not restore the cards that were archived one by one.',
      inputSchema: restoreInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) => restore(trello, input),
  );
}

type Kind = 'card' | 'list' | 'board';

interface Container {
  id: string;
  name: string;
  closed: boolean;
}

interface Item {
  id: string;
  name: string;
  closed: boolean;
  /** Lists have none. */
  shortUrl?: string;
  /** Only on lists. */
  idBoard?: string;
  /** Only on cards, until the boards of the lists are read. */
  board?: Container;
  /** Only on cards. */
  list?: Container;
}

const ROUTES = {
  card: {
    path: (id: string) => path`/cards/${id}`,
    query: {
      fields: 'name,shortUrl,closed',
      list: true,
      board: true,
      board_fields: 'name,closed',
    },
  },
  list: { path: (id: string) => path`/lists/${id}`, query: { fields: 'name,closed,idBoard' } },
  board: { path: (id: string) => path`/boards/${id}`, query: { fields: 'name,shortUrl,closed' } },
};

async function restore(
  trello: TrelloClient,
  { kind, items }: { kind: Kind; items: string[] },
): Promise<CallToolResult> {
  const batch = new Batch();
  const failures: Failure[] = [];
  const references = unique(items);
  const route = ROUTES[kind];

  // One request to read each item and one to restore it.
  ensureBudget(trello, references.length * 2);

  // Two references may name one item.
  const found = new Map<string, Item>();
  await mapConcurrently(references, async (reference) => {
    const outcome = await batch.attempt(() =>
      trello.request<Item>('GET', route.path(parseId(kind, reference)), { query: route.query }),
    );
    if ('value' in outcome) found.set(outcome.value.id, outcome.value);
    else failures.push({ what: `${kind} ${JSON.stringify(reference)}`, error: outcome.error });
  });

  const results = await mapConcurrently([...found.values()], async (item) => {
    const label = `${quote(item.name)}${item.shortUrl ? ` (${item.shortUrl})` : ''}`;
    if (item.closed) {
      const outcome = await batch.attempt(() =>
        trello.request('PUT', route.path(item.id), { query: { closed: false } }),
      );
      if ('error' in outcome) {
        failures.push({ what: label, error: outcome.error });
        return undefined;
      }
    }
    return { item, label };
  });
  const restored = results.filter((result) => result !== undefined);

  const boards = await readBoards(trello, [...found.values()]);
  const lines = restored.map(({ item, label }) => {
    const caveat = describeCaveat(item, boards);
    return `${label}: ${item.closed ? 'restored' : 'was not archived'}${
      caveat === undefined ? '' : `, but ${caveat}`
    }`;
  });

  return report(lines, failures);
}

/** Reads the boards of the lists, to say when one is closed. Leaves out those that it cannot read. */
async function readBoards(
  trello: TrelloClient,
  items: readonly Item[],
): Promise<Map<string, Container>> {
  const boards = new Map<string, Container>();
  const ids = items.map(({ idBoard }) => idBoard).filter((id) => id !== undefined);
  await mapConcurrently(unique(ids), async (id) => {
    const outcome = await settle(() =>
      trello.request<Container>('GET', path`/boards/${id}`, { query: { fields: 'name,closed' } }),
    );
    if ('value' in outcome) boards.set(id, outcome.value);
  });
  return boards;
}

/** An item does not show while what holds it is archived. */
function describeCaveat(
  { list, idBoard, ...item }: Item,
  boards: ReadonlyMap<string, Container>,
): string | undefined {
  const board = item.board ?? boards.get(idBoard ?? '');
  if (board === undefined && idBoard !== undefined) {
    return 'whether its board is open could not be checked';
  }
  if (board?.closed)
    return `still hidden because its board ${quote(board.name)} (${board.id}) is closed`;
  if (list?.closed)
    return `still hidden because its list ${quote(list.name)} (${list.id}) is archived`;
  return undefined;
}
