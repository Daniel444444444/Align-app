# Align development plan

[PRODUCT_SPEC.md](PRODUCT_SPEC.md) defines the product requirements. The user's Stage 2A prompt sets authentication and database work as the current stage. Stage 2A passed the local review on November 17, 2026 and is ready for user approval, with live verification items below. Stage 2B requires separate approval.

## Stage 1 · Foundation

### Completed

- Built the responsive five-section web shell, light and dark themes, Today dashboard, quick task capture and completion, settings, search, and notification entry point.
- Added Supabase email authentication, skippable onboarding, starter goals and routines, and a PostgreSQL migration with owner isolation. Kept labeled browser demo records separate from account data.
- Required HTTPS for remote Supabase endpoints and retained HTTP for loopback development.
- Passed strict TypeScript checks and the production build. A temporary Oxlint run found zero diagnostics across 11 source and configuration files. The repository currently provides a build script, with browser and database checks run through temporary verification scripts.
- Passed headless Edge checks for desktop and mobile layouts, navigation, task completion across Today and Plan, reload persistence, keyboard search, appearance, and onboarding. A simulated Supabase API verified connection rules, sign-up and reset request screens, sign-in, account data, and sign-out. Local PostgreSQL checks verified owner isolation, retry-safe onboarding, and occurrence uniqueness.

### Remaining

- Continue the authenticated database foundation under the user's revised Stage 2A scope.
- With a configured Supabase project, verify email delivery and confirmation, password-reset links, and account persistence across browsers. Follow [the setup guide](README.md) for the migration, environment variables, and redirect URLs.

### Known limitations

- Demo records are browser-local. Real accounts require a Supabase project and its publishable key.
- Calendar, routine, habit, goal, focus, wellness, notification delivery, and AI workflows expand in the stages below. Stage 1 provides dashboard summaries and entry points for them.

## Stage 2 · Tasks, calendar, routines, and habits

### 2A · Authentication and database

#### Completed

- Verified the configured Supabase project responds, email authentication is enabled, and anonymous profile access returns HTTP 401.
- Reused email registration, login, logout, password-reset request and recovery screens, authenticated workspace gating, and owner-scoped onboarding.
- Added editable, validated timezone preferences with a new additive migration. Profile, timezone, appearance, and onboarding records persist in Supabase. Kept the earlier preferences function signature available for existing clients.
- Preserved the 26-table relational foundation and owner RLS. Account screens load saved records and use empty states for new users. Demo data stays in a labeled browser store.
- Fixed competing appearance listeners so a device theme change respects an authenticated user's saved choice.
- Passed the strict TypeScript and production build, Oxlint, a browser authentication suite with a simulated Supabase API, and a separate demo/mobile regression check. Browser checks covered login failure and retry, gated sections, onboarding, timezone validation and saving, theme, refresh, sign-out/sign-in persistence, and a recovery link followed by password update.
- Applied both migrations to local PostgreSQL and verified anonymous denial across all 26 tables, two-user owner isolation, foreign-owner insert/update/delete and relationship denial, repeatable onboarding, and compatibility with older preference calls.
- Hardened settings saves to skip unchanged values and avoid an unnecessary dashboard reload after a successful save. The user's intermittent error stopped before its original cause could be identified.
- Restricted demo entry to development builds. Production builds ignore saved demo-entry flags. An authenticated owner-only hosted demo remains a launch preparation task if hosted demo access is desired.
- Regression checks passed for unchanged and reverted settings, changed appearance without dashboard reads, shared-session tabs, separate browser contexts, local demo entry, and production demo exclusion including stale demo flags. Strict type checks, the production build and Oxlint passed.

#### Setup and remaining verification

- Ensure `202611170001_profile_preferences.sql` has been applied once in the Supabase SQL Editor. Skip this setup step if it already succeeded. The original foundation migration remains in place.
- The user has exercised live signup. Verify emailed reset links, saved settings after refresh and sign-out/sign-in, and two separate real accounts in different browser profiles or different browsers. Local authentication checks use a simulated API and PostgreSQL.
- Keep full tasks, calendar and routine editing in the later stages. The existing quick capture workflow stays available.

#### Review results and known issues

- On November 17, 2026, strict TypeScript and the production build passed. Oxlint 1.94.0 returned zero diagnostics across 12 source/configuration files. The repository has no dedicated test or lint scripts; temporary browser/database checks and a temporary lint installation were used for this review.
- Browser tests passed for registration confirmation state, reset request and recovery/password update, authenticated navigation, skippable onboarding, unchanged/reverted settings, invalid timezone feedback, save failure/retry, appearance, task completion and persistence, and sign-out/sign-in.
- Separate browser contexts held distinct accounts and same-context tabs restored the shared account. Local demo/mobile checks and responsive widths from 320 to 1440 pixels passed. The production preview excluded demo access and ignored stale demo flags.
- Both migrations passed in local PostgreSQL, including anonymous denial for all 26 tables, two-owner isolation, foreign-owner read/write/delete/link denial, retry-safe onboarding, repeated settings saves, and invalid-timezone rollback.
- No new functional failure was found during this review. The previously reported intermittent save error is currently absent and its original cause remains unknown.
- A hosted owner-only demo still needs authenticated authorization before launch. Development demo access is local, and the production demo entry is disabled.

### 2B · Tasks, projects, calendar and time blocking

- Add task creation, editing, deletion, completion, priorities, categories, due dates, subtasks, estimated durations, and recurring instances. Support Inbox, Today, Upcoming, and Completed views.
- Add project detail pages for tasks, deadlines, notes, and progress. Verify that task changes update Today and Plan from the same saved records.

- Implement day, week, and month views with event creation, editing, deletion, and rescheduling. Include categories, notes, recurrence, reminder records, and optional linked tasks.
- Schedule tasks into time blocks and test all-day boundaries, timezone changes, daylight saving transitions, and recurring event edits. Keep calendar provider sync outside this release.

### 2C · Routines and recurring checklists

- Add routine categories, descriptions, scheduled weekdays, preferred times, estimated durations, ordered steps, day-specific instructions, and reminders.
- Add a template library with a weekly hair care example that uses different wash-day and refresh-day steps. Keep templates, routine definitions, and dated occurrences separate.
- Add repeatable daily occurrence generation, completion history, and checklist editing and reordering. Verify that completing one occurrence affects only its date.

### 2D · Habits and shared completion

- Add a weekly completion grid for yes/no, numerical, and duration habits with daily, weekly, and custom targets.
- Calculate consistency and streaks from saved history, including scheduled rest days. Link routine steps to habits and verify that either completion path uses the same daily habit record.

## Stage 3 · Goals, connections, and analytics

### 3A · Goals and outcome tracking

- Build the goal dashboard and detail screens. Include motivation, category, target date, measurable targets, milestone-based, numerical, and consistency goals, and explicit outcome completion.

### 3B · Milestones and linked work

- Add milestones and connect tasks, habits, and routines to goals. Keep preparation milestones separate from final outcome completion. Reflect linked task completion in the relevant goal views.

### 3C · Progress history and dashboard

- Record goal progress and show separate weekly trends for task completions, routines, habit consistency, goal progress, and focus time. Populate focus trends from actual focus sessions as they become available.

### 3D · Cross-feature verification

- Check rollups against saved records, including retries, edits, deletions, and different timezones. Verify that Today, Plan, Goals, and progress views agree.

## Stage 4 · AI assistant

### 4A · Assistant and data permissions

- Add conversation history, server-side provider access, and user controls for sharing relevant data. Label demonstration responses whenever a provider is unavailable.

### 4B · Structured planning proposals

- Define and validate proposals for tasks, routines, goals, and calendar events. Add daily planning, goal and routine generation, task breakdown, smart scheduling, and natural-language task capture.

### 4C · Preview, approval, and saving

- Show editable proposal previews. Require explicit approval and apply the approved changes in an owner-scoped, idempotent transaction. Verify that rejected or invalid proposals leave records intact.

### 4D · Reviews and suggestions

- Add weekly progress reviews and daily suggestions grounded in authorized records. Test empty workspaces, provider errors, permission changes, and duplicate approval requests.

## Stage 5 · Focus, wellness, notifications, and polish

### 5A · Focus

- Add custom timers, Pomodoro presets, pause and resume, completion, and history with optional task or goal links. Use timestamps so timers remain accurate across navigation and backgrounding. Feed logged time into progress analytics.

### 5B · Wellness

- Add daily mood check-ins, guided breathing, and overwhelm/reset mode. Limit visible priorities in reset mode while preserving the underlying task records.

### 5C · Reminders and notifications

- Let users manage reminder timing and delivery preferences for calendar events, tasks, routines, and habits. Handle timezone changes and duplicate deliveries.

### 5D · Web release polish

- Verify keyboard and screen-reader workflows, contrast, reduced motion, responsiveness, account recovery, and privacy. Exercise the full production workflow and document setup and known limits.

## Stage 6 · Native iOS and Android release

- Evaluate a native client or packaging approach when the web workflows are stable. Reuse the same Supabase accounts, data, migrations, and portable TypeScript rules where practical.
- Implement secure device session storage, account and recovery links, native push permissions and delivery, and timer behavior during app lifecycle changes. Test touch, accessibility, and cross-device persistence on both platforms.
- Assess native screen-time controls against each platform's permissions and capabilities before choosing whether to ship them. This capability is planned for supported native contexts only.
- Prepare privacy disclosures, beta distribution, device testing, and store release. Confirm the web and native clients can operate against the same backend during rollout.
