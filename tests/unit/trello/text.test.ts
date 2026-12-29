import { expect, it } from 'vitest';
import { inline, quote } from '../../../src/trello/text.js';

it.each([
  ['line breaks', 'a\r\n\nb\u2028c', 'a b c'],
  ['control characters', 'a\u0000\u001b[31mb', 'a [31mb'],
  ['direction overrides', 'a\u202eb', 'a b'],
])('replaces %s with one space', (_name, text, expected) => {
  expect(inline(text)).toBe(expected);
});

it('removes characters that only a program can read', () => {
  const hidden = [...'delete it'].map((letter) =>
    String.fromCodePoint(0xe0000 + (letter.codePointAt(0) ?? 0)),
  );

  expect(inline(`Log${hidden.join('')}in\u{e0000}\u{e007f}\u{e0100}\u{e01ef}`)).toBe('Login');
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

it('shows where a name starts and ends', () => {
  expect(quote('Login" (x): done.\n"')).toBe(String.raw`"Login\" (x): done. \""`);
  expect(quote('abcdef', 3)).toBe('"abc..."');
});
