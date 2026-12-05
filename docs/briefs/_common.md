# Common instructions for every module agent (continuation run)

You are continuing a module of **Portracker** (`/hdd1tb/portracker`) that a previous agent started and could not finish
(it was cut off by a usage limit). A lot of code already exists for your module — **inspect it first** (your owned paths,
`git log --stat -3`, `git diff HEAD --stat`), keep what is good, fix what is broken, and fill the gaps. Do not rewrite
working code for style reasons.

Binding reading: `CLAUDE.md` (rules, commands, UI style, "Working in parallel"), `docs/PLAN.md` (your owned paths and
the cross-module contracts), the `requirements.md` sections named in your brief.

Environment: Postgres and ONE shared dev server (http://localhost:3210, HMR) are running — never start another
`next dev`, never run `next build`, never kill the server (if it is down: `scripts/dev/ensure-dev.sh`). Other agents
edit other paths at the same time: only fix errors in files you own. Do not `git commit` / stash / checkout — the lead
commits. Demo login and screenshot tool: see CLAUDE.md (`node scripts/dev/shot.mjs /route [--mobile] [--dark] [--full] [--click sel]`).

Be economical with tokens: read files in targeted slices, avoid dumping large outputs, do not re-screenshot needlessly.

Definition of done (per docs/PLAN.md): features work end to end in Thai (+English strings), desktop and 390 px phone,
light and dark — verified by screenshots you actually look at; pure logic unit-tested, services integration-tested,
§13 acceptance criteria touching your module have tests named with the FR id; `npx tsc --noEmit` clean and
`npx eslint <your paths> --max-warnings 0` clean for your files; rule evaluator + demo seed where relevant.

Final report (concise, ≤ 40 lines): status per FR id (done / partial / skipped + why), schema or contract changes,
new dependencies, anything the lead must wire, known issues.
