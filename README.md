# trello-extras

An MCP server that adds what the official Trello connector cannot do yet, starting with assigning people to cards. Use it next to the official connector, not instead of it.

You run your own copy, with your own Trello account. There are two ways to do it without paying: on Cloudflare Workers, where it is designed for the free plan, or on your computer, without any hosting.

Not affiliated with Atlassian or Trello.

## What you can ask

- "Put Alice and me on the login card."
- "Which lists did we archive on the Product board? Bring back Ideas."
- "Move everything in Doing to Next week."
- "Copy the Onboarding board for the new client."
- "Set the priority of this card to High, and make it start on Monday."
- "Read the notes attached to this card."
- "What is new for me in Trello?"

## Set it up

| You use                                                | Follow                                             |
| ------------------------------------------------------ | -------------------------------------------------- |
| Claude on the web, on your phone or on several devices | [Run it on Cloudflare Workers](docs/cloudflare.md) |
| Claude Code or Claude Desktop on one computer          | [Run it on your computer](docs/local.md)           |

Both start with [a Trello key and token](docs/trello-access.md).

## Tools

| Tool                      | What it does                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `assign_members`          | Adds people to cards.                                                                  |
| `unassign_members`        | Removes people from cards.                                                             |
| `set_custom_field`        | Sets or empties a custom field of a card.                                              |
| `set_card_dates`          | Sets or removes start and due dates, and marks cards as complete or not.               |
| `set_card_cover`          | Sets the cover of a card to a color or an attached image, or removes it.               |
| `copy_card`               | Copies a card, whole or in part, to the same list or another one.                      |
| `copy_checklist`          | Adds a copy of a checklist to one or more cards.                                       |
| `add_attachment`          | Attaches a web address to a card. Does not upload files.                               |
| `read_attachment`         | Reads the text files and images attached to a card. Does not read PDF or Office files. |
| `restore`                 | Brings back archived cards or lists, or reopens boards.                                |
| `list_archived_lists`     | Shows the archived lists of a board.                                                   |
| `move_all_cards`          | Moves the cards of a list to another list.                                             |
| `archive_all_cards`       | Archives the cards of a list, and lists up to 200 of them to undo it with `restore`.   |
| `copy_list`               | Copies a list and its cards on the same board.                                         |
| `copy_board`              | Copies a board to a new private board.                                                 |
| `add_board_member`        | Adds people to a board, or invites them by email address.                              |
| `list_notifications`      | Shows your notifications.                                                              |
| `mark_notifications_read` | Marks notifications as read. Needs a token with the `account` scope.                   |
| `delete_item`             | Deletes one item for good. Off by default: see [Deletions](#deletions).                |

Cards and boards can be given by URL, short link, ID or the identifiers that the official connector returns. People, custom fields and attachments can be given by name: when a name matches several of them, nothing is changed for that name and the answer lists them. A custom field, and an image to use as a cover, need their whole name. To read an attachment, part of its name is enough. For a person, a first or last name is enough, and a username needs its `@`.

### Deletions

As installed, the server cannot delete anything for good. If you want Claude to be able to, set `ALLOW_DELETES` to `true`, [on Cloudflare](docs/cloudflare.md#allow-deletions) or [on your computer](docs/local.md#allow-deletions). This adds the `delete_item` tool, which deletes one comment, checklist, checklist item, attachment, label or card at a time.

- Nobody can bring back what it deletes. To put a card away, archive it instead.
- Deleting a label removes it from its board and from every card.
- Each call has to give the whole current name of the item, accents included, so that you can see what is about to go. For a long comment, its first 30 characters followed by `...` are enough. For a label without a name, it is the color, or `no color` when it has none. If the name does not match, nothing is deleted.
- It can never delete a board or a workspace.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) to work on the code, and [SECURITY.md](SECURITY.md) to report a vulnerability or to know how credentials are handled.

[MIT license](LICENSE)
