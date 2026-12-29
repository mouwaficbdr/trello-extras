import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod'; // `{ z }` would add every zod locale to the Worker bundle
import type { TrelloClient } from '../trello/client.js';
import { TrelloError } from '../trello/errors.js';
import { parseId } from '../trello/ids.js';
import { describeMembers, isMemberId, type Member, matchMembers } from '../trello/members.js';
import { path } from '../trello/path.js';
import { inline } from '../trello/text.js';
import {
  Batch,
  ensureBudget,
  type Failure,
  mapConcurrently,
  type Outcome,
  report,
  settle,
} from './batch.js';
import { toolInput } from './input.js';

const cards = z
  .array(z.string().min(1).max(500))
  .min(1)
  .max(50)
  .describe('The cards: ARI, URL, short link or ID of each.');

const people = z.array(z.string().min(1).max(200)).min(1).max(20);

const assignInput = toolInput(
  z.object({
    cards,
    members: people.describe(
      'The people to add. Each one by name as the user said it (first name, last name or both), by @username, by ARI or ID, or "me" for the user.',
    ),
  }),
);

const unassignInput = toolInput(
  z.object({
    cards,
    members: people.describe(
      'The people to remove. Each one by name as the user said it (first name, last name or both), by @username, by ARI or ID, or "me" for the user.',
    ),
  }),
);

export function registerMemberTools(server: McpServer, trello: TrelloClient): void {
  server.registerTool(
    'assign_members',
    {
      title: 'Assign people to cards',
      description:
        'Assign people to Trello cards (add them as card members). Use this whenever someone should be put on a card or made responsible for it: the official Trello connector can only read card members. Pass all the cards and all the people in one call. No need to look people up first: names are matched against the members of the board, ignoring case and accents. A name that matches several people is never guessed; the result lists them, so ask the user which one. People already on a card stay on it.',
      inputSchema: assignInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) => changeMembers(trello, input, 'assign'),
  );

  server.registerTool(
    'unassign_members',
    {
      title: 'Remove people from cards',
      description:
        'Remove people from Trello cards (unassign them). The official Trello connector cannot do this. Pass all the cards and all the people in one call. Names are matched against the people on these cards, ignoring case and accents. A name that matches several people is never guessed; the result lists them, so ask the user which one. People removed from a card remain members of the board.',
      inputSchema: unassignInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (input) => changeMembers(trello, input, 'unassign'),
  );
}

type Action = 'assign' | 'unassign';

interface Card {
  id: string;
  name: string;
  shortUrl: string;
  idBoard: string;
  board: { name: string };
  idMembers: string[];
  /** Only read when removing people. */
  members?: Member[];
}

interface Plan {
  card: Card;
  label: string;
  /** The people to add or remove. */
  changes: Member[];
  /** The people who are already as asked. */
  unchanged: Member[];
}

async function changeMembers(
  trello: TrelloClient,
  input: { cards: string[]; members: string[] },
  action: Action,
): Promise<CallToolResult> {
  const batch = new Batch();
  const failures: Failure[] = [];
  const cardReferences = unique(input.cards);
  const references = unique(input.members);
  const needsBoards = action === 'assign' && !references.every(isMe);

  // One request per card, one for the account, and at least one for a board.
  ensureBudget(
    trello,
    cardReferences.length + (references.some(isMe) ? 1 : 0) + (needsBoards ? 1 : 0),
  );

  // Two references may name one card.
  const cards = new Map<string, Card>();
  const reads = await mapConcurrently(cardReferences, async (reference) => ({
    reference,
    outcome: await batch.attempt(() => readCard(trello, reference, action)),
  }));
  for (const { reference, outcome } of reads) {
    if ('value' in outcome) cards.set(outcome.value.id, outcome.value);
    else failures.push({ what: `card ${JSON.stringify(reference)}`, error: outcome.error });
  }

  const boards = new Map<string, Outcome<Member[]>>();
  if (needsBoards) {
    await mapConcurrently(unique([...cards.values()].map((card) => card.idBoard)), async (id) => {
      const read = () => trello.request<Member[]>('GET', path`/boards/${id}/members`);
      boards.set(id, await batch.attempt(read));
    });
  }
  const peopleAround = (card: Card): Outcome<Member[]> =>
    boards.get(card.idBoard) ?? { value: card.members ?? [] };

  // A name must mean one person across the whole call, so everyone is considered
  // together: "Alice" may be someone else on the next card.
  const everyone = new People();
  for (const card of cards.values()) {
    const people = peopleAround(card);
    const place =
      action === 'assign' ? `board ${inline(card.board.name)}` : `card ${inline(card.name)}`;
    if ('value' in people) everyone.add(people.value, place);
  }
  const resolved = new Map<string, Outcome<Member>>();
  for (const reference of references) {
    resolved.set(
      reference,
      // The account has a rate limit of its own, which must not stop the rest.
      await settle(() => (isMe(reference) ? readMe(trello) : everyone.find(reference, action))),
    );
  }

  const plans = [...cards.values()].map((card): Plan => {
    const label = `${inline(card.name)} (${card.shortUrl})`;
    const found = new Map<string, Member>();
    for (const [reference, outcome] of resolved) {
      const person =
        isMe(reference) || isMemberId(reference)
          ? outcome
          : findAround(card, peopleAround(card), outcome, action);
      if ('value' in person) found.set(person.value.id, person.value);
      else failures.push({ what: JSON.stringify(reference), where: label, error: person.error });
    }
    const on = [...found.values()].filter(({ id }) => card.idMembers.includes(id));
    const off = [...found.values()].filter(({ id }) => !card.idMembers.includes(id));
    return action === 'assign'
      ? { card, label, changes: off, unchanged: on }
      : { card, label, changes: on, unchanged: off };
  });

  const needed = plans.reduce((total, { changes }) => total + changes.length, 0);
  const budget = await settle(() => ensureBudget(trello, needed));
  if ('error' in budget) return report([], failures, budget.error);

  const lines = await mapConcurrently(plans, async ({ card, label, changes, unchanged }) => {
    const changed: Member[] = [];
    // One at a time: these all update the same card.
    for (const member of changes) {
      const outcome = await batch.attempt(() => changeMember(trello, card, member, action));
      if ('error' in outcome) {
        failures.push({ what: inline(member.fullName), where: label, error: outcome.error });
      } else {
        (outcome.value ? changed : unchanged).push(member);
      }
    }
    return describe(label, changed, unchanged, action);
  });

  return report(
    lines.filter((line) => line !== undefined),
    failures,
  );
}

/** Everyone a name may refer to in one call, with the boards or cards they are on. */
class People {
  readonly #entries = new Map<string, { member: Member; places: Set<string> }>();

  add(members: readonly Member[], place: string): void {
    for (const member of members) {
      const entry = this.#entries.get(member.id) ?? { member, places: new Set() };
      entry.places.add(place);
      this.#entries.set(member.id, entry);
    }
  }

  /** @throws {TrelloError} Lists the candidates when nobody or more than one person matches. */
  find(reference: string, action: Action): Member {
    const everyone = [...this.#entries.values()].map(({ member }) => member);
    const [match, ...others] = matchMembers(reference, everyone);
    if (match === undefined) {
      // Trello decides about an ID: a workspace member may be allowed to join the board.
      if (isMemberId(reference)) return unnamed(reference);
      const where = action === 'assign' ? 'on the board' : 'on the card';
      throw new TrelloError(
        'not_found',
        everyone.length === 0
          ? `There is nobody ${where}.`
          : `This matches nobody ${where}. The people there: ${describeMembers(everyone)}.`,
      );
    }
    if (others.length > 0) {
      const places = ({ id }: Member) => [...(this.#entries.get(id)?.places ?? [])].join(', ');
      throw new TrelloError(
        'invalid_input',
        `This matches several people: ${describeMembers([match, ...others], places)}. Nothing was changed for this name. Ask which one is meant, then use the @username.`,
      );
    }
    return match;
  }
}

/** Checks on one card a person who was found by name across all of them. */
function findAround(
  card: Card,
  people: Outcome<Member[]>,
  person: Outcome<Member>,
  action: Action,
): Outcome<Member> {
  if ('error' in people) return people;
  if ('error' in person || action === 'unassign') return person;
  const { id } = person.value;
  if (card.idMembers.includes(id) || people.value.some((member) => member.id === id)) return person;
  return {
    error: new TrelloError(
      'not_found',
      `${describeMembers([person.value])} is not a member of the board ${inline(card.board.name)}.`,
    ),
  };
}

function unnamed(reference: string): Member {
  const id = parseId('member', reference);
  return { id, fullName: id, username: '' };
}

function readMe(trello: TrelloClient): Promise<Member> {
  return trello.request('GET', '/members/me', { query: { fields: 'fullName,username' } });
}

function readCard(trello: TrelloClient, reference: string, action: Action): Promise<Card> {
  return trello.request<Card>('GET', path`/cards/${parseId('card', reference)}`, {
    query: {
      fields: 'name,shortUrl,idBoard,idMembers',
      board: true,
      board_fields: 'name',
      ...(action === 'unassign' && { members: true, member_fields: 'fullName,username' }),
    },
  });
}

/** Returns false when the card was already as asked. */
async function changeMember(
  trello: TrelloClient,
  card: Card,
  member: Member,
  action: Action,
): Promise<boolean> {
  try {
    if (action === 'assign') {
      await trello.request('POST', path`/cards/${card.id}/idMembers`, {
        query: { value: member.id },
      });
    } else {
      await trello.request('DELETE', path`/cards/${card.id}/idMembers/${member.id}`);
    }
    return true;
  } catch (error) {
    const refused =
      error instanceof TrelloError && (error.kind === 'rejected' || error.kind === 'not_found');
    // Someone else may have made the same change since the card was read.
    if (refused && (await isAlready(trello, card, member, action))) return false;
    throw error;
  }
}

async function isAlready(
  trello: TrelloClient,
  card: Card,
  member: Member,
  action: Action,
): Promise<boolean> {
  const now = await settle(() =>
    trello.request<Pick<Card, 'idMembers'>>('GET', path`/cards/${card.id}`, {
      query: { fields: 'idMembers' },
    }),
  );
  return 'value' in now && now.value.idMembers.includes(member.id) === (action === 'assign');
}

function describe(
  label: string,
  changed: Member[],
  unchanged: Member[],
  action: Action,
): string | undefined {
  const names = (members: Member[]) => members.map(({ fullName }) => inline(fullName)).join(', ');
  const parts: string[] = [];
  if (changed.length > 0) {
    parts.push(`${action === 'assign' ? 'added' : 'removed'} ${names(changed)}`);
  }
  if (unchanged.length > 0) {
    parts.push(
      `${action === 'assign' ? 'already there' : 'was not assigned'}: ${names(unchanged)}`,
    );
  }
  return parts.length > 0 ? `${label}: ${parts.join('; ')}` : undefined;
}

function isMe(reference: string): boolean {
  return reference.trim().toLowerCase() === 'me';
}

function unique(references: readonly string[]): string[] {
  return [...new Set(references.map((reference) => reference.trim()))];
}
