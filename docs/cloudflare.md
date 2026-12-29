# Run it on Cloudflare Workers

Your copy of the server gets its own address, which Claude can reach from any device. It is designed for the free plan of Cloudflare Workers, within [its limits](#limits-of-the-free-plan). If you only use Claude on one computer, you can also [run it there](local.md), without Cloudflare.

You need:

- [Node.js](https://nodejs.org) 22.19 or later, and [Git](https://git-scm.com)
- a [Cloudflare account](https://dash.cloudflare.com/sign-up), on the free plan. Confirm your email address before you start: Cloudflare refuses to deploy until you do
- [a Trello key and token](trello-access.md)

## 1. Deploy the server

Type the commands of this page in a terminal: Terminal on macOS and Linux, Command Prompt on Windows.

```sh
git clone https://github.com/mouwaficbdr/trello-extras.git
cd trello-extras
npm ci
npx wrangler login
npx wrangler deploy
```

Stay in the `trello-extras` folder for all the `npx wrangler` commands that follow: they do not work elsewhere. If you open a new terminal, go back to it with `cd`.

`npx wrangler login` opens your browser to connect your Cloudflare account. If you have several accounts, check which one is used with `npx wrangler whoami`.

On a new account, the last command asks you to choose a `workers.dev` subdomain. It then shows the address of your server, such as `https://trello-extras.YOUR_SUBDOMAIN.workers.dev`. Keep it for step 3.

At this point the server is online, but its tools do not work yet, because it has no credentials.

## 2. Add the credentials

The access key protects your server: only those who have it can use it. Create one:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Save it in your password manager. Then run these commands. Each one asks for a value, which is not shown while you paste it:

```sh
npx wrangler secret put MCP_ACCESS_KEY
npx wrangler secret put TRELLO_API_KEY
npx wrangler secret put TRELLO_TOKEN
```

Cloudflare stores them encrypted, and they take effect at once.

To check that the server is online, open its address followed by `/health`. It answers `{"status":"ok"}`. This does not check the credentials.

## 3. Add it to Claude

1. Open the [connectors page](https://claude.ai/customize/connectors), select **Add**, then **Add custom connector**.
2. Enter the address of your server followed by `/mcp`, such as `https://trello-extras.YOUR_SUBDOMAIN.workers.dev/mcp`, and continue.
3. As the sign-in method, choose **API key**, even if Claude has marked another one as **Detected**. Send it as **Authorization: Bearer**, and paste your access key alone.
4. Select **Add**. If the connector then shows **Connect**, select it.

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

It is not a secret, but saving it this way keeps it when you update the server. If Claude does not see the `delete_item` tool, remove the connector and add it again.

Let your client ask you before each call of `delete_item`, and read the name in the call before you accept it. To turn deletions off again, run `npx wrangler secret delete ALLOW_DELETES`.

## Limits of the free plan

| Limit                          | What happens beyond it                                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 100,000 requests per day       | The server answers with error 1027 until midnight UTC.                                                                                                                   |
| 10 ms of CPU time per request  | Cloudflare may stop the request with error 1102.                                                                                                                         |
| 50 requests to Trello per call | The tool asks for fewer items before changing anything. If Trello slows the server down during a call, the call can stop midway: the answer then says what was not done. |

The CPU time has only been measured on a computer so far, not on Cloudflare. There, the first request after a quiet period sometimes took more than 10 ms, and the next ones much less. Cloudflare says that it tolerates a Worker that goes over the limit infrequently, without giving a figure. If you see error 1102, try again. If it keeps happening, please [open an issue](https://github.com/mouwaficbdr/trello-extras/issues), and [run the server on your computer](local.md), where this limit does not exist.

These are Cloudflare's [limits](https://developers.cloudflare.com/workers/platform/limits/) in December 2026.

## Maintain it

**Update.** In the `trello-extras` folder:

```sh
git pull
npm ci
npx wrangler deploy
```

The credentials are kept.

**Change the access key.** Run `npx wrangler secret put MCP_ACCESS_KEY` with a new key. Then remove the connector from Claude and add it again, because Claude cannot edit the key of an existing connector.

**Change the Trello token.** Run `npx wrangler secret put TRELLO_TOKEN` with the new token.

**See what went wrong.** Run `npx wrangler tail`, then try again in Claude.

**Remove everything.** Run `npx wrangler delete`, remove the connector from Claude, and [revoke the token](trello-access.md#revoke-access).

## If it does not work

| You see                               | Do this                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| "This server is not configured" (503) | A credential is missing or not valid. `npx wrangler tail` says which one.                                                 |
| "Missing or wrong access key" (401)   | Remove the connector and add it again with the access key.                                                                |
| "Trello rejected the API key"         | Copy the key again, then run `npx wrangler secret put TRELLO_API_KEY`.                                                    |
| "Trello rejected the token"           | Create a new token, then run `npx wrangler secret put TRELLO_TOKEN`.                                                      |
| "Trello refused access"               | Your account may lack the permission, or the token may lack a scope. See [the scopes](trello-access.md#2-create-a-token). |
