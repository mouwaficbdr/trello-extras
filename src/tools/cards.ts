import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import type { TrelloClient } from '../trello/client.js';
import { TrelloError } from '../trello/errors.js';
import { parseId } from '../trello/ids.js';
import { path } from '../trello/path.js';
import { quote } from '../trello/text.js';
import { answer } from './answer.js';
import { findAttachment, readCardAttachments } from './attachments.js';
import { Batch, ensureBudget, type Failure, mapConcurrently, report, unique } from './batch.js';
import {
  type CardSummary,
  cardInput,
  cardsInput,
  forEachCard,
  labelOf,
  MAX_READ_AND_CHANGED,
  readCard,
} from './card.js';
import { momentInput, showDate } from './dates.js';
import { type InputOf, toolInput } from './input.js';
import { describeArchivedCopy, readOpenList } from './list.js';

const COLORS = [
  ...(['pink', 'yellow', 'lime', 'blue', 'black'] as const),
  ...(['orange', 'red', 'purple', 'sky', 'green'] as const),
];

const PARTS = [
  ...(['attachments', 'checklists', 'comments', 'customFields', 'due'] as const),
  ...(['start', 'labels', 'members', 'stickers'] as const),
];

const DATE_FORM =
  'ISO 8601 with a UTC offset, such as 2027-01-15T09:00:00+01:00. When the user gives no time, use 09:00 in their time zone. null removes it.';

const datesInput = toolInput(
  z.object({
    cards: cardsInput(50),
    start: momentInput.nullable().optional().describe(`The start date. ${DATE_FORM}`),
    due: momentInput.nullable().optional().describe(`The due date. ${DATE_FORM}`),
    due_complete: z
      .boolean()
      .optional()
      .describe('true marks the cards as complete, false as not complete.'),
  }),
);

const coverInput = toolInput(
  z.object({
    card: cardInput,
    color: z
      .enum([...COLORS, 'none'])
      .optional()
      .describe('A color for the cover, or "none" to remove the cover, whatever it is.'),
    attachment: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .describe(
        'An image attached to the card to use as the cover: its whole name, its ARI or its ID.',
      ),
  }),
);

const copyCardInput = toolInput(
  z.object({
    card: cardInput,
    list: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .describe('The list to put the copy in: its ARI or ID. Default: the list of the original.'),
    name: z.string().min(1).max(16_384).optional().describe('Default: the name of the original.'),
    keep: z
      .array(z.enum(PARTS))
      .min(1)
      .optional()
      .describe('What to copy besides the name and the description. Default: everything.'),
    position: z.enum(['top', 'bottom']).optional().describe('Where to put it in the list.'),
  }),
);

const copyChecklistInput = toolInput(
  z.object({
    checklist: z.string().min(1).max(500).describe('The checklist to copy: its ARI or ID.'),
    cards: cardsInput(MAX_READ_AND_CHANGED).describe(
      'The cards to add a copy to: ARI, URL, short link or ID of each.',
    ),
    name: z.string().min(1).max(16_384).optional().describe('Default: the name of the original.'),
  }),
);

export function registerCardTools(server: McpServer, trello: TrelloClient): void {
  server.registerTool(
    'set_card_dates',
    {
      title: 'Set the dates of cards',
      description:
        'Set or remove the start date and the due date of Trello cards, and mark them as complete or not complete. Use this for what the official Trello connector cannot do: start dates, removing a due date, and marking a card as not complete. Only what is given changes. Pass all the cards in one call.',
      inputSchema: datesInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) => setDates(trello, input),
  );

  server.registerTool(
    'set_card_cover',
    {
      title: 'Set the cover of a card',
      description:
        'Set the cover of a Trello card to a color or to an image attached to the card, or remove it. The official Trello connector cannot do this. Give either color or attachment.',
      inputSchema: coverInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) => setCover(trello, input),
  );

  server.registerTool(
    'copy_card',
    {
      title: 'Copy a card',
      description:
        'Copy a Trello card with its checklists, attachments, labels, members, comments, custom fields and dates, or with only some of these. The official Trello connector can only create cards from nothing. Without a list, the copy goes to the list of the original.',
      inputSchema: copyCardInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (input) => copyCard(trello, input),
  );

  server.registerTool(
    'copy_checklist',
    {
      title: 'Copy a checklist to cards',
      description:
        'Add a copy of a checklist, with its items, to one or more Trello cards. The official Trello connector cannot copy a checklist. Each call adds a new copy, even to a card that already has one.',
      inputSchema: copyChecklistInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (input) => copyChecklist(trello, input),
  );
}

interface DatedCard extends CardSummary {
  start: string | null;
  due: string | null;
  dueComplete: boolean;
}

async function setDates(
  trello: TrelloClient,
  input: InputOf<typeof datesInput>,
): Promise<CallToolResult> {
  const { start, due, due_complete: dueComplete } = input;
  if (start === undefined && due === undefined && dueComplete === undefined) {
    throw new TrelloError('invalid_input', 'Nothing to change: give start, due or due_complete.');
  }
  const references = unique(input.cards);
  ensureBudget(trello, references.length);

  const failures: Failure[] = [];
  const cards = await forEachCard(references, new Batch(), failures, async (reference) => {
    const card = await trello.request<DatedCard>(
      'PUT',
      path`/cards/${parseId('card', reference)}`,
      // In the query, because Trello skips a null in a JSON body.
      { query: { start: orNull(start), due: orNull(due), dueComplete } },
    );
    const now = [
      { asked: start, isSet: isSameMinute(start, card.start), shown: describeDate('start', card) },
      { asked: due, isSet: isSameMinute(due, card.due), shown: describeDate('due', card) },
      {
        asked: dueComplete,
        isSet: dueComplete === card.dueComplete,
        shown: card.dueComplete ? 'complete' : 'not complete',
      },
    ].filter(({ asked }) => asked !== undefined);
    const applied = now.filter(({ isSet }) => isSet).map(({ shown }) => shown);
    const left = now.filter(({ isSet }) => !isSet).map(({ shown }) => shown);

    const unchanged = `Trello did not change this: ${left.join(', ')}`;
    if (applied.length === 0) throw new TrelloError('rejected', `${unchanged}.`);
    return { ...card, now: `${applied.join(', ')}${left.length > 0 ? `; ${unchanged}` : ''}` };
  });
  return report(
    cards.map((card) => `${labelOf(card)}: ${card.now}`),
    failures,
  );
}

/** Trello clears a date when a query holds this word. */
function orNull(date: string | null | undefined): string | undefined {
  return date === null ? 'null' : date;
}

function isSameMinute(asked: string | null | undefined, now: string | null): boolean {
  return (asked?.slice(0, 16) ?? '') === (now?.slice(0, 16) ?? '');
}

function describeDate(name: 'start' | 'due', card: DatedCard): string {
  const date = card[name];
  return date ? `${name} ${showDate(date)}` : `no ${name} date`;
}

interface Cover {
  color?: string | null;
  idAttachment?: string | null;
  idUploadedBackground?: string | null;
}

async function setCover(
  trello: TrelloClient,
  input: InputOf<typeof coverInput>,
): Promise<CallToolResult> {
  const { color, attachment } = input;
  if ((color === undefined) === (attachment === undefined)) {
    throw new TrelloError('invalid_input', 'Give either color or attachment.');
  }

  let id: string;
  let cover: Cover | '';
  let shown: string;
  if (attachment !== undefined) {
    const card = await readCardAttachments(trello, input.card);
    const image = findAttachment(card, attachment, { whole: true });
    id = card.id;
    cover = { idAttachment: image.id };
    shown = quote(image.name);
  } else {
    id = parseId('card', input.card);
    // Trello documents no way to remove a cover. This one is known to work.
    cover = color === 'none' ? '' : { color: color ?? null };
    shown = color ?? '';
  }

  const card = await trello.request<CardSummary & { cover?: Cover | null }>(
    'PUT',
    path`/cards/${id}`,
    { body: { cover } },
  );
  const now = card.cover ?? {};
  const done =
    cover === ''
      ? !now.color && !now.idAttachment && !now.idUploadedBackground
      : (cover.color ?? null) === (now.color ?? null) &&
        (cover.idAttachment ?? null) === (now.idAttachment ?? null);
  if (!done) {
    throw new TrelloError(
      'rejected',
      `${labelOf(card)}: Trello accepted the request but did not change the cover as asked.`,
    );
  }
  return answer(
    `${labelOf(card)}: ${cover === '' ? 'it now has no cover' : `the cover is now ${shown}`}.`,
  );
}

async function copyCard(
  trello: TrelloClient,
  input: InputOf<typeof copyCardInput>,
): Promise<CallToolResult> {
  const list = input.list === undefined ? undefined : parseId('list', input.list);
  // The card, the list that receives the copy, its board, and the copy.
  ensureBudget(trello, 4);
  const card = await readCard<CardSummary & { idList: string; closed: boolean }>(
    trello,
    input.card,
    {
      fields: 'name,shortUrl,idList,closed',
    },
  );
  const target = await readOpenList(trello, list ?? card.idList);
  const copy = await trello.request<CardSummary & { idList?: string; closed?: boolean }>(
    'POST',
    '/cards',
    {
      // In the body, because Trello refuses the long address that a long name makes.
      body: {
        idCardSource: card.id,
        idList: target.id,
        name: input.name ?? card.name,
        keepFromSource: input.keep?.join(',') ?? 'all',
        pos: input.position,
      },
    },
  );
  const place = `in the list ${quote(target.name)} of the board ${quote(target.board.name)}`;
  const where =
    copy.idList === target.id ? place : `but Trello did not confirm that it is ${place}`;
  return answer(
    `Copied ${labelOf(card)} to ${labelOf(copy)}, ${where}.${describeArchivedCopy(card, copy)}`,
  );
}

async function copyChecklist(
  trello: TrelloClient,
  input: InputOf<typeof copyChecklistInput>,
): Promise<CallToolResult> {
  const idChecklist = parseId('checklist', input.checklist);
  const references = unique(input.cards);
  // The checklist, then each card and its copy.
  ensureBudget(trello, 1 + 2 * references.length);

  const checklist = await trello.request<{ name: string }>(
    'GET',
    path`/checklists/${idChecklist}`,
    { query: { fields: 'name', checkItems: 'none' } },
  );
  const name = input.name ?? checklist.name;

  const batch = new Batch();
  const failures: Failure[] = [];
  // Read first, so that a card given twice gets one copy.
  const cards = await forEachCard(references, batch, failures, (reference) =>
    readCard(trello, reference),
  );
  const lines = await mapConcurrently(cards, async (card) => {
    const outcome = await batch.attempt(() =>
      trello.request('POST', '/checklists', {
        body: { idCard: card.id, idChecklistSource: idChecklist, name },
      }),
    );
    if ('value' in outcome) return `${labelOf(card)}: added the checklist ${quote(name)}`;
    failures.push({ what: labelOf(card), error: outcome.error });
    return undefined;
  });
  return report(
    lines.filter((line) => line !== undefined),
    failures,
  );
}
