import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { callTool, describeTool } from '../support/call-tool.js';
import { FakeTrello, id } from '../support/fake-trello.js';

const BOARD = id(100);
const WORKSPACE = id(300);
const ME = { id: id(1), fullName: 'Sam Doe', username: 'samdoe' };
const ALICE = { id: id(2), fullName: 'Alice Martin', username: 'alicem' };
const OTHER_ALICE = { id: id(3), fullName: 'Alice Dupont', username: 'adupont' };
const CAROL = { id: id(4), fullName: 'Carol King', username: 'carolk' };

let trello: FakeTrello;

beforeEach(() => {
  trello = new FakeTrello();
  trello.me = ME;
  trello.boardNames.set(BOARD, 'Product');
  trello.boardDetails.set(BOARD, {
    shortLink: 'board001',
    idOrganization: WORKSPACE,
    memberships: [{ idMember: ME.id, memberType: 'admin' }],
  });
  trello.workspaces.set(WORKSPACE, [ME, ALICE]);
  trello.strangers.push(CAROL);
});

afterEach(() => expect(trello.violations).toEqual([]));

describe('copy_board', () => {
  const copy = (args: Record<string, unknown>) => callTool(trello.client(), 'copy_board', args);

  it('copies the board and its cards into a private board of the same workspace', async () => {
    const { text, isError } = await copy({ board: 'board001' });

    expect(isError).toBe(false);
    expect(text).toBe(
      'Copied "Product", with its cards, to the new board "Product" (https://trello.com/b/copy0001). The copy is private.',
    );
    expect(trello.calls.at(-1)).toEqual({
      method: 'POST',
      path: '/boards',
      query: {
        name: 'Product',
        idBoardSource: BOARD,
        idOrganization: WORKSPACE,
        keepFromSource: 'cards',
        prefs_permissionLevel: 'private',
      },
    });
  });

  it('can leave the cards out and take another name', async () => {
    const { text } = await copy({ board: BOARD, name: 'Product 2027', keep_cards: false });

    expect(text).toContain(
      'Copied "Product", without its cards, to the new board "Product 2027" (https://trello.com/b/copy0001).',
    );
    expect(trello.calls.at(-1)?.query).toMatchObject({
      name: 'Product 2027',
      keepFromSource: 'none',
    });
  });

  it('copies a public template into the workspace asked for', async () => {
    const { isError } = await copy({
      board: BOARD,
      workspace: `ari:cloud:trello::workspace/${id(301)}`,
    });

    expect(isError).toBe(false);
    expect(trello.calls.at(-1)?.query.idOrganization).toBe(id(301));
  });

  it.each([401, 403, 400])(
    'explains a refusal (HTTP %i) in the workspace of the original',
    async (status) => {
      trello.fail('POST /boards', status, 'unauthorized org access');

      const { text, isError } = await copy({ board: BOARD });

      expect(isError).toBe(true);
      expect(text).toContain('unauthorized org access');
      expect(text).toContain('in the workspace of the original board');
      expect(text).toContain('give one of theirs as workspace');
    },
  );

  it.each([
    [{ permissionLevel: 'org' }, 'Its visibility is "org", not private: tell the user.'],
    [undefined, 'Trello was asked to make it private, but did not confirm it.'],
  ])('does not claim that the copy is private when Trello answers %j', async (prefs, expected) => {
    trello.newBoardPrefs = prefs;

    const { text } = await copy({ board: BOARD });

    expect(text).toContain(expected);
    expect(text).not.toContain('The copy is private');
  });

  it('copies a board that has no workspace', async () => {
    trello.boardDetails.set(BOARD, { shortLink: 'board001', idOrganization: null });

    await copy({ board: BOARD });

    expect(trello.calls.at(-1)?.query).not.toHaveProperty('idOrganization');
  });
});

describe('add_board_member', () => {
  const add = (people: string[], role?: string) =>
    callTool(trello.client(), 'add_board_member', { board: BOARD, people, ...(role && { role }) });

  it('adds someone from the workspace by name, as a normal member', async () => {
    const { text, isError } = await add(['alice']);

    expect(isError).toBe(false);
    expect(text).toBe('- "Alice Martin" (@alicem): added to "Product" as normal');
    expect(trello.writes).toEqual([`PUT /boards/${BOARD}/members/${ALICE.id}?type=normal`]);
  });

  it('adds someone from outside the workspace by username', async () => {
    const { text } = await add(['@carolk'], 'observer');

    expect(text).toBe('- "Carol King" (@carolk): added to "Product" as observer');
  });

  it('shows the full name of someone found by username or ID, to notice a mistake', async () => {
    const { text } = await add(['@carolk']);
    const byId = await add([ALICE.id]);

    expect(text).toContain('"Carol King" (@carolk): added');
    expect(byId.text).toContain('"Alice Martin" (@alicem): added');
  });

  it('tells the client not to guess a username, nor to invite a member by address', async () => {
    const description = await describeTool(trello.client(), 'add_board_member');

    expect(description).toContain('never guess one');
    expect(description).toContain('Never use an email address for someone already on the board');
  });

  it('tells the client that an email goes out, and to ask the user first', async () => {
    const description = await describeTool(trello.client(), 'add_board_member');

    expect(description).toContain('sends an invitation email');
    expect(description).toContain('explicitly agreed');
  });

  it('invites an email address', async () => {
    const { text } = await add(['dan@example.com']);

    expect(text).toBe('- dan@example.com: invited to "Product" as normal, by email');
    expect(trello.invited).toEqual(['dan@example.com']);
  });

  it('says when an address was already invited, which is not a missing permission', async () => {
    trello.fail(`PUT /boards/${BOARD}/members`, 403, 'Member already invited');

    const { text, isError } = await add(['dan@example.com']);

    expect(isError).toBe(false);
    expect(text).toBe(
      '- dan@example.com: already invited to "Product", so nothing changed, not even their role',
    );
  });

  it('never changes the role of someone who is already on the board', async () => {
    const { text, isError } = await add(['me', 'Sam']);

    expect(isError).toBe(false);
    expect(text).toBe('- "Sam Doe" (@samdoe): already on "Product" as admin, left as is');
    expect(trello.writes).toEqual([]);
  });

  it('says when an invitation changed the role of someone already on the board', async () => {
    trello.before(`PUT /boards/${BOARD}/members`, () => {
      const [me] = trello.boardDetails.get(BOARD)?.memberships ?? [];
      Object.assign(me ?? {}, { memberType: 'normal' });
    });

    const { text } = await add(['sam@example.com']);

    expect(text).toBe(
      [
        '- sam@example.com: invited to "Product" as normal, by email',
        '- Trello changed the role of "Sam Doe" (@samdoe) from admin to normal, because an address above is theirs. Tell the user, who can change it back in Trello.',
      ].join('\n'),
    );
  });

  it('says when it could not check the roles after an invitation', async () => {
    trello.before(`PUT /boards/${BOARD}/members`, () => {
      trello.fail(`GET /boards/${BOARD}`, 500);
    });

    const { text } = await add(['sam@example.com']);

    expect(text).toContain(
      '- sam@example.com: invited to "Product" as normal, by email\nFailed:\n',
    );
    expect(text).toContain('- checking that nobody already on the board changed role: Trello did');
  });

  it('says when someone on the board is deactivated', async () => {
    trello.boardDetails.set(BOARD, {
      memberships: [{ idMember: ALICE.id, memberType: 'normal', deactivated: true }],
    });

    const { text } = await add([ALICE.id]);

    expect(text).toContain('already on "Product" as normal, but deactivated, left as is');
  });

  it('never guesses between two people', async () => {
    trello.workspaces.set(WORKSPACE, [ME, ALICE, OTHER_ALICE]);

    const { text, isError } = await add(['Alice']);

    expect(isError).toBe(true);
    expect(text).toContain('"Alice Martin" (@alicem), "Alice Dupont" (@adupont)');
    expect(trello.writes).toEqual([]);
  });

  it('adds nobody for a username without the @, and offers its owner', async () => {
    trello.workspaces.set(WORKSPACE, [ME, { ...ALICE, fullName: 'Zoé', username: 'paul' }]);

    const { text, isError } = await add(['Paul']);

    expect(isError).toBe(true);
    expect(text).toContain('"Zoé" (@paul)');
    expect(trello.writes).toEqual([]);
  });

  it('says how to name someone who is not in the workspace', async () => {
    const { text, isError } = await add(['Carol']);

    expect(isError).toBe(true);
    expect(text).toContain('- "Carol": Nobody in the workspace of this board has this name.');
    expect(text).toContain('@username or email address');
  });

  it('adds the others when one is refused', async () => {
    trello.fail(`PUT /boards/${BOARD}/members/${ALICE.id}`, 403);

    const { text, isError } = await add(['Alice', '@carolk']);

    expect(isError).toBe(false);
    expect(text).toContain('- "Carol King" (@carolk): added to "Product" as normal\nFailed:\n');
    expect(text).toContain('- "Alice Martin" (@alicem): Trello refused access.');
  });

  it('does not read the workspace when no name needs it', async () => {
    await add(['@carolk', 'dan@example.com', 'me']);

    expect(trello.calls.map(({ path }) => path)).not.toContain(
      `/organizations/${WORKSPACE}/members`,
    );
  });
});
