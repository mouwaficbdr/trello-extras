import type { McpServer } from '@modelcontextprotocol/server';
import type { TrelloClient } from '../trello/client.js';
import { registerAttachmentTools } from './attachments.js';
import { registerBoardTools } from './boards.js';
import { registerCardTools } from './cards.js';
import { registerCustomFieldTools } from './custom-fields.js';
import { registerDeleteTool } from './delete.js';
import { registerListTools } from './lists.js';
import { registerMemberTools } from './members.js';
import { registerNotificationTools } from './notifications.js';
import { registerRestoreTool } from './restore.js';

export interface ToolOptions {
  trello: TrelloClient;
  /** Whether to offer the tool that deletes for good. */
  allowDeletes: boolean;
}

// A new server is built for every HTTP request: keep schemas at module level so
// they are created once per isolate.
export function registerTools(server: McpServer, { trello, allowDeletes }: ToolOptions): void {
  registerMemberTools(server, trello);
  registerListTools(server, trello);
  registerBoardTools(server, trello);
  registerRestoreTool(server, trello);
  registerNotificationTools(server, trello);
  registerCustomFieldTools(server, trello);
  registerCardTools(server, trello);
  registerAttachmentTools(server, trello);
  if (allowDeletes) registerDeleteTool(server, trello);
}
