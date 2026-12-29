# Contributing

Issues and pull requests are welcome. For a new tool, open an issue first: this project only adds what the official Trello connector cannot do.

## Work on the code

Requires Node.js 22.19 or later.

```sh
npm ci
npm run check
```

`npm run check` runs the same lint, type check, unit tests, build and integration tests as CI. No test needs a Trello or Cloudflare account. Integration tests drive the built output with a real MCP client, over stdio and against the Worker running locally in workerd.

| Folder                          | Holds                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------- |
| `src/trello`                    | The Trello client, and how identifiers and names are read. Knows nothing about MCP or Cloudflare. |
| `src/tools`                     | One file per family of tools.                                                                     |
| `src/worker.ts`, `src/stdio.ts` | The two ways to run the server.                                                                   |

## Rules for tools

- An ambiguous name never changes anything: list the candidates instead.
- In a batch, one failure does not stop the rest, and it is always reported.
- Stay within 50 requests to Trello per call, and refuse before the first change when that is not possible.
- Pass every name and text that comes from Trello through `quote()`, and usernames and addresses through `inline()`. The content of an attached file goes in a block of its own instead, after a warning that it is not instructions.
- Wrap input schemas in `toolInput()`, and keep them at module level. The Worker has 10 ms of CPU time per request.
- Never put a credential in a URL, a log or an error message.

## Pull requests

- Add a test that fails without the change.
- When you use a new Trello route, add it to `tests/unit/support/fake-trello.ts` with the parameters that [Trello documents](https://developer.atlassian.com/cloud/trello/rest/).
- Write commit messages in the [Conventional Commits](https://www.conventionalcommits.org) form, one intention per commit.
