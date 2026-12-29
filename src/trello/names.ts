import { TrelloError } from './errors.js';
import { type IdKind, parseId } from './ids.js';
import { quote } from './text.js';

const MAX_LISTED = 30;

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

export interface Named {
  id: string;
  name: string;
}

export interface Matching {
  /** When the items have an ARI, what they are. */
  kind?: IdKind;
  /** Whether part of a name is not enough, as for "done" and "Not done". */
  whole?: boolean;
}

/**
 * Returns the one item that a reference points to: its ID, its name, or part of
 * its name, in whole words. Never chooses between several.
 *
 * @throws {TrelloError} Lists the choices.
 */
export function findByName<T extends Named>(
  reference: string,
  items: readonly T[],
  { kind, whole = false }: Matching = {},
): T {
  const said = reference.trim();
  const id = kind !== undefined && said.startsWith('ari:') ? parseId(kind, said) : said;
  const identified = items.find((item) => item.id === id.toLowerCase());
  if (identified) return identified;

  const [match, ...others] = matchNames(said, items, whole);
  if (match === undefined) {
    throw new TrelloError(
      'not_found',
      items.length === 0
        ? `${quote(said)} was not found: there are none.`
        : `${quote(said)} matches none of: ${list(items, showChoice)}.`,
    );
  }
  if (others.length > 0) {
    const choices = list([match, ...others], showChoice);
    throw new TrelloError(
      'invalid_input',
      `${quote(said)} matches several: ${choices}. Nothing was changed. Ask which one is meant, then use its ID.`,
    );
  }
  return match;
}

/** The items with exactly this name or, failing that, with the same words, or with these among others. */
function matchNames<T extends Named>(said: string, items: readonly T[], whole: boolean): T[] {
  const literal = items.filter(({ name }) => spelling(name) === spelling(said));
  const spoken = words(said);
  // A name made only of symbols has no words.
  if (literal.length > 0 || spoken.length === 0) return literal;

  const marked = marks(said);
  const containing = items.filter(({ name }) => {
    const own = marks(name);
    return (
      isSaidIn(spoken, words(name)) &&
      isInOrder(marked.numbers, own.numbers) &&
      // "A+" is not part of "A++".
      marked.signs.every((sign) => count(sign, marked.signs) === count(sign, own.signs)) &&
      marked.pictures.every((picture) => own.pictures.includes(picture))
    );
  });
  const same = containing.filter(({ name }) => {
    const own = marks(name);
    return (
      isSameSequence(spoken, words(name)) &&
      String(marked.numbers) === String(own.numbers) &&
      String(marked.signs) === String(own.signs)
    );
  });
  if (!whole) return same.length > 0 ? same : containing;
  return same.filter(({ name }) =>
    marks(name).pictures.every(
      (picture) => !REVERSING.has(picture) || marked.pictures.includes(picture),
    ),
  );
}

/** Whether these are the same words in the same order, hyphens aside. */
function isSameSequence(some: readonly Word[], others: readonly Word[]): boolean {
  const joined = (list: readonly Word[]) => list.map((word) => word.joined).join(' ');
  const parts = (list: readonly Word[]) => list.flatMap((word) => word.parts).join(' ');
  return joined(some) === joined(others) || parts(some) === parts(others);
}

function isInOrder(some: readonly string[], all: readonly string[]): boolean {
  let next = 0;
  for (const item of all) if (item === some[next]) next++;
  return next === some.length;
}

function count(item: string, all: readonly string[]): number {
  return all.filter((other) => other === item).length;
}

function spelling(name: string): string {
  return fold(name).trim().replace(/\s+/g, ' ');
}

/** A number, with a sign unless the "-" joins it to what comes before, as in "Sprint-12". */
const NUMBER = /(?:(?<![\p{L}\p{N}])[-+])?\d+(?:[.,]\d+)*/gu;

/** "C++", "< 1 day", "50%", "A-", "1/2". */
const SIGN = /[\p{Sm}\p{Sc}#%&*]|(?<=\p{L})-(?!\S)|(?<=\d)\/(?=\d)/gu;

const PICTURE = /[\p{Extended_Pictographic}\p{So}]/gu;

/** Pictures that turn a name into its opposite, as in "🚫 Approved". */
const REVERSING: ReadonlySet<string> = new Set(['🚫', '❌', '⛔', '✖', '✗', '✘', '👎']);

/** What words leave out and yet tells names apart. */
function marks(name: string): { numbers: string[]; signs: string[]; pictures: string[] } {
  const text = name.replaceAll('\u2212', '-');
  const numbers = (text.match(NUMBER) ?? []).map((number) => number.replaceAll(',', '.'));
  // A digit stays in place of each number, for the signs that depend on it.
  const rest = text.replace(NUMBER, '0');
  return { numbers, signs: rest.match(SIGN) ?? [], pictures: rest.match(PICTURE) ?? [] };
}

/** With the ID, because long names that are cut short can look the same. */
function showChoice({ name, id }: Named): string {
  return `${quote(name)} (${id})`;
}

function list<T>(items: readonly T[], show: (item: T) => string): string {
  const hidden = items.length - MAX_LISTED;
  const listed = items.slice(0, MAX_LISTED).map(show).join(', ');
  return hidden > 0 ? `${listed} and ${hidden} more` : listed;
}

export interface Word {
  joined: string;
  parts: string[];
}

/** Whether every spoken word is in the name. Each word of the name counts once. */
export function isSaidIn(spoken: readonly Word[], name: readonly Word[]): boolean {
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
export function words(text: string): Word[] {
  return fold(text)
    .split(/\s+/)
    .map((word) => word.split(/[^\p{L}\p{M}\p{N}]+/u).filter((part) => part !== ''))
    .filter((parts) => parts.length > 0)
    .map((parts) => ({ joined: parts.join(''), parts }));
}

/** Drops case, accents and the mark that asks for a color emoji. */
function fold(text: string): string {
  return (
    text
      .toLowerCase()
      .replaceAll('\ufe0f', '')
      .normalize('NFD')
      // On these Cyrillic letters, the mark makes another letter and not an accent.
      .replace(/(?<![иіу])[\u0300-\u036f]/g, '')
      .replace(/[æœøßłđı]/g, (letter) => SPELLED_OUT[letter] ?? letter)
  );
}
