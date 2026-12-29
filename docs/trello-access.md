# Get a Trello key and token

The server acts on Trello as you. It needs an API key, which identifies the app, and a token, which gives access to your account.

**Anyone who has the token can do in your Trello what its scopes allow. Do not share it, and do not put it in a file that you publish.**

## 1. Create an API key

1. Open <https://trello.com/apps/admin> and sign in. The first time, Trello asks you to accept an agreement.
2. Select **New** and fill in the form: `trello-extras` as the name, one of your workspaces, your email address (twice, the second time as the support contact) and your name as the author. If it asks whether the app uses Power-Up capabilities, answer no: no connector URL is needed.
3. Select **Create**.
4. In the **Trello Auth** tab, select **Generate a new API Key**, and copy the key.

The same tab shows a secret. This server does not use it.

## 2. Create a token

Put your key at the end of this address, and open it in your browser:

```text
https://trello.com/1/authorize?response_type=token&name=trello-extras&scope=read,write&expiration=never&key=YOUR_API_KEY
```

Check what the page asks for, accept, and copy the token that it shows.

You can change two parts of the address:

- **`scope`**. `read,write` is enough for every tool except `mark_notifications_read`, which needs `read,write,account`. The `account` scope also lets the token read your email address and change your profile, so only add it if you want that tool.
- **`expiration`**. `never` lasts until you revoke the token. With `30days`, you have to create a new one every month.

## Revoke access

1. Open the settings of your Trello account. The address looks like `https://trello.com/u/YOUR_USERNAME/account`.
2. Under **Applications**, find `trello-extras`, or the name that you gave to the app, and select **Revoke**.

The token stops working. To use the server again, create a new token and replace the old one where you saved it.

Trello documents all of this in its [authorization guide](https://developer.atlassian.com/cloud/trello/guides/rest-api/authorization/).
