import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import type { TrelloClient } from '../trello/client.js';
import { TrelloError } from '../trello/errors.js';
import { findByName } from '../trello/names.js';
import { path } from '../trello/path.js';
import { quote } from '../trello/text.js';
import { answer } from './answer.js';
import { type CardSummary, cardInput, labelOf, readCard } from './card.js';
import { momentInput, showDate } from './dates.js';
import { toolInput } from './input.js';

const setInput = toolInput(
  z.object({
    card: cardInput,
    field: z.string().min(1).max(200).describe('The custom field: its whole name, or its ID.'),
    value: z
      .union([z.string().max(16_384), z.number(), z.boolean(), z.null()])
      .describe(
        'The new value, according to the type of the field: a text, a number, true or false for a checkbox, the whole name of the option for a dropdown, or for a date an ISO 8601 time with its UTC offset, such as 2027-01-15T09:00:00+01:00. null empties the field.',
      ),
  }),
);

export function registerCustomFieldTools(server: McpServer, trello: TrelloClient): void {
  server.registerTool(
    'set_custom_field',
    {
      title: 'Set a custom field',
      description:
        'Set or empty a custom field of a Trello card, such as a priority, an estimate or a status that the board defines. The official Trello connector can only read custom fields. No need to look anything up first: the field and the option are found by name, ignoring case and accents. Part of a name is not enough, and a name that matches several is never guessed; the result lists the choices, so ask the user which one.',
      inputSchema: setInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) => setCustomField(trello, input),
  );
}

interface Option {
  id: string;
  value: { text: string };
}

/** Trello's guide and its API reference put the name and the options in different places. */
interface FieldDefinition {
  id: string;
  type: string;
  name?: string;
  options?: Option[];
  display?: { name?: string; options?: Option[] };
}

interface Field {
  id: string;
  type: string;
  name: string;
  options: { id: string; name: string }[];
}

type Value = string | number | boolean | null;

interface Change {
  body: { value?: string | Record<string, string>; idValue?: string };
  /** The new state of the field, as in "Priority is now ...". */
  shown: string;
}

/** Trello has no other way to empty a field. */
const EMPTY = { idValue: '', value: '' };

async function setCustomField(
  trello: TrelloClient,
  input: { card: string; field: string; value: Value },
): Promise<CallToolResult> {
  const card = await readCard<CardSummary & { idBoard: string; board: { name: string } }>(
    trello,
    input.card,
    { fields: 'name,shortUrl,idBoard', board: true, board_fields: 'name' },
  );
  const definitions = await trello.request<FieldDefinition[]>(
    'GET',
    path`/boards/${card.idBoard}/customFields`,
  );
  if (definitions.length === 0) {
    throw new TrelloError(
      'not_found',
      `The board ${quote(card.board.name)} has no custom fields. Someone must create them in Trello first.`,
    );
  }

  const field = findByName(input.field, definitions.map(readField), {
    kind: 'customField',
    whole: true,
  });
  const { body, shown } = toChange(field, input.value);
  await trello.request('PUT', path`/cards/${card.id}/customField/${field.id}/item`, { body });
  return answer(`${labelOf(card)}: ${quote(field.name)} is now ${shown}.`);
}

function readField({ id, type, name, options, display }: FieldDefinition): Field {
  return {
    id,
    type,
    name: name ?? display?.name ?? id,
    options: (options ?? display?.options ?? []).map((option) => ({
      id: option.id,
      name: option.value.text,
    })),
  };
}

/** Trello expects every value as a string, under a key that depends on the type. */
function toChange(field: Field, value: Value): Change {
  if (value === null) return { body: EMPTY, shown: 'empty' };

  switch (field.type) {
    case 'text': {
      const text = String(value);
      if (text === '') return { body: EMPTY, shown: 'empty' };
      return { body: { value: { text } }, shown: quote(text) };
    }
    case 'number': {
      // Kept as text: a conversion would round long numbers.
      const number = String(value).trim();
      if (!/^-?\d+(?:\.\d+)?$/.test(number)) throw unfit(field, 'a number, such as 3.5');
      return { body: { value: { number } }, shown: number };
    }
    case 'date': {
      const date = momentInput.safeParse(value);
      if (!date.success) {
        throw unfit(
          field,
          'a date with a time and a UTC offset, such as 2027-01-15T09:00:00+01:00',
        );
      }
      return { body: { value: { date: date.data } }, shown: showDate(date.data) };
    }
    case 'checkbox': {
      const checked = String(value).toLowerCase();
      if (checked === 'true') return { body: { value: { checked } }, shown: 'checked' };
      // Trello leaves the box checked when it is sent "false".
      if (checked === 'false') return { body: EMPTY, shown: 'unchecked' };
      throw unfit(field, 'true or false');
    }
    case 'list': {
      const option = findByName(String(value), field.options, { whole: true });
      return { body: { idValue: option.id }, shown: quote(option.name) };
    }
    default:
      throw new TrelloError(
        'invalid_input',
        `${quote(field.name)} is a field of type ${quote(field.type)}, which this tool cannot set.`,
      );
  }
}

function unfit(field: Field, expected: string): TrelloError {
  return new TrelloError(
    'invalid_input',
    `Nothing was changed: ${quote(field.name)} needs ${expected}, or null to empty it.`,
  );
}
