<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## UI revisions

Before changing any screen, sheet or pop-up, follow `docs/ui/README.md`: look at the screenshot inventory (`docs/ui/inventory/`, taken while building, made-up data only), make before-and-after mockups showing every option, and get approval before writing code. Actions that reach the server follow `docs/ui/actions.md`.

## Mockups start from the screenshots

Screenshot inventory first. Before creating or changing any mockup of an existing screen, open its live screenshots in `docs/ui/inventory/` (made-up data only; recapture if missing or stale). Rebuild from the screenshot with the real app shell, tokens and components, and include every detail visible in the live screen (nav items, headers, cards, rows, buttons, notes, states). Never skip or simplify a component. Compare the mockup to the screenshot side by side and list any differences before showing it.
