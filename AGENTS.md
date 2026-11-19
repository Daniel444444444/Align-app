# Align project instructions

Read [PRODUCT_SPEC.md](PRODUCT_SPEC.md) for requirements and [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) for the roadmap. The user's Stage 2C covers the calendar and task time blocking. Stage 2D needs explicit authorization.

## Architecture

- Keep the web entry point and account/workspace state in `src/main.tsx` and `src/App.tsx`. Put React screens, the shell, and reusable view components in `src/components`.
- Keep record types and pure calculations in `src/lib/model.ts`. Pass dates and timezones into shared calculations. Keep DOM, Vite environment configuration, and browser storage at the web boundary so domain code can be reused on iOS and Android.
- Keep Supabase operations in `src/lib/supabase.ts`. Use PostgreSQL as the source of truth for account data, and route writes through the data layer. Use shared state to reflect saved changes across views.
- Maintain a separate labeled demo through `src/lib/demo.ts`. Browser demo records and browser-only preferences stay separate from real accounts.
- Keep migrations in `supabase/migrations`. Make schema changes with additive versioned migrations once an earlier migration has been applied. Enable row-level security on personal data and use owner-scoped foreign keys to enforce account boundaries.
- Store display name, lifestyle preferences and onboarding status in `profiles`, with timezone and appearance in `user_settings`. Save profile preferences transactionally through owner-scoped RPCs. Validate IANA timezones in the UI and PostgreSQL. Refresh date-scoped dashboard records after a timezone change.
- Retain compatible RPC signatures when adding arguments for existing web or future native clients. Gate all account workspace sections on a restored session and completed onboarding. Handle password recovery before rendering the workspace.
- Use the HTTPS project URL and publishable key in clients. Reserve HTTP for loopback development. Keep privileged backend keys and AI provider credentials server-side. Use authenticated access for personal records.
- Gate demo entry through `src/lib/features.ts`. It is available in development unless `VITE_ENABLE_DEMO=false`, and disabled in production builds, including stale browser demo flags. An owner-only hosted demo will require authenticated authorization before launch. Keep account sessions and writes separate from demo data. Commit empty credential placeholders in `.env.example` and keep actual environment values in ignored local files.
- Preserve Supabase's browser-profile session sharing. Test different accounts in separate browser contexts. Skip unchanged preference writes and refresh date-scoped records when the local date changes, avoiding a dashboard read as a prerequisite for reporting a successful profile save.
- Update preferences in workspace state after the save RPC succeeds. Keep failed edits in the form for retry and preserve the prior saved values on failure. Verify demo restrictions against a production build as well as the development server.
- Plan for native clients to use the same account IDs and backend contracts. Keep platform-specific session storage, links, notifications, and lifecycle behavior in the platform clients. Add native integrations when Stage 6 is authorized.
- Keep task calculations and demo recurrence in `src/lib/tasks.ts`, and task/project views in the lazily loaded `src/components/Tasks.tsx`. Normalize pre-existing task records and demo stores with defaults for new fields.
- Use `task_records`, `mutate_task`, and `save_project` for task/project persistence. Mutations run as the authenticated owner. Task and subtask edits save in one transaction, with optimistic versions and row locks to reject stale writes. Reflect returned canonical records in workspace state.
- Represent each recurring occurrence as a task row with its own ID, date, subtasks and completion timestamp. Completing an occurrence creates one next date. Enforce uniqueness on owner/recurrence ID/date. Preserve month-end anchors and clear subtask completions in generated occurrences. Keep calendar links tied to occurrence IDs and preserve goal/milestone links.
- Archive hides an occurrence from active lists and progress. Restore uses the same record. Destructive deletion requires a confirmation. Existing future occurrences are independent of edits or deletion of an earlier one.
- Global search and global quick add reset task screen project/filter scope when selecting a task view, ensuring the target task is visible. Local sidebar selection keeps its scope until the user changes it.
- Route event search and scheduled-task links to Plan/Calendar with a date focus. Use explicit labels for textareas so saved text does not alter their accessible names.
- Keep demo recurrence edits aligned with PostgreSQL behavior. A due-date change resets the monthly anchor, and completing the occurrence copies fresh steps to the next date.
- Keep portable calendar calculations in `src/lib/calendar.ts`. Expand recurring definitions for the requested window and merge exceptions keyed by root event ID and original local date. Use the same expansion in Today, Calendar and scheduled task labels.
- Save calendar data through `calendar_records` and `mutate_calendar`. Maintain owner RLS, a self foreign key for exceptions and a unique root/date key. Lock the owner's profile row to serialize overlapping saves, and check optimistic event versions. Whole-series edits reset exceptions with explicit UI disclosure.
- Timed events store UTC instants and an IANA timezone. Temporal and PostgreSQL use the later offset for newly entered repeated local hours and future recurring dates. Preserve the original first occurrence's UTC instants, including an earlier repeated-hour offset. Preserve saved timestamps on unchanged date/time fields. Native time inputs accept at most milliseconds; truncate their display precision while retaining full stored precision for unchanged fields. Parse grid time components separately so fractional seconds cannot produce invalid positions. Recurring skipped times move forward; reject skipped times in manually entered timed events. Store all-day start/end dates with an exclusive end, and interpret their overlap intervals in the account's calendar timezone.
- Task scheduling is derived from calendar event links. Calendar writes preserve task deadlines and IDs. Task completion is read from shared task state, and task deletion clears event links through the existing foreign key.
- Persist reminder offsets as configuration until notification delivery is implemented. Keep source/external identity fields available for future provider adapters. Implement external synchronization only when authorized.
- Clearly distinguish one occurrence's end date from the series' repeat-until date. Preserve support for intentional multi-day repeats, but explain their duration and possible self-overlap. Never reinterpret or shorten existing saved series automatically.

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
- Run `npm.cmd test` for PostgreSQL task regressions. Tests use PGlite, create temporary auth fixtures, and apply the real migrations to an isolated in-memory database. Keep recurrence retry, rollback and account-isolation checks when changing task persistence.
- Calendar tests load the actual TypeScript domain functions in memory and compare recurring UTC instants with PostgreSQL. Retain DST, all-day timezone, exceptions, overlap and task-deadline checks when changing calendar behavior.
