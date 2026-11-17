# Align project instructions

Read [PRODUCT_SPEC.md](PRODUCT_SPEC.md) for requirements and [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) for the roadmap. Scope changes to the stage the user authorized. Stage 1 is awaiting approval. Start Stage 2A after the user authorizes it.

## Architecture

- Keep the web entry point and account/workspace state in `src/main.tsx` and `src/App.tsx`. Put React screens, the shell, and reusable view components in `src/components`.
- Keep record types and pure calculations in `src/lib/model.ts`. Pass dates and timezones into shared calculations. Keep DOM, Vite environment configuration, and browser storage at the web boundary so domain code can be reused on iOS and Android.
- Keep Supabase operations in `src/lib/supabase.ts`. Use PostgreSQL as the source of truth for account data, and route writes through the data layer. Use shared state to reflect saved changes across views.
- Maintain a separate labeled demo through `src/lib/demo.ts`. Browser demo records and browser-only preferences stay separate from real accounts.
- Keep migrations in `supabase/migrations`. Make schema changes with additive versioned migrations once an earlier migration has been applied. Enable row-level security on personal data and use owner-scoped foreign keys to enforce account boundaries.
- Use the HTTPS project URL and publishable key in clients. Reserve HTTP for loopback development. Keep privileged backend keys and AI provider credentials server-side. Use authenticated access for personal records.
- Treat rejected or absent backend configuration as demo availability. Keep production sessions and database writes separate from demo data. Commit only empty configuration placeholders in `.env.example` and keep actual environment values in ignored local files.
- Plan for native clients to use the same account IDs and backend contracts. Keep platform-specific session storage, links, notifications, and lifecycle behavior in the platform clients. Add native integrations when Stage 6 is authorized.

## Design system

- Use React, TypeScript, Vite, Tailwind utilities, shared CSS variables in `src/styles.css`, and Lucide icons.
- Use indigo `#6366F1`, lavender `#818CF8`, light background `#F8FAFC`, dark background `#0F172A`, and success `#10B981`. Use Inter or the existing system sans-serif fallback. Keep card radii, borders, shadows, spacing, and status colors consistent.
- Preserve the Today, Plan, Goals, Wellness, and AI hierarchy, desktop sidebar, mobile bottom navigation, and global quick add, search, notifications, and account access.
- Provide accessible names, visible keyboard focus, readable contrast, and reduced-motion behavior. Test light, dark, and device appearance modes at phone, tablet, and desktop widths.

## Coding and data conventions

- Use React function components and strict TypeScript. Reuse existing model types, helpers, and design components. Keep UI state local and shared saved records in workspace state. Show useful loading, empty, and failure states.
- Store local calendar dates separately from timezone-aware timestamps. Use IANA timezone identifiers for schedule calculations. Test around midnight and daylight saving transitions when changing scheduling.
- Keep routine definitions and templates separate from occurrences and step logs. Use uniqueness or idempotent writes for daily records, shared habit completion, and retries.
- Calculate analytics from completion records. Keep goal outcome completion distinct from milestone preparation. Reset mode changes visibility while preserving tasks.
- Keep AI proposals structured and editable. Apply changes only after explicit user approval. Label demonstration output.
- Run `npm.cmd run build` on Windows for strict type checks and the production build. Run available feature checks and lint without changing tooling solely for a review. Verify changes through the normal app entry point. When changing database access, verify same-account success and cross-account denial. Distinguish local database checks and simulated authentication from verification against a live Supabase project. Update setup instructions when configuration changes.
