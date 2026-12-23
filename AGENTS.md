<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
Project:
- Next.js App Router
- TypeScript
- Tailwind
- Prisma
- Server Actions

Rules:
- Don't use any
- Prefer Server Components
- Don't add comments
- Follow existing architecture
- Don't change the database schema from this project: don't edit `prisma/schema.prisma` manually, create or modify migrations, run Prisma migrations, or use `prisma db push`. Database schema changes are made in the main BlackBerry Shop project and synchronized here only with `prisma db pull`.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
