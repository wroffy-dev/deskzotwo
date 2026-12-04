@AGENTS.md

## Owner's decisions and notes

Read these before working on deployment, hosting, regions or the platform console:

- **The admin console is its own app now**, built and deployed (Dec 2026):
  - It lives in [wroffy-dev/deskzotwo-admin](https://github.com/wroffy-dev/deskzotwo-admin), on its own VM and domain, with its own database (staff, sessions, its audit log).
  - It never opens a CRM database. Everything goes through this repository's internal API, signed and over the private network (`docs/internal-api.md`, `src/lib/internal-api/ops.ts`).
  - Its pages are copied from this repository's console by its `scripts/sync-from-crm.mjs`. A new console action or loader must be listed in `ops.ts` and in the admin repo's `crm-sync.json`, then synced. Its `docs/architecture.md` has the details.
  - `DESKZO_CONSOLE=off` switches off the old console on `admin.<domain>` here. Ticks and payment webhooks keep working.
  - Deploy: `deploy/split/` and `docs/deploy-split.md`. Servers are deployed from the admin app's Servers page, through its agent.
- `docs/notes/admin-console-split.md`: the owner's decisions of 27 Nov 2026, and the reasons behind them.
  - **Still in force:** stay India-only for now.
  - **Still in force:** the review of the five-region plan (`multi-region-plan.webp`), whose verdict is to phase it in, not launch all five regions at once.
  - **Superseded:** its "planned code changes" (`PLATFORM_CONSOLE_HOST`, `DESKZO_SERVES`, `crm_app` grants, controlling the CRM through the database). The split was built with the internal API and `DESKZO_CONSOLE` instead, so those names are not in the code.
- `docs/notes/deskzo-inbox-product-plan.md`: a draft, nothing decided, on selling the customer inbox as its own product.
