# NOTE — Notion-like notes & research (continuation)
Requirements: NOTE-01…16, BR-N1…N4, AI-11 (service side), D-06, D-07. Owns: `src/server/notes/**`, `src/modules/notes/**`,
`src/app/(app)/notes/**`, `src/app/api/notes/**`, `src/app/api/files/**`, `src/domain/markdown.ts`.
Reference implementation (read-only, do NOT modify): `/hdd1tb/planner-system/planner-system` — editor in
`src/components/editor/*` (EditorClient, PageEditor in JSON-autosave mode, schema, slash-menu, formatting-toolbar, side-menu,
UploadOnlyFilePanel, useAutosave, SaveStatus, editor-theme.css, blocks/attachment, blocks/subpage, inline/mention), helpers in
`src/lib/{schemas/page-content,editor/*,pages/*,tree/*,mcp/markdown}.ts`, page UI `src/components/pages/*`, `src/components/tree/SortableTree.tsx`.
Drop collab/Yjs, leases, multi-user, projects, tasks, databases, Excalidraw, equations, covers.
State: server contract, markdown domain, ~49 module files exist; only `src/app/(app)/notes/page.tsx` exists as a route.
Scope: two-pane workspace (tree panel: favorites, recent, DnD tree, new page, search, links to ideas + trash; page: breadcrumb,
icon + title, type chip, entity-link chips, editor, save status; phone: tree as drawer). Routes `/notes/[id]`, `/notes/ideas`
(board NEW→RESEARCHING→READY→ACTED/DROPPED with conviction + symbols, table on phones), `/notes/search` (+ Ctrl/⌘+K), `/notes/trash`.
NOTE-01 tree, 02 editor (Thai slash menu/toolbar, Markdown paste), 03 autosave + version conflict, 04 types + Thai templates,
05 entity links + `RelatedNotes` slot (server component, "สร้างโน้ต" pre-linked), 06 ideas, 10 search, 11 favorites/recent,
12 trash with batch restore, 13 Markdown export/import, 15 `@` mentions (pages + instruments), 16 mobile.
Contract `src/server/notes/index.ts` must work outside a request (explicit userId). Files API (BR-N2). Slot `@/modules/notes/DashboardCard`.
Seed `scripts/seed/notes.ts` (ideas in several stages, NVDA thesis page, journal entry, "วิธีใช้สมุดโน้ต").
Tests: markdown round-trip, content validation, tree ops (unit); contract functions incl. version conflict + search (integration);
one Playwright script that types into the editor and proves content persists after reload.
