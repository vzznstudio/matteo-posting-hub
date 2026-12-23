# The system manager

A Claude Code chat on the VPS that Matteo talks to from the Claude app. It has no page in the panel. It looks and acts through
`hub.mjs`, which calls `/api/manager` with a key of its own.

- What it can see and do: `src/lib/managerRules.ts` (the lists), `managerSee.ts`, `managerDo.ts`. Anything else is refused and logged.
- The key: `MANAGER_TOKEN` on the hub, or else one derived from the runner token (`src/lib/managerAuth.ts`). It opens no other route.
- Its folder on the server: `CLAUDE.md`, `.claude/`, `.env` (`HUB_URL`, `MANAGER_TOKEN`), `bin/hub` (this `hub.mjs`) and `work/`.
  Only `work/` is writable. `CLAUDE.md` holds account details and `.env` the key, so neither is in this public repository.
- Setting it up on the server: `manager/setup/README.md`.

A new action goes in `managerRules.ts` and `managerDo.ts`, in `hub.mjs`, and in the manager's `CLAUDE.md`.
