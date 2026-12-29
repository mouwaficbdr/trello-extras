import { expect, it } from 'vitest';
import { inline } from '../../../src/trello/text.js';

it.each([
  ['line breaks', 'a\r\n\nb\u2028c', 'a b c'],
  ['control characters', 'a\u0000\u001b[31mb', 'a [31mb'],
  ['direction overrides', 'a\u202eb', 'a b'],
])('replaces %s with one space', (_name, text, expected) => {
  expect(inline(text)).toBe(expected);
});

it('keeps joined emoji and accents', () => {
  expect(inline(' Équipe 👩‍💻 ')).toBe('Équipe 👩‍💻');
});

it('cuts a long text between characters', () => {
  expect(inline('😀'.repeat(81))).toBe(`${'😀'.repeat(80)}...`);
});

it('cuts at another length when asked to', () => {
  expect(inline('abcdef', 3)).toBe('abc...');
});
