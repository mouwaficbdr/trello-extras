# Run it on Cloudflare Workers

Your copy of the server gets its own address, which Claude can reach from any device. It is designed for the free plan of Cloudflare Workers, within [its limits](#limits-of-the-free-plan). If you only use Claude on one computer, you can also [run it there](local.md), without Cloudflare.

You need:

- [Node.js](https://nodejs.org) 22.19 or later, and [Git](https://git-scm.com)
- a [Cloudflare account](https://dash.cloudflare.com/sign-up), on the free plan. Confirm your email address before you start: Cloudflare refuses to deploy until you do
- [a Trello key and token](trello-access.md)

## 1. Deploy the server

Type the commands of this page in a terminal: Terminal on macOS and Linux, Command Prompt on Windows.

If this computer already uses another Cloudflare account, [replace the login command](#if-this-computer-already-uses-another-cloudflare-account), so that you do not lose that connection.

```sh
git clone https://github.com/mouwaficbdr/trello-extras.git
cd trello-extras
npm ci
npx wrangler login
npx wrangler deploy
```

Stay in the `trello-extras` folder for all the `npx wrangler` commands that follow: they do not work elsewhere. If you open a new terminal, go back to it with `cd`.

`npx wrangler login` opens your browser to connect your Cloudflare account. Check the email address on the page before you authorize it. If Wrangler recommends another tool named `cf`, ignore it: this guide does not need it.

On a new account, the last command asks you to choose a `workers.dev` subdomain. All your Workers will share it, so choose a name that you want to keep. Type the name alone, without `.workers.dev`.

The command then shows the address of your server, such as `https://trello-extras.YOUR_SUBDOMAIN.workers.dev`. Keep it for step 3. With a new subdomain, the browser may show a security error for a few minutes: wait, then reload the page.

At this point the server is online, but its tools do not work yet, because it has no credentials.

### If this computer already uses another Cloudflare account

`npx wrangler login` replaces the connection that is there. To keep it, run these two commands in the `trello-extras` folder instead. They connect your account under a name, here `personal`, and use it in this folder only. Cloudflare still marks them as experimental:

```sh
npx wrangler auth create personal
npx wrangler auth activate personal
```

Then `npx wrangler whoami` has to show the right account before you run `npx wrangler deploy`.

## 2. Add the credentials

The access key protects your server: only those who have it can use it. Create one:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Save it in your password manager. Then run the three commands below **one at a time**. Each one asks for a value: paste it, press Enter, and wait for the end before you run the next one. Only asterisks appear while you paste.

The access key that you just created:

```sh
npx wrangler secret put MCP_ACCESS_KEY
```

The API key of Trello:

```sh
npx wrangler secret put TRELLO_API_KEY
```

The token of Trello:

```sh
npx wrangler secret put TRELLO_TOKEN
```

Cloudflare stores them encrypted, and they take effect at once.

To check that the server is online, open its address followed by `/health`. It answers `{"status":"ok"}`. This does not check the credentials.

## 3. Add it to Claude

1. Open the [connectors page](https://claude.ai/customize/connectors), select **Add**, then **Add custom connector**.
2. Enter the address of your server followed by `/mcp`, such as `https://trello-extras.YOUR_SUBDOMAIN.workers.dev/mcp`, and continue.
3. As the sign-in method, keep or choose **API key**, sent as **Authorization: Bearer**.
4. In the **API key** field, paste your access key alone, the one that you saved as `MCP_ACCESS_KEY`. It is **not** the API key of Trello.
5. Select **Add**. If the connector then shows **Connect**, select it. Its page lists 18 tools, or 19 if you [allow deletions](#allow-deletions).

If the dialog does not offer **API key**, choose **No sign-in**, open **Request headers** (it may be under **Advanced**), and add the header `x-api-key` with your access key as its value.

The connector belongs to your Claude account, so it also works in the desktop and mobile apps. On the free plan of Claude, you can have one custom connector. On Team and Enterprise plans, an owner adds it for the organization: everyone who uses it then acts with **your** Trello account, so do not share it this way unless that is what you want.

Keep the official Trello connector too. It searches, creates and edits; this server adds the rest.

Try it: "Put me on the card" followed by the address of one of your cards.

### In Claude Code

```sh
claude mcp add --scope user --transport http trello-extras https://trello-extras.YOUR_SUBDOMAIN.workers.dev/mcp --header "Authorization: Bearer YOUR_ACCESS_KEY"
```

Claude Code keeps the access key in a plain text file in your user folder, and your terminal may keep it in its history. Do not share either.

## Allow deletions

The server cannot delete anything for good unless you allow it. [Read what this opens](../README.md#deletions) first, then run this command and enter `true`, in lowercase:

```sh
npx wrangler secret put ALLOW_DELETES
```

It is not a secret, but saving it this way keeps it when you update the server. Then [refresh the list of tools](#refresh-the-list-of-tools) so that Claude sees the `delete_item` tool.

Let your client ask you before each call of `delete_item`, and read the name in the call before you accept it. To turn deletions off again, run `npx wrangler secret delete ALLOW_DELETES`. The server then refuses them at once, even if Claude still lists the tool.

## Limits of the free plan

| Limit                          | What happens beyond it                                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 100,000 requests per day       | The server answers with error 1027 until midnight UTC.                                                                                                                   |
| 10 ms of CPU time per request  | Cloudflare may stop the request with error 1102.                                                                                                                         |
| 50 requests to Trello per call | The tool asks for fewer items before changing anything. If Trello slows the server down during a call, the call can stop midway: the answer then says what was not done. |

The server does go over the 10 ms at times, probably mostly on the first request after a quiet period and with large images. Cloudflare says that it tolerates this when it is infrequent, without giving a figure. During a day of tests on the free plan, in December 2026, one request in ten took 18 ms or more, and Cloudflare stopped none of the 144. The start of the server has been made lighter since. If you see error 1102, try again. If it keeps happening, please [open an issue](https://github.com/mouwaficbdr/trello-extras/issues), and [run the server on your computer](local.md), where this limit does not exist.

These are Cloudflare's [limits](https://developers.cloudflare.com/workers/platform/limits/) in December 2026.

## Maintain it

**Update.** In the `trello-extras` folder:

```sh
git pull
npm ci
npx wrangler deploy
```

The credentials are kept. Then [refresh the list of tools](#refresh-the-list-of-tools).

**Change the access key.** Run `npx wrangler secret put MCP_ACCESS_KEY` with a new key. Then remove the connector from Claude and add it again, because Claude cannot edit the key of an existing connector.

**Change the Trello token.** Run `npx wrangler secret put TRELLO_TOKEN` with the new token.

**See what went wrong.** Run `npx wrangler tail`, then try again in Claude.

**Remove everything.** Run `npx wrangler delete`, remove the connector from Claude, and [revoke the token](trello-access.md#revoke-access).

### Refresh the list of tools

Claude keeps the list of tools and their descriptions, and may not notice that the server changed. After an update, or when you allow deletions or turn them off:

1. Open the [connectors page](https://claude.ai/customize/connectors) and select the connector.
2. Open the **...** menu at the top of its page, and refresh the list of tools.
3. Start a new conversation.

In Claude Code, start a new session: one that you resume keeps the old list. If you added the server with `claude mcp add`, this is all you need.

## If it does not work

| You see                               | Do this                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| "This server is not configured" (503) | A credential is missing or not valid. `npx wrangler tail` says which one.                                                 |
| "Missing or wrong access key" (401)   | Remove the connector and add it again with the access key.                                                                |
| "Trello rejected the API key"         | Copy the key again, then run `npx wrangler secret put TRELLO_API_KEY`.                                                    |
| "Trello rejected the token"           | Create a new token, then run `npx wrangler secret put TRELLO_TOKEN`.                                                      |
| "Trello refused access"               | Your account may lack the permission, or the token may lack a scope. See [the scopes](trello-access.md#2-create-a-token). |
