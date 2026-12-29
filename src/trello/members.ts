import { parseId } from './ids.js';
import { inline } from './text.js';

export interface Member {
  id: string;
  fullName: string;
  username: string;
}

const MAX_LISTED = 20;

/** Letters that Unicode does not decompose into a base letter and an accent. */
const SPELLED_OUT: Record<string, string> = {
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ß: 'ss',
  ł: 'l',
  đ: 'd',
  ı: 'i',
};

/** Whether the reference is the account itself. */
export function isMe(reference: string): boolean {
  return reference.trim().toLowerCase() === 'me';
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
 * @throws {TrelloError} When the reference is the ARI of something else.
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
  const named = candidates.filter(({ fullName }) => isSaidIn(spoken, words(fullName)));
  const owner = candidates.find((member) => member.username.toLowerCase() === username);
  if (owner === undefined) return named;

  // Without the @, it may just as well be what someone else is called.
  return [owner, ...named.filter(({ id }) => id !== owner.id)];
}

/** Lists people as "Full Name (@username)", with a detail about each when given. */
export function describeMembers(
  members: readonly Member[],
  detail?: (member: Member) => string,
): string {
  const listed = members.slice(0, MAX_LISTED).map((member) => {
    const about = [`@${inline(member.username)}`, ...(detail ? [detail(member)] : [])];
    return `${inline(member.fullName)} (${about.join(', ')})`;
  });
  const hidden = members.length - MAX_LISTED;
  return hidden > 0 ? `${listed.join(', ')} and ${hidden} more` : listed.join(', ');
}

interface Word {
  joined: string;
  parts: string[];
}

/** Whether every spoken word is in the name. Each word of the name counts once. */
function isSaidIn(spoken: readonly Word[], name: readonly Word[]): boolean {
  const left = name.map(({ parts }) => [...parts]);
  return spoken.every(({ joined, parts }) => {
    const whole = name.findIndex(
      (word, index) => word.joined === joined && left[index]?.length === word.parts.length,
    );
    if (whole !== -1) {
      left[whole] = [];
      return true;
    }
    return parts.every((part) => {
      const rest = left.find((unused) => unused.includes(part));
      rest?.splice(rest.indexOf(part), 1);
      return rest !== undefined;
    });
  });
}

/** Splits a name into words. "Jean-Luc" can be said as "jean luc" or "jeanluc". */
function words(text: string): Word[] {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[æœøßłđı]/g, (letter) => SPELLED_OUT[letter] ?? letter)
    .split(/\s+/)
    .map((word) => word.split(/[^\p{L}\p{M}\p{N}]+/u).filter((part) => part !== ''))
    .filter((parts) => parts.length > 0)
    .map((parts) => ({ joined: parts.join(''), parts }));
}
