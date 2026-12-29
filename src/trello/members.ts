import { TrelloError } from './errors.js';
import { parseId } from './ids.js';
import { isSaidIn, words } from './names.js';
import { inline, quote } from './text.js';

export interface Member {
  id: string;
  /** Trello may leave it out. Use `nameOf` to show it. */
  fullName: string | null;
  username: string;
}

const MAX_LISTED = 20;

/** Whether the reference is the account itself. */
export function isMe(reference: string): boolean {
  return reference.trim().toLowerCase() === 'me';
}

/** The name to show for someone, in quotation marks. */
export function nameOf(member: Member): string {
  return quote(member.fullName || member.username);
}

/** Whether the reference is an ID or an ARI, which needs no list of people to be read. */
export function isMemberId(reference: string): boolean {
  return /^\s*(?:ari:|[0-9a-f]{24}\s*$)/i.test(reference);
}

/**
 * Returns everyone a reference may point to: an ID, an ARI, an @username, or a
 * name as someone would say it, whole words only and in any order.
 * More than one result means that only the user can tell who is meant.
 *
 * @throws {TrelloError} When the reference is the ARI of something else, or only
 * the username of someone whose name is another one.
 */
export function matchMembers(reference: string, candidates: readonly Member[]): Member[] {
  if (isMemberId(reference)) {
    const id = parseId('member', reference);
    return candidates.filter((member) => member.id === id);
  }

  const username = reference.trim().toLowerCase();
  if (username.startsWith('@')) {
    return candidates.filter((member) => `@${member.username.toLowerCase()}` === username);
  }

  const spoken = words(reference);
  if (spoken.length === 0) return [];
  const named = candidates.filter((member) =>
    isSaidIn(spoken, words(member.fullName || member.username)),
  );
  const owner = candidates.find((member) => member.username.toLowerCase() === username);
  if (owner === undefined) return named;
  if (named.length === 0) {
    throw new TrelloError(
      'invalid_input',
      `Nobody here has this name, but it is the username of ${describeMembers([owner])}. Nothing was changed for this name. Ask whether this is who is meant, then use the @username.`,
    );
  }

  // Without the @, it may just as well be what someone else is called.
  return [owner, ...named.filter(({ id }) => id !== owner.id)];
}

/** Lists people as '"Full Name" (@username)', with a detail about each when given. */
export function describeMembers(
  members: readonly Member[],
  detail?: (member: Member) => string,
): string {
  const listed = members.slice(0, MAX_LISTED).map((member) => {
    const about = [`@${inline(member.username)}`, ...(detail ? [detail(member)] : [])];
    return `${nameOf(member)} (${about.join(', ')})`;
  });
  const hidden = members.length - MAX_LISTED;
  return hidden > 0 ? `${listed.join(', ')} and ${hidden} more` : listed.join(', ');
}
