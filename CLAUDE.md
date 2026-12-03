@AGENTS.md

## Owner's decisions and notes

Read these before working on deployment, hosting, regions or the platform console:

- `docs/notes/admin-console-split.md`: decisions of 27 Nov 2026.
  - Stay India-only for now.
  - Move the admin console to its own VM and domain, with its own control database, while it keeps controlling the CRM through the database as today.
  - The planned code changes are listed there and not yet done: `PLATFORM_CONSOLE_HOST`, `DESKZO_SERVES`, `deploy/split/`, the `crm_app` grants and `docs/deploy-split.md`.
  - It also has the review of the five-region plan (`multi-region-plan.webp`), whose verdict is to phase it in, not launch all five regions at once.
