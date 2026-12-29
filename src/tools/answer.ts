import type { CallToolResult } from '@modelcontextprotocol/server';

/** The result of a tool that does one thing. */
export function answer(text: string): CallToolResult {
  return { content: [{ type: 'text', text }] };
}
