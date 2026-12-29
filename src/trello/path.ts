import { TrelloError } from './errors.js';

/**
 * Builds an API path from a template, encoding each value as one segment:
 * path`/cards/${id}/idMembers`.
 */
export function path(strings: TemplateStringsArray, ...values: string[]): string {
  return String.raw({ raw: strings }, ...values.map(encodeSegment));
}

function encodeSegment(value: string): string {
  // URL parsers resolve dot segments, so encoding alone does not make them safe.
  if (value !== '' && value !== '.' && value !== '..') {
    try {
      return encodeURIComponent(value);
    } catch {
      // A lone surrogate has no encoding.
    }
  }
  throw new TrelloError(
    'invalid_input',
    `${JSON.stringify(value)} cannot be used as a path segment.`,
  );
}
