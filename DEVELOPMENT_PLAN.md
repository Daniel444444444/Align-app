# Align development plan

[PRODUCT_SPEC.md](PRODUCT_SPEC.md) defines the product requirements. This roadmap divides the work into reviewable stages. Stage 1 is implemented and awaiting approval. Stage 2A is the next implementation stage after approval.

## Stage 1 · Foundation

### Completed

- Built the responsive five-section web shell, light and dark themes, Today dashboard, quick task capture and completion, settings, search, and notification entry point.
- Added Supabase email authentication, skippable onboarding, starter goals and routines, and a PostgreSQL migration with owner isolation. Kept labeled browser demo records separate from account data.
- Required HTTPS for remote Supabase endpoints and retained HTTP for loopback development.
- Passed strict TypeScript checks and the production build. A temporary Oxlint run found zero diagnostics across 11 source and configuration files. The repository currently provides a build script, with browser and database checks run through temporary verification scripts.
- Passed headless Edge checks for desktop and mobile layouts, navigation, task completion across Today and Plan, reload persistence, keyboard search, appearance, and onboarding. A simulated Supabase API verified connection rules, sign-up and reset request screens, sign-in, account data, and sign-out. Local PostgreSQL checks verified owner isolation, retry-safe onboarding, and occurrence uniqueness.

### Remaining

- Obtain user approval before starting Stage 2A. Full task and project management is the next implementation milestone.
- With a configured Supabase project, verify email delivery and confirmation, password-reset links, and account persistence across browsers. Follow [the setup guide](README.md) for the migration, environment variables, and redirect URLs.

### Known limitations

- Demo records are browser-local. Real accounts require a Supabase project and its publishable key.
- Calendar, routine, habit, goal, focus, wellness, notification delivery, and AI workflows expand in the stages below. Stage 1 provides dashboard summaries and entry points for them.

## Stage 2 · Tasks, calendar, routines, and habits

### 2A · Tasks and projects

- Add task creation, editing, deletion, completion, priorities, categories, due dates, subtasks, estimated durations, and recurring instances. Support Inbox, Today, Upcoming, and Completed views.
- Add project detail pages for tasks, deadlines, notes, and progress. Verify that task changes update Today and Plan from the same saved records.

### 2B · Calendar and time blocking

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
