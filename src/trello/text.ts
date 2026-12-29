const MAX_LENGTH = 80;

/**
 * Text written by Trello users, for use inside a message: on one line and cut
 * short, so that a name cannot pass for a line of ours.
 */
export function inline(text: string, maxLength = MAX_LENGTH): string {
  // The last ranges reverse the direction of the text that follows them.
  const line = text.replace(/[\s\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();
  const characters = [...line];
  return characters.length > maxLength ? `${characters.slice(0, maxLength).join('')}...` : line;
}
