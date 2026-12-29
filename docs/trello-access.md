# Get a Trello key and token

The server acts on Trello as you. It needs an API key, which identifies the app, and a token, which gives access to your account.

**Anyone who has the token can do in your Trello what its scopes allow. Do not share it, and do not put it in a file that you publish.**

If Trello is not in English, its buttons have other names than on this page. Go by where they are.

## 1. Create an API key

1. Open <https://trello.com/apps/admin> and sign in. The first time, Trello asks you to accept an agreement. Ignore the banner about OAuth 2.0.
2. Select **New**, next to the title of the list of your apps.
3. In the form, first choose that the app does **not** use Power-Up capabilities. The other choice is selected in advance, and you cannot change it later. The field for a connector URL then disappears.
4. Fill in the rest: `trello-extras` as the name, one of your workspaces, your email address (twice, the second time as the support contact) and your name as the author. The workspace only says who manages the app: the server will work in all your workspaces.
5. Select **Create**. Trello may open a page about OAuth 2.0 that shows an error in red. Leave it as it is.
6. In the menu on the left, under authorization, open **Trello Auth**. Follow the link that generates an API key, confirm, and copy the key.

The same page shows a secret, a link to create a token and a field for allowed origins. Do not use them: the next step creates the token with the right scopes.

## 2. Create a token

Put your key at the end of this address, and open it in your browser:

```text
https://trello.com/1/authorize?response_type=token&name=trello-extras&scope=read,write&expiration=never&key=YOUR_API_KEY
```

The page names `trello-extras` and lists what the token will allow, in all your workspaces and boards. Read it, scroll down, accept, and copy the token that the next page shows.

You can change two parts of the address:

- **`scope`**. `read,write` is enough for every tool except `mark_notifications_read`, which needs `read,write,account`. The `account` scope also lets the token read your email address and change your profile, so only add it if you want that tool.
- **`expiration`**. `never` lasts until you revoke the token. With `30days`, you have to create a new one every month.

## Revoke access

1. Open the settings of your Trello account. The address looks like `https://trello.com/u/YOUR_USERNAME/account`.
2. Under **Applications**, find `trello-extras`, or the name that you gave to the app, and select **Revoke**.

The token stops working. To use the server again, create a new token and replace the old one where you saved it.

Trello documents all of this in its [authorization guide](https://developer.atlassian.com/cloud/trello/guides/rest-api/authorization/).
