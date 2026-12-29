import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import type { TrelloClient } from '../trello/client.js';
import { TrelloError } from '../trello/errors.js';
import { parseId } from '../trello/ids.js';
import { describeMembers, isMe, isMemberId, type Member, matchMembers } from '../trello/members.js';
import { path } from '../trello/path.js';
import { inline, quote } from '../trello/text.js';
import { answer } from './answer.js';
import {
  Batch,
  ensureBudget,
  type Failure,
  type Outcome,
  report,
  settle,
  unique,
} from './batch.js';
import { copyNameInput, nameOfCopy } from './copy-name.js';
import { toolInput } from './input.js';

const board = z.string().min(1).max(500).describe('The board: ARI, URL, short link or ID.');

const copyInput = toolInput(
  z.object({
    board,
    name: copyNameInput,
    workspace: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .describe(
        'The workspace of the copy: ARI or ID. By default, the one of the original board. Give one of the workspaces of the user to copy a public template.',
      ),
    keep_cards: z
      .boolean()
      .default(true)
      .describe('Whether to copy the cards too, and not only the lists.'),
  }),
);

const addInput = toolInput(
  z.object({
    board,
    people: z
      .array(z.string().min(1).max(320))
      .min(1)
      .max(20)
      .describe(
        'The people to add. Each one by name if they are in the workspace of the board, or by @username, email address, ARI or ID, or "me" for the user.',
      ),
    role: z
      .enum(['normal', 'admin', 'observer'])
      .default('normal')
      .describe('What they may do on the board. Only use admin when the user asks for it.'),
  }),
);

export function registerBoardTools(server: McpServer, trello: TrelloClient): void {
  server.registerTool(
    'copy_board',
    {
      title: 'Copy a board',
      description:
        'Copy a Trello board, such as a template, to a new private board, in the same workspace or in another one. The official Trello connector cannot copy a board. Each call makes one more copy.',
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

  server.registerTool(
    'add_board_member',
    {
      title: 'Add people to a board',
      description:
        'Add people to a Trello board, or invite them by email address. The official Trello connector cannot do this. They get access to the whole board, and Trello may notify them. An email address sends an invitation email to that person: only use one after the user has explicitly agreed to invite this exact address. To put someone on a card, use assign_members. A name that matches several people is never guessed; the result lists them, so ask the user which one. Usernames are shared by all of Trello, so a wrong one gives access to a stranger: only use one that the user or a Trello result gave, never guess one. People already on the board keep their role when given by name, @username or ID. Never use an email address for someone already on the board, because Trello may replace their role.',
      inputSchema: addInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        // An invitation by email may go out again.
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (input) => addMembers(trello, input),
  );
}

interface Board {
  id: string;
  name: string;
  shortUrl: string;
  idOrganization: string | null;
  memberships: { idMember: string; memberType: string; deactivated?: boolean }[];
}

async function copy(
  trello: TrelloClient,
  input: {
    board: string;
    name?: string | undefined;
    workspace?: string | undefined;
    keep_cards: boolean;
  },
): Promise<CallToolResult> {
  const workspace =
    input.workspace === undefined ? undefined : parseId('workspace', input.workspace);
  // The copy needs the full ID of the board, which a short link is not.
  const source = await trello.request<Board>(
    'GET',
    path`/boards/${parseId('board', input.board)}`,
    { query: { fields: 'name,idOrganization' } },
  );
  const name = nameOfCopy(input.name, source.name);
  const request = trello.request<{ shortUrl: string; prefs?: { permissionLevel?: string } }>(
    'POST',
    '/boards',
    {
      query: {
        name,
        idBoardSource: source.id,
        idOrganization: workspace ?? source.idOrganization ?? undefined,
        keepFromSource: input.keep_cards ? 'cards' : 'none',
        prefs_permissionLevel: 'private',
      },
    },
  );
  const created = await request.catch((error: unknown) => {
    const refused =
      error instanceof TrelloError && (error.kind === 'forbidden' || error.kind === 'rejected');
    if (!refused || workspace !== undefined || source.idOrganization === null) throw error;
    // Anyone can read a public template, but not add a board next to it.
    throw new TrelloError(
      error.kind,
      `${error.message} The copy was to be made in the workspace of the original board. If the user is not a member of it, give one of theirs as workspace.`,
      error.status,
    );
  });
  return answer(
    `Copied ${quote(source.name)}, ${input.keep_cards ? 'with' : 'without'} its cards, to the new board ${quote(name)} (${created.shortUrl}). ${describeVisibility(created.prefs?.permissionLevel)}`,
  );
}

function describeVisibility(level: string | undefined): string {
  if (level === 'private') return 'The copy is private.';
  if (level === undefined) return 'Trello was asked to make it private, but did not confirm it.';
  return `Its visibility is ${quote(level)}, not private: tell the user.`;
}

async function addMembers(
  trello: TrelloClient,
  input: { board: string; people: string[]; role: string },
): Promise<CallToolResult> {
  const { role } = input;
  const batch = new Batch();
  const failures: Failure[] = [];
  const lines: string[] = [];
  const references = unique(input.people);
  const emails = references.filter(isEmail);
  const others = references.filter((reference) => !isEmail(reference));
  const names = others.filter((reference) => !isDirect(reference));

  // The board, again after an invitation, its workspace when there are names, and
  // at most two requests per person.
  ensureBudget(
    trello,
    1 +
      (emails.length > 0 ? 1 : 0) +
      (names.length > 0 ? 1 : 0) +
      references.length +
      (others.length - names.length),
  );

  const target = await readBoard(trello, parseId('board', input.board));
  const boardName = quote(target.name);
  const workspace =
    names.length > 0 ? await settle(() => readWorkspace(trello, target)) : undefined;

  // Two references may name one person.
  const people = new Map<string, Member>();
  for (const reference of others) {
    const outcome: Outcome<Member> = isDirect(reference)
      ? // This route has a rate limit of its own, which must not stop the rest.
        await settle(() => readPerson(trello, reference))
      : await settle(() => {
          if (workspace && 'error' in workspace) throw workspace.error;
          return findByName(reference, workspace?.value ?? []);
        });
    if ('value' in outcome) people.set(outcome.value.id, outcome.value);
    else failures.push({ what: JSON.stringify(reference), error: outcome.error });
  }

  // One at a time: these all update the same board.
  for (const person of people.values()) {
    const label = describeMembers([person]);
    const current = target.memberships.find(({ idMember }) => idMember === person.id);
    if (current) {
      // Adding them again would replace their role.
      lines.push(
        `${label}: already on ${boardName} as ${current.memberType}${current.deactivated ? ', but deactivated' : ''}, left as is`,
      );
      continue;
    }
    const outcome = await batch.attempt(() =>
      trello.request('PUT', path`/boards/${target.id}/members/${person.id}`, {
        query: { type: role },
      }),
    );
    if ('error' in outcome) failures.push({ what: label, error: outcome.error });
    else lines.push(`${label}: added to ${boardName} as ${role}`);
  }
  for (const email of emails) {
    const outcome = await batch.attempt(() =>
      trello.request('PUT', path`/boards/${target.id}/members`, { query: { email, type: role } }),
    );
    if ('error' in outcome) {
      // Trello answers as if a permission was missing.
      if (outcome.error.message.includes('already invited')) {
        lines.push(
          `${inline(email)}: already invited to ${boardName}, so nothing changed, not even their role`,
        );
      } else failures.push({ what: inline(email), error: outcome.error });
    } else lines.push(`${inline(email)}: invited to ${boardName} as ${role}, by email`);
  }
  if (emails.length > 0) {
    const changes = await settle(() => describeRoleChanges(trello, target));
    if ('value' in changes) lines.push(...changes.value);
    else {
      failures.push({
        what: 'checking that nobody already on the board changed role',
        error: changes.error,
      });
    }
  }
  return report(lines, failures);
}

function readBoard(trello: TrelloClient, id: string): Promise<Board> {
  return trello.request('GET', path`/boards/${id}`, {
    query: { fields: 'name,idOrganization,memberships' },
  });
}

/**
 * An address does not say whether its owner is already on the board, and Trello
 * may then give them the role of the invitation.
 */
async function describeRoleChanges(trello: TrelloClient, before: Board): Promise<string[]> {
  const after = await readBoard(trello, before.id);
  const lines: string[] = [];
  for (const { idMember, memberType } of before.memberships) {
    const now = after.memberships.find((membership) => membership.idMember === idMember);
    if (now === undefined || now.memberType === memberType) continue;
    const person = await settle(() => readPerson(trello, idMember));
    const name = 'value' in person ? describeMembers([person.value]) : idMember;
    lines.push(
      `Trello changed the role of ${name} from ${memberType} to ${now.memberType}, because an address above is theirs. Tell the user, who can change it back in Trello.`,
    );
  }
  return lines;
}

function isEmail(reference: string): boolean {
  return /^[^\s@]+@[^\s@]+$/.test(reference);
}

/** Whether Trello can find this person without a list of people. */
function isDirect(reference: string): boolean {
  return isMe(reference) || isMemberId(reference) || reference.startsWith('@');
}

function readPerson(trello: TrelloClient, reference: string): Promise<Member> {
  let id = 'me';
  if (reference.startsWith('@')) id = reference.slice(1);
  else if (!isMe(reference)) id = parseId('member', reference);
  return trello.request('GET', path`/members/${id}`, { query: { fields: 'fullName,username' } });
}

async function readWorkspace(trello: TrelloClient, { idOrganization }: Board): Promise<Member[]> {
  if (idOrganization === null) return [];
  return trello.request('GET', path`/organizations/${idOrganization}/members`);
}

function findByName(reference: string, workspace: readonly Member[]): Member {
  const [match, ...others] = matchMembers(reference, workspace);
  if (match === undefined) {
    throw new TrelloError(
      'not_found',
      'Nobody in the workspace of this board has this name. Ask for their @username or email address.',
    );
  }
  if (others.length > 0) {
    throw new TrelloError(
      'invalid_input',
      `This matches several people: ${describeMembers([match, ...others])}. Nothing was changed for this name. Ask which one is meant, then use the @username.`,
    );
  }
  return match;
}
