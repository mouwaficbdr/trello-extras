const MIN_LENGTH = 32;
/** Only what an HTTP header carries unchanged. */
const USABLE_KEY = new RegExp(`^[\\x21-\\x7e]{${MIN_LENGTH},}$`);

export function readAccessKey(value: string | undefined): string {
  const key = value?.trim() ?? '';
  if (USABLE_KEY.test(key)) return key;
  throw new Error(
    `MCP_ACCESS_KEY must be at least ${MIN_LENGTH} ASCII characters, without spaces.`,
  );
}

/** Reads the key from headers only: URLs end up in logs and browser histories. */
export async function isAuthorized(headers: Headers, key: string): Promise<boolean> {
  const bearer = /^bearer +(\S+)$/i.exec(headers.get('authorization') ?? '')?.[1];
  const offered = [bearer, headers.get('x-api-key')].filter((value) => value != null);

  const expected = await digest(key);
  const matches = await Promise.all(
    offered.map(async (value) => sameBytes(await digest(value), expected)),
  );
  return matches.includes(true);
}

/** Digests have one length, so comparing them does not reveal the length of the key. */
async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

/** Always reads every byte, so the time taken does not depend on where they differ. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  let difference = a.length ^ b.length;
  for (const [index, byte] of a.entries()) difference |= byte ^ (b[index] ?? 0);
  return difference === 0;
}
