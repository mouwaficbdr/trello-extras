# Security

## Report a vulnerability

Use [private vulnerability reporting](https://github.com/mouwaficbdr/trello-extras/security/advisories/new). Please do not open a public issue.

## How credentials are handled

- You run your own copy. The author of this project receives nothing: no credentials, no Trello data, no usage statistics.
- On Cloudflare, Cloudflare stores the Trello key, the token and the access key encrypted, and runs the server, so your Trello data passes through it. On your computer, the key and the token stay in the settings of your client.
- Your client, such as Claude, keeps the access key and reads everything that the tools return.
- The Trello key and token are only sent to `api.trello.com`, in a header and never in an address.
- On Cloudflare, every request to `/mcp` needs your access key, in a header. The server refuses to run if that key is missing or shorter than 32 characters.
- Error messages and logs do not contain credentials.

## What to know before you use it

- The server acts with your Trello account, within the scopes of the token. Whoever has the access key can do the same.
- Cards, comments, names and attached files are written by other people, and a client reads them. Someone could write a text that tries to make the client act. Read what your client is about to do before you accept it.
- If a credential leaks, [revoke the token](docs/trello-access.md#revoke-access) and [change the access key](docs/cloudflare.md#maintain-it).
