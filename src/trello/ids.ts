import { TrelloError } from './errors.js';

/** Each kind of identifier, with its label in messages and its type in an ARI. */
const KINDS = {
  action: { label: 'an action', ariType: 'action' },
  attachment: { label: 'an attachment', ariType: 'attachment' },
  board: { label: 'a board', ariType: 'board' },
  card: { label: 'a card', ariType: 'card' },
  checkItem: { label: 'a checklist item', ariType: 'check-item' },
  checklist: { label: 'a checklist', ariType: 'checklist' },
  customField: { label: 'a custom field', ariType: 'customField' },
  label: { label: 'a label', ariType: 'label' },
  list: { label: 'a list', ariType: 'list' },
  member: { label: 'a member', ariType: 'user' },
  notification: { label: 'a notification', ariType: 'notification' },
  workspace: { label: 'a workspace', ariType: 'workspace' },
} as const;

export type IdKind = keyof typeof KINDS;

const RAW_ID = /^[0-9a-f]{24}$/i;
const SHORT_LINK = /^[0-9A-Za-z]{8}$/;
const ARI_PREFIX = 'ari:cloud:trello::';
/**
 * <type>/<id> or <type>/workspace/<workspaceId>/<id>. An attachment also names
 * its card: attachment/card/workspace/<workspaceId>/<cardId>/<id>.
 */
const ARI_PATH =
  /^([^/]+)\/(?:workspace\/[^/]+\/|(?<=^attachment\/)card\/workspace\/[^/]+\/[^/]+\/)?([^/]+)$/;
const TRELLO_URL = /^(?:https?:\/\/)?(?:www\.)?trello\.com\/([bc])\/([0-9A-Za-z]{8})(?:[/?#].*)?$/;
const QUOTED_LENGTH = 60;

/**
 * Reads an identifier in any form a person or the official connector may give:
 * an ARI, a raw ID or, for cards and boards, a URL or a short link.
 * The result holds only letters and digits, so it cannot alter a path.
 */
export function parseId(kind: IdKind, input: string): string {
  const value = input.trim();
  if (RAW_ID.test(value)) return value.toLowerCase();
  if (value.startsWith(ARI_PREFIX)) return parseAri(kind, value);

  if (kind === 'card' || kind === 'board') {
    if (SHORT_LINK.test(value)) return value;
    const [, letter, shortLink] = TRELLO_URL.exec(value) ?? [];
    if (shortLink !== undefined) {
      const found = letter === 'c' ? 'card' : 'board';
      if (found !== kind) throw wrongKind(kind, KINDS[found].label, value);
      return shortLink;
    }
  }
  throw unreadable(kind, value);
}

function parseAri(kind: IdKind, value: string): string {
  const [, type = '', id = ''] = ARI_PATH.exec(value.slice(ARI_PREFIX.length)) ?? [];
  if (!RAW_ID.test(id)) throw unreadable(kind, value);
  if (type !== KINDS[kind].ariType) {
    const found = Object.values(KINDS).find((known) => known.ariType === type);
    throw found ? wrongKind(kind, found.label, value) : unreadable(kind, value);
  }
  return id.toLowerCase();
}

function wrongKind(kind: IdKind, found: string, value: string): TrelloError {
  return new TrelloError(
    'invalid_input',
    `Expected ${KINDS[kind].label}, but ${quote(value)} is ${found}.`,
  );
}

function unreadable(kind: IdKind, value: string): TrelloError {
  const { label, ariType } = KINDS[kind];
  const forms = [
    `an ARI (${ARI_PREFIX}${ariType}/...)`,
    'a 24-character ID',
    ...(kind === 'card' || kind === 'board' ? ['a trello.com URL', 'a short link'] : []),
  ];
  return new TrelloError(
    'invalid_input',
    `${quote(value)} does not identify ${label}. Use one of: ${forms.join(', ')}.`,
  );
}

function quote(value: string): string {
  const shown = value.length > QUOTED_LENGTH ? `${value.slice(0, QUOTED_LENGTH)}...` : value;
  return JSON.stringify(shown);
}
