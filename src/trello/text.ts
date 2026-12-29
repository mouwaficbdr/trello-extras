const MAX_LENGTH = 80;

/** Puts text on one line and cuts it short, so that it cannot pass for a line of ours. */
export function inline(text: string, maxLength = MAX_LENGTH): string {
  const line = text
    // Copies of the ASCII characters and variation marks: no screen shows them, but they
    // can hold a text that a program reads.
    .replace(/[\u{e0000}-\u{e007f}]|[\u{e0100}-\u{e01ef}]/gu, '')
    // The last ranges reverse the direction of the text that follows them.
    .replace(/[\s\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ')
    .trim();
  const characters = [...line];
  return characters.length > maxLength ? `${characters.slice(0, maxLength).join('')}...` : line;
}

/** A name or another text written by Trello users, so that it shows where it starts and ends. */
export function quote(text: string, maxLength?: number): string {
  return JSON.stringify(inline(text, maxLength));
}
