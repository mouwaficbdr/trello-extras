# trello-extras

An MCP server that adds what the official Trello connector cannot do yet, starting with assigning people to cards.

Work in progress. Not affiliated with Atlassian or Trello.

## Development

Requires Node.js 22.19 or later.

```sh
npm ci
npm run check
```

`npm run check` runs the same lint, type check, unit tests, build and integration tests as CI. Integration tests drive the built output with a real MCP client, over stdio and against the Worker running locally in workerd.
