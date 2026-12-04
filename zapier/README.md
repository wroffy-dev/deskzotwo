# Deskzo for Zapier

Connects a Deskzo workspace to Zapier. Built on [Zapier's Platform CLI](https://docs.zapier.com/platform/build-cli/overview) (`zapier-platform-core`). It is a separate package, with its own dependencies, tests and release steps. Nothing in the Deskzo app imports it.

Nothing here has been pushed to Zapier yet. The [Publishing](#publishing) section has the steps.

## What it does

**Instant triggers.** Each one uses Deskzo's REST hooks, so a Zap runs as soon as the event happens. Zapier doesn't poll for them.

| Trigger | Deskzo event | Scope the key needs |
| --- | --- | --- |
| New Lead | `lead.created` | `leads:read` |
| Lead Stage Changed | `lead.stage_changed` (includes `from` and `to`) | `leads:read` |
| Lead Won | `lead.won` | `leads:read` |
| New Contact | `contact.created` | `contacts:read` |
| New Company | `company.created` | `companies:read` |
| New Ticket | `ticket.created` | `tickets:read` |
| Invoice Paid | `invoice.paid` | `invoices:read` |

**Actions:** Create Lead, Create Contact, Create Task, Create Ticket, Update Lead. Update Lead changes the fields you fill in, and can also move the lead to a stage or status.

**Searches:** Find Contact by email or phone. Find Company by a contact's email or phone, or by the company's name. Emails must match exactly, ignoring case. Phones match on their last ten digits, so `+91 98765 43210` and `09876543210` count as the same number.

## Connecting

To connect, the person enters two things:

- **Deskzo address**: the address they sign in at, such as `https://acme.deskzo.com`. Deskzo is always called over https, even if the address is typed with `http://`.
- **API key**: created in Deskzo under **Settings › Developers & API** by someone allowed to use the API. The key acts as that person and can only see what they can see. It is also limited to the scopes it was given (see the table above, plus `leads:write`, `contacts:write`, `tasks:write` and `tickets:write` for the actions).

Zapier tests the connection with `GET /api/v1/me`.

## How the instant triggers work

All of this is on Deskzo's side, in `src/lib/api/hooks/` in the Deskzo repository:

1. **Turning a Zap on** calls `POST /api/v1/hooks` with `{ event, target_url }`. Deskzo answers with the hook's `id` and a signing `secret`, and Zapier stores both for that Zap.
2. **When the event happens**, Deskzo sends the record to `target_url`. The record has the same shape the API's `GET` returns for it, and only includes what the key's person may see. The post is signed:
   - `X-Deskzo-Timestamp`: Unix seconds
   - `X-Deskzo-Signature`: hex HMAC-SHA256 of `"<timestamp>.<body>"`, using the hook's secret

   The trigger checks the signature and drops any post that doesn't match (`lib/hooks.js`).
3. **If a post fails**, Deskzo retries after 1, 5, 30, 120 and 480 minutes, then gives up. If every post has been failing for six hours, it stops the hook. A `410 Gone` reply (Zapier's answer for a Zap that's turned off) stops the hook straight away.
4. **Turning the Zap off** calls `DELETE /api/v1/hooks/{id}`. If the hook is already gone, that counts as success.
5. **Samples in the Zap editor** come from `GET /api/v1/events?event=…`. It returns the latest events of that kind, in the same shape and with the same ids as the posts.

Each item a trigger hands to Zapier is the record's fields, plus:

- `id`: the event's id. A lead that changes stage twice produces two events.
- `record_id`: the record's id.
- `event`
- `occurred_at`
- `from` and `to`: for stage changes and wins only.

To see or revoke subscriptions, go to **Settings › Developers & API** in Deskzo. **Settings › Integrations › Zapier** switches all of them off together. While it's off, nothing is posted and no new subscriptions are accepted.

## Developing

```sh
cd zapier
npm install
npm test
```

The tests (`test/app.test.js`) mock every HTTP call with [nock](https://github.com/nock/nock) and block all real network access. Nothing is sent to Deskzo or Zapier. They check that the app validates against Zapier's schema, and they cover authentication, subscribing and unsubscribing, signature checks, samples, every action and every search.

The value lists in `lib/choices.js` (lead sources, statuses, designations, priorities, ticket types) copy Deskzo's own. Running `npm run check:zapier` in the Deskzo repository checks that every value is still one Deskzo accepts.

## Publishing

None of these steps have been done yet. They need a Zapier account, and should be run by whoever owns the integration.

```sh
npm install -g zapier-platform-cli
cd zapier
zapier login
zapier register "Deskzo"   # once: creates the integration and writes .zapierapprc (commit it)
zapier validate
zapier push                # uploads this version as a private integration
```

After that:

- Test it in the Zap editor with a real workspace and a key that has the scopes you need. Then invite teammates with `zapier users:add` or from the developer platform.
- For each new version, bump `version` in `package.json`, run `zapier push` again, and move existing users across with `zapier migrate`.
- Listing it publicly in Zapier's app directory requires Zapier's review. Start that from the developer platform once the integration has been tested with real users.
