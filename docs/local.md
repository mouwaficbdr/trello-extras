# Run it on your computer

Claude Code and Claude Desktop can start the server themselves. This is the other free way to use it: no hosting, no Cloudflare account and none of its limits. Only this computer can use it.

You need:

- [Node.js](https://nodejs.org) 22.19 or later, and [Git](https://git-scm.com)
- [a Trello key and token](trello-access.md)

## 1. Build the server

Type the commands of this page in a terminal: Terminal on macOS and Linux, Command Prompt on Windows.

```sh
git clone https://github.com/mouwaficbdr/trello-extras.git
cd trello-extras
npm ci
npm run build:stdio
```

The next step needs the full path of `dist/stdio.js`. This command, in the same folder, shows it:

```sh
node -p "require('node:path').resolve('dist/stdio.js')"
```

## 2. Add it to your client

### Claude Code

```sh
claude mcp add --scope user --env TRELLO_API_KEY=YOUR_KEY --env TRELLO_TOKEN=YOUR_TOKEN --transport stdio trello-extras -- node /full/path/to/trello-extras/dist/stdio.js
```

### Claude Desktop

In the settings of the application, open **Developer** and select **Edit Config**. This shows the configuration file, and creates it if needed:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- Linux: `~/.config/Claude/claude_desktop_config.json`

Add the server, next to those already there:

```json
{
  "mcpServers": {
    "trello-extras": {
      "command": "node",
      "args": ["/full/path/to/trello-extras/dist/stdio.js"],
      "env": {
        "TRELLO_API_KEY": "YOUR_KEY",
        "TRELLO_TOKEN": "YOUR_TOKEN"
      }
    }
  }
}
```

On Windows, write each `\` of the path as `\\`. Then quit Claude Desktop completely and open it again.

Both clients keep the key and the token in a plain text file in your user folder. Do not share that file. With Claude Code, the command also stays in the history of your terminal.

## 3. Try it

Ask: "Put me on the card" followed by the address of one of your cards.

Keep the official Trello connector too. It searches, creates and edits; this server adds the rest.

## Allow deletions

The server cannot delete anything for good unless you allow it. [Read what this opens](../README.md#deletions) first.

- **Claude Code.** Run `claude mcp remove trello-extras`, then add the server again with `--env ALLOW_DELETES=true` next to the two other `--env` options.
- **Claude Desktop.** Add `"ALLOW_DELETES": "true"` to `env` in the configuration file, then quit Claude Desktop completely and open it again.

Let your client ask you before each call of `delete_item`, and read the name in the call before you accept it. To turn deletions off again, take the setting out in the same way.

## Maintain it

**Update.** In the `trello-extras` folder, run `git pull`, `npm ci` and `npm run build:stdio`, then restart your client and start a new conversation or session.

**Remove it.** Run `claude mcp remove trello-extras`, or take it out of the configuration file. Then [revoke the token](trello-access.md#revoke-access).
