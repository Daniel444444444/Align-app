# Align development plan

[PRODUCT_SPEC.md](PRODUCT_SPEC.md) defines the product requirements. Stages 3A–3C, 4A and 4B are implemented. Authorized Stage 4C adds daily/weekly planning, deterministic scheduling and natural-language capture with explicit approval. Verification, hosted setup and limits are below. Stage 4D and later work require separate approval. Earlier dated reviews remain historical records.

Dropdown readability follow-up (November 19): gave native selects and popup options explicit theme colors, including goal type and milestone assignment. Production build/type check passed; headless Edge verified computed option colors and keyboard selection in light/dark themes. Manually confirm the opened native popup is readable in your browser. No database changes or additional stage work.

Goal preparation follow-up (November 19): fixed milestone-type goals ignoring tasks linked directly to the goal. Active direct tasks now contribute alongside milestones, without double-counting milestone tasks. Scheduling does not complete a task. Passed 63 automated tests, production build/type check, and a demo Edge workflow showing 50% before/after scheduling, 100% after completion, and 50% after reopening, including refresh persistence and original task identity. Manually recheck the hosted internship goal; no migration is needed. Numerical/consistency measurement and explicitly confirmed goal achievement remain unchanged. Stage 3B has not started.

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

### 2B · Task manager

#### Completed

- Added the Tasks screen under Plan with create, edit, delete confirmation, completion/reopening, archive/restore, description, date, priority, category, and estimated minutes.
- Added ordered subtasks with individual completion and project creation/editing, notes, deadlines, assignment, detail views, and progress calculated from non-archived tasks.
- Added Inbox, Today, Upcoming, All Tasks, Completed, and Archived views, project selection, text search, category/priority filters, and date/priority/title/newest sorting. Today includes open overdue tasks in the manager, while the Today dashboard retains its exact-date activity summary.
- Kept global quick add and dashboard completion connected to the same saved task state. Retained goal/milestone foreign keys and calendar event links to specific task occurrences.
- Implemented daily, weekly, and monthly repeats with individual task rows and completion timestamps. Completing an occurrence creates one next occurrence and fresh subtasks atomically. Monthly repeats preserve the original day where possible, including leap years. Repeated completion requests and reopening/recompleting preserve one next occurrence.
- Added owner-scoped task/project RPCs, version checks for stale edits, transactional task/subtask saves, and a recurrence/date uniqueness constraint. Existing account records and browser demo records receive compatible defaults.
- Added reusable local PostgreSQL regression tests through `npm.cmd test`. SQL-backed browser checks use simulated authentication and an HTTP adapter to the local PostgreSQL engine.

#### Validation

- Ten automated tests passed for legacy records, task/project saves and edits, subtasks, archive/restore, stale changes, transaction rollback, daily/weekly/monthly recurrence, duplicate prevention, account isolation, goal/milestone link preservation, and deletion/calendar unlinking.
- Browser checks passed for creation/editing/deletion, subtask completion, recurring dashboard completion, project assignment/progress/notes, filtering/search/sorting, archive/restore, quick add, refresh persistence, login/sign-out, legacy demo upgrades, demo recurrence, and mobile widths from 320 to 1440 pixels. Fixed narrow-screen overflow found during testing.
- Strict TypeScript, the production build, and lint passed. Task screen code loads on demand to keep the initial client bundle smaller. Vite reports an advisory initial-chunk size warning at approximately 502 kB.
- The November 18 review fixed global search and Quick Add retaining a project's active scope, which could hide the selected or newly added task. Those entry points now reset the task screen's project and filter scope. It also fixed demo monthly recurrence retaining the old day after rescheduling.
- Simplified the README to give existing users a direct Stage 2B path, with explicit instructions to skip migrations and account checks that already succeeded.
- The review also made description/project-notes labels explicit and routed event search results to the existing Today schedule. These keep accessibility and event navigation working while Plan hosts Tasks.
- Final November 18 checks passed with 10 database tests, strict TypeScript, the production build, and zero Oxlint diagnostics across 15 files. The SQL-backed browser review also passed save failure/retry, project-scoped search/quick-add regressions, demo monthly rescheduling, existing section navigation/settings, sign-out/sign-in persistence, and production demo restrictions.

#### Setup, remaining work, and limits

- Ensure `202611170002_task_manager.sql` has succeeded once, then restart Align if code has changed. Skip rerunning it if it already succeeded. The local tests apply the migrations automatically to an isolated test database. Hosted task writes and real emailed recovery still need manual verification.
- Repeat options are daily, weekly, and monthly. The next dated task appears after completion, including an overdue next date when catching up. Editing, archiving or deleting one occurrence affects that occurrence; any already-created next occurrence remains independent.
- Project detail selection and filters reset after a full refresh. Saved tasks, subtasks, project assignments, notes, completion and recurrence records persist.
- The full dependency audit on November 18 reported zero vulnerabilities. Vite's initial bundle size advisory remains at approximately 502 kB.

#### Project deletion follow-up · November 19

- Added Delete project beside Edit project, with an explicit permanent-deletion confirmation covering every assigned task, including completed/archived tasks and subtasks. Cancel preserves everything; success returns to All Tasks.
- Added `202611190001_project_deletion.sql` and an owner-scoped/version-checked transactional RPC. Task reminders/subtasks cascade with their tasks. Calendar events remain with their task links cleared. Other projects and their tasks remain intact. Demo behavior matches the backend.
- All 48 automated tests pass, including deletion of active/completed/archived/generated recurring tasks, rejection of stale/cross-owner/anonymous requests, empty-project deletion, calendar unlinking and forced-failure transaction rollback. TypeScript, production build and Oxlint pass. Edge demo checks passed confirmation wording, cancellation, deletion across task states, preservation of unrelated records, refresh and mobile layouts.
- Hosted setup: apply the new project-deletion migration once; do not rerun earlier successful migrations. Habit manual testing remains pending. Stage 3A has not started.

### 2C · Calendar and time blocking

#### Completed

- Added Tasks/Calendar navigation within Plan, Day/Week/Month views, a mobile-first seven-day agenda, previous/next/Today controls, date jumping, category filters, and stable category colors.
- Added event creation, editing, confirmed deletion, locations, notes, all-day ranges, event timezones, daily/weekly/monthly repeats, optional repeat end dates, and saved reminder timing.
- Added task selection and free-slot finding. Blocks reference existing task IDs. Moving a block updates its calendar times while preserving the task deadline. Task lists derive scheduled labels from calendar records, and completed tasks update linked calendar displays.
- Added desktop drag-and-drop into days/hours with an editable confirmation, plus date/time controls usable on touch screens. Today expands the same saved events and recurring definitions as Calendar.
- Added versioned, owner-scoped calendar RPCs and a migration with recurrence exceptions and provider identity fields. Single-occurrence changes/cancellations are independent. Whole-series edits explicitly reset exceptions.
- Used Temporal and PostgreSQL timezone calculations. Timed repeats retain local wall-clock time, select the later offset during repeated hours, and shift future skipped times forward. Manual inputs in skipped hours show a validation error. All-day dates float with the calendar display timezone for rendering and overlap checks.
- Added client warnings, overlapping-event lanes, explicit overlap approval, and transactional conflict enforcement serialized per owner. Existing event records receive compatible defaults, and existing task, profile and navigation workflows remain available.

#### Verification

- The calendar/domain and PostgreSQL suites cover timezone conversion, DST gaps/folds, monthly clamping, all-day boundaries across zones, recurrence exceptions, moved occurrences, overlapping saves and rollback, task links, unchanged deadlines, stale edits, and account isolation. The existing task suite remains part of `npm.cmd test`.
- Browser checks use real local PostgreSQL migrations and RPCs through an HTTP adapter, with simulated sign-in. They cover all calendar views and navigation, event CRUD, overlap approval, task selection, desktop drag/drop, task completion display, timezone/reminder persistence, recurrence edits/deletions, Today events and responsive agenda widths.
- Passed 21 automated tests, strict TypeScript, the production build, and Oxlint with zero diagnostics across 19 files. Browser checks also passed free-slot finding, category filtering, event search, preserved task deadlines, mobile widths 320–1440, and legacy demo upgrades with dark-mode mobile recurrence persistence.
- November 18 review fixed invalid grid positions for timestamps with seconds, preserved an existing first occurrence in the earlier repeated DST hour, and made native time inputs accept microsecond timestamps without losing stored precision on unchanged fields. Regression checks cover the grid and first-occurrence behavior in TypeScript/PostgreSQL; the SQL-backed Edge review also verified notes-only saves for both edge cases, temporary save failure/retry, recurrence, task completion, settings, sign-out and responsive layouts. All 21 automated tests pass after the additive precision migration.
- Clarified occurrence End date versus Repeat until after manual testing exposed accidental multi-day daily repeats. The editor explains the difference, warns when a repeating occurrence spans multiple dates, and offers a shortcut to end it on its start date. Existing event records require an explicit user edit; they are not changed automatically.

#### Setup and known limits

- Apply only missing migrations in filename order: `202611180001_calendar.sql`, then `202611180002_calendar_precision.sql`. If the base calendar migration already succeeded, apply only the precision follow-up. It replaces recurrence expansion without deleting records. Restart Align and follow the README calendar checklist.
- Reminder offsets persist on events. Notification delivery remains in Stage 5C.
- Overlap confirmation applies to the edited occurrence or the first occurrence of a series. Other conflicts in recurring series are marked when their dates are viewed. An indefinite series is expanded only for the requested date window.
- Whole-series edits reset saved occurrence exceptions, as stated in the editor. Event, task and reminder settings persist; calendar view choice returns to its responsive default after a full refresh.
- Google, Apple and Outlook synchronization remains future work. Source and external ID fields prepare the record contract for those adapters.
- Repeating task blocks reference the same linked task for every event occurrence. Calendar recurrence does not generate task records.
- The build reports an advisory initial-chunk size warning at approximately 665 kB after adding timezone handling. Dependency installation reported zero audit vulnerabilities.
- Hosted Supabase migration and real-account calendar writes need manual verification. Local browser authentication is simulated; email delivery remains outside those checks.

### 2D · Routines and recurring checklists

#### Completed

- Added Goals → Routines with searchable category-filtered active/archived cards, icons/colors, scheduled weekdays, preferred time, estimated duration, today's progress and checklist shortcuts.
- Added routine creation/editing, duplication with fresh IDs, archive/restore, permanent deletion confirmation, descriptions, daily/weekly schedules, day-specific ordered steps, instructions, step durations, touch-friendly reorder buttons and saved reminder offsets.
- Added dated detail views, weekday/date/week navigation, per-step completion, percentages, complete all, skip/resume and saved completion history. Today uses the same occurrence state and completion API.
- Added seven editable starter templates: morning, nighttime, skincare, weekly curly hair care, study, workout and weekly reset. Curly hair care uses Sunday wash-day steps and separate refresh-day steps. Starter definitions remain separate from user records until explicitly saved.
- Added `202611180003_routine_builder.sql` with owner RLS retained, transactional routine and checklist RPCs, account-local-date generation, unique owner/routine/date identity, version checks and snapshot-based step logs. Existing onboarding and dated records remain readable. Habit link fields are retained for Stage 2E; habit completion is not implemented here.
- Routine edits update future previews and today's untouched checklist. Started, skipped and historical snapshots keep their step names, instructions, order, durations and completion. Undoing all steps does not remove the started marker. Archive preserves history, while confirmed permanent deletion removes it.
- Fixed mobile detail-header overflow and new routines being hidden by an active archive/search/category filter. Added explicit accessible names to builder selects.

#### Verification and remaining setup

- Automated tests cover weekday templates, date independence, duplicate prevention, atomic editing/reordering and rollback, stale writes, per-step/complete-all/skip/resume behavior, preserved snapshots after editing/deleting definition steps, archive/restore/duplicate/delete, local-date timezone changes, legacy onboarding, anonymous denial and cross-owner read/write/link isolation. Existing task and calendar regressions remain in `npm.cmd test`.
- SQL-backed Edge checks use simulated sign-in and real isolated PostgreSQL migrations/RPCs. They exercise routine building, save failure/retry, reorder, Today/detail completion synchronization, future previews, started snapshots, refresh, archive/restore/delete, templates, day-specific hair care, mobile layouts, appearance, sign-out/sign-in, and existing Tasks/Calendar navigation.
- Passed all 33 automated tests, strict TypeScript and the production build, and Oxlint with zero diagnostics. Browser checks also passed selected-weekday schedules, the mobile builder, widths 320–1440, dark mode, upgrades of old demo stores, saved completion after reload, and independent next-day occurrence generation. Fixed a route interaction so choosing a routine's date does not change the calendar's date focus. The build reports only the existing initial-chunk advisory (approximately 676 kB, 196 kB gzip).
- Apply only the new routine migration after the earlier migrations that have already succeeded. Run the README Stage 2D checklist with a real account. Hosted routine writes and real cross-device/account sessions still require manual verification.
- Stage 2D review on November 18 reran all 33 automated tests, strict TypeScript, the production build and Oxlint successfully. SQL-backed Edge checks passed routine creation/editing/reordering, save failure/retry, Today/detail completion, skip/resume, preserved started snapshots, refresh, duplicate/archive/restore/delete, templates and day-specific steps, mobile widths 320–1440, dark settings, task Quick add, calendar event creation and sign-out. Browser authentication was simulated; PostgreSQL migrations and RPCs were real and isolated.
- The review fixed completion controls remaining enabled for a saved occurrence that becomes a future date after a timezone change. Existing future snapshots now remain visible but read-only. It also fixed maximum-length routine names producing oversized copies; copy names remain within 160 characters. Domain and browser regressions passed. These fixes do not require a new migration: if `202611180003_routine_builder.sql` already succeeded, no SQL needs to be rerun for this review. Stage 2E has not started.

#### Known limits

- Reminder settings persist; delivery arrives in Stage 5C. Routine-to-habit completion synchronization is implemented in Stage 2E below.
- Future checklists are read-only previews. Today's occurrences are generated when Align loads or the local date rolls over; dates when the app was not opened are not backfilled as historical records. Existing saved historical checklists can be reviewed and updated.
- Routine schedules follow the account timezone. Saved occurrences retain their original local date and timezone. Unstarted today's checklist can reflect edits; started/skipped/past checklists remain unchanged by definition edits.
- History currently loads all saved routine occurrences; pagination is deferred until needed for larger datasets. The production build retains the existing initial-chunk size advisory.

### 2E · Habits and shared completion

#### Completed

- Added Goals → Habits with creation/editing, categories, icons/colors, archive/restore and confirmed permanent deletion, search, Monday–Sunday grid navigation and a phone-friendly horizontally scrollable grid.
- Added yes/no, numerical and duration check-ins, daily and custom weekday schedules, weekly quotas, rest days, check-in history, current/best streaks and weekly/monthly consistency. Today uses the same check-in component and saved habit logs.
- Weekly quotas count distinct days meeting the amount target. Four successful check-in days meets a four-day weekly goal. Rest days are excluded from daily streak failures; optional rest-day activity can count toward a weekly quota. Partial active weeks cap the quota at available scheduled dates.
- Added dated rule revisions so editing a target or schedule preserves earlier statistics. Metadata updates immediately; tracking edits start tomorrow or next Monday if either rule is weekly. Pending edits can be replaced. Archive/restore retains dated history.
- Added routine-step habit selection and transactional shared completion. A linked step meets the date's habit target without adding duplicate logs. Habit edits/check-ins update matching saved routine checklists. Unchecking clears the shared daily value; skip/resume retains progress. Live links are cleared on habit deletion while routine history remains intact. Existing goal/habit relationships are retained for Stage 3.
- Added `202611180004_habit_tracking.sql` with owner-scoped revision RLS, optimistic versions, profile-row serialization and compatible routine wrappers. Backend and demo use the same daily-log and rule-revision semantics. Old demo numerical habits are inferred from their amounts and keep their saved values.

#### Verification and remaining setup

- Automated checks cover all habit types, four-day weekly quotas, rest-day and open-period streaks, numerical/duration partial progress, monthly statistics, partial active weeks, DST dates, revision history, pending edits, demo shared completion, existing-data migration, rollback, stale writes, canonical routine links, fresh checklists with prior habit completion, archive/restore/delete, goal relationship preservation and account isolation. Existing task/calendar/routine tests remain included.
- SQL-backed Edge checks use real isolated PostgreSQL migrations/RPCs and simulated sign-in. They cover all types/frequencies, save failure/retry, partial values, routine links in both directions, Today, refresh, editing/archive/restore/delete, weekly grid navigation, mobile layouts, dark appearance, sign-out/sign-in and existing Tasks/Calendar navigation.
- Passed all 47 automated tests, strict TypeScript and the production build, and Oxlint with zero diagnostics. Browser checks also passed a four-day weekly quota using actual dated check-ins, custom rest-day controls, 320–1440 layouts, mobile check-in dialogs, old demo upgrades, inferred numerical habit types, shared demo completion/undo and reload persistence. Visual checks covered desktop light and phone dark layouts. The build retains an advisory initial chunk of approximately 688 kB (200 kB gzip).
- Final date-boundary checks ensure archive/restore cannot enable check-ins before a habit's saved start date, and timezone changes retain existing log dates while enforcing the account-local future-date limit. Linking labels distinguish active shared check-ins from independent steps on inactive/unavailable habit dates. Seeded/legacy demo records receive saved versions so their edit forms behave consistently.
- Apply only the new habit migration after earlier successful migrations, then run the README Stage 2E checklist with your real account. Hosted Supabase writes and real cross-account/device sessions remain manual verification. Stage 3A has not started.

#### Known limits and semantics

- One value is stored per habit/date. Weekly frequency means distinct successful check-in days, not multiple separately counted sessions on the same day. Duration habits use minutes; amount check-ins set the day's total rather than adding to it.
- Linked routine completion records that the habit's full date-specific target was met. Unchecking any linked step clears that value for every link on that date, including an amount entered manually. This is disclosed in the builder/checklist. Archived/deleted habits do not receive new shared writes for inactive dates.
- Weekly/monthly consistency uses actual logs and effective rules. Boundary weeks are weighted by their scheduled dates; open weekly goals show progress toward their full quota. Streaks use scheduled check-ins or successful weeks according to the current frequency, with no reset for an unfinished current day/week.
- History currently loads all logs/revisions and saved routine occurrences; pagination remains future work. Reminder delivery remains Stage 5C. The production build retains its initial-chunk advisory.

#### Review · November 19

- Reran the application and all 49 automated tests, strict TypeScript/production build and Oxlint successfully. Existing task, calendar, routine, habit isolation and project-deletion rollback checks remain passing. The initial-chunk size advisory remains; there are no failing local checks.
- Fixed demo duration histories missing their minutes label and habit type changes retaining an incompatible amount unit. Duration/yes-no units are normalized by their recorded type, including older demo revisions, while historical numerical rules retain their original units. Added a domain regression covering type changes and historical units.
- SQL-backed Edge checks passed all three habit types, partial values, save failure/retry, bidirectional routine links, Today synchronization, reload, archive/restore, duration history/type changes, widths 320–1440, dark settings, project warning/cancellation/deletion with unrelated task preservation, task Quick add, calendar creation and sign-out. A separate demo context verified duration history and old saved unit normalization after reload. Authentication was simulated; database migrations and RPCs ran against isolated PostgreSQL.
- The user reports that separate normal/private browser account sign-ins now work. Habit values, routine linking and data separation with the hosted project still require the manual README checklist. If the habit and project-deletion migrations already succeeded, this review requires no additional SQL. Stage 3A has not started; Stage 2E is ready for user approval after hosted checks.

## Stage 3 · Goals, connections, and analytics

### 3A · Goals and outcome tracking

#### Completed

- Replaced the goal placeholder with active/paused/completed/archived/all views, search/category filters, target dates, progress bars, upcoming milestones and deterministic next-action suggestions. Goal detail/search/Today use stable hash routes. Today shows relevant active-goal actions from actual linked records.
- Added creation/editing, description, motivation, category, success criteria, target date, notes, pause/resume, confirmed achievement/reopening, archive/restore and confirmed deletion. Goal deletion preserves linked work and clears task assignments.
- Added ordered milestones with dates and explicit checkboxes, per-milestone linked task progress, creation of new goal tasks using the existing task editor, existing task linking/reassignment/unlinking and task completion/edit controls. Removing a milestone preserves its tasks. The user's Stage 3A explicitly included this milestone/link scope; Stage 3B has not started.
- Numerical goals use saved opening/amount entries, notes, idempotent retries and confirmed removal for corrections. Amount history is separate from event history. Consistency goals use distinct completed local dates from linked habit logs and saved routine occurrences; overlapping sources count once. All three goal types require explicit outcome confirmation even when tracked progress reaches 100%.
- Added `202611190002_goals_milestones.sql` with additive goal/milestone/history fields, owner-scoped RPCs, optimistic versions, atomic edits/links/logging/deletion and task completion activity. Original task contracts remain available; the web client uses a wrapper returning task and goal records together. Existing saved numerical balances are imported once as labeled progress.
- Added a task-to-calendar handoff using the original task ID and duration, preserving deadlines. The handoff parameter is consumed so calendar refresh does not reopen another draft. Existing habit/routine deletions also prune stale goal links in shared state. Demo goals and legacy stores normalize to the same record contract.

#### Verification and remaining setup

- Passed 63 automated tests, including all existing task/calendar/routine/habit/project tests and new goal-domain/PostgreSQL checks. Coverage includes every goal type, no automatic outcome completion, direct goal tasks contributing to preparation, real amount totals, retry deduplication, correction/removal, legacy balance import, milestone order/rollback, task identity and history, stale edits, cross-owner/anonymous denial, habit/routine/milestone ownership, state controls, account-local creation dates for older onboarding/direct inserts and deletion preserving linked work.
- SQL-backed Edge checks with simulated sign-in passed metadata/milestone editing/reordering, save failure/retry, existing/new task links, completion/achievement distinction, pause/reopen/archive/restore, calendar scheduling with unchanged task identity/deadline, goal search, numerical log/removal/reload, habit/routine date deduplication, Today navigation, mobile widths 320–1440, dark mode, mobile builder, deletion preservation and sign-out/sign-in. Visual inspection covered desktop light and phone dark detail screens.
- Apply only the new goal migration after earlier successful files, then use the README Stage 3A checklist with real accounts. Hosted Supabase writes, email/session behavior and cross-device persistence remain manual checks. Stage 3B has not started.

#### Final review · November 19, 2026

- Reran all 63 tests successfully after both reported fixes. Strict TypeScript and the production build passed. Temporary Oxlint 1.94.0 reported no diagnostics across `src` and `tests`; there is no repository lint script. No further application errors were found or code changes needed during this review.
- Ran the application in isolated headless Edge demo contexts. Created a dated milestone goal and a direct task, checked 100% preparation dropping to 50% for the new incomplete task, scheduled its original ID with the deadline preserved, and verified scheduling did not complete it. Completion/unchecking produced 100%/50%; refreshing retained the saved state. Achievement confirmation/cancel/reopen, pause/resume, archive/restore and goal deletion preserving the task/calendar link passed.
- Created a numerical goal with 500/2000 opening progress, logged 1500, refreshed at 100%, and removed that entry to return to 25%. Created a four-day consistency goal linked to a completed habit and routine on the same local date; it counted one day (25%) before and after refresh. These browser checks use demo persistence; owner isolation and real RPC transactions were exercised by the automated PostgreSQL tests.
- Rechecked goal-type dropdown computed colors and keyboard selection in light/dark themes, goal detail overflow at 320/390/768/1440 pixels, and visually inspected the desktop dark detail. Tasks, Calendar, Routines, Habits and Today routes loaded without browser exceptions. Production preview gated the Goals route behind sign-in, displayed the reset screen and omitted demo access. No live account or email actions were performed.
- Remaining manual checks: refresh the hosted internship goal and verify incomplete direct tasks reduce preparation; complete/uncheck its scheduled task and confirm progress changes. Check the actual opened native dropdown in your browser. Refresh and sign out/back in with your real account; check a second account remains separate. Already successful migrations do not need rerunning, and these fixes/review introduce no new migration.
- Stage 3A is locally verified and ready for approval, with hosted checks above remaining. Stage 3B is not started. Known limits below remain unchanged.

#### Known limits and semantics

- Numerical entries add positive amounts; remove/re-enter an entry to correct it. Type/unit changes are blocked while amount entries exist. Task, milestone and status events do not add to numerical totals.
- Consistency counts separate dates, not multiple sessions on one date. It uses the full weekly goal target, currently linked sources and dates since goal creation. Link changes recompute contributions; this is disclosed in the editor. Weekly history can be reviewed via completed consistency dates and source history.
- A task belongs to one goal/milestone at a time; unlink it before moving it to another goal. Archived tasks do not count toward milestone preparation progress. Explicit milestone checks do not complete their tasks. Paused goals preserve linked work, and completed outcomes remain achieved until explicitly reopened.
- History currently loads all goal entries and existing related records; pagination remains deferred. The production build retains the initial-chunk advisory (approximately 698 kB, 203 kB gzip). Broad cross-feature analytics remain Stage 3C.

### 3B · Connected Today dashboard

The user explicitly replaced the earlier milestone follow-up roadmap item with a connected Today command center. Core milestones and links remain delivered in Stage 3A.

#### Completed

- Kept the original greeting, progress hero, theme tokens and responsive cards. Added account-timezone date navigation, date URL persistence, due and overdue task lists, upcoming task deadlines, scheduled time blocks, saved routine checklists, date-specific habit check-ins, actual active-goal progress and next actions. AI/focus/wellness are explicit future placeholders with no invented activity values.
- All task completion buttons, including linked time blocks, call the same task mutation used by Tasks. Routine/habit check-offs use the existing canonical shared APIs and update each other. Goal links open original goals. Calendar event links open the existing editor for the precise original recurring occurrence; no event/task duplicates are created. Dashboard quick add defaults to the selected date and stays on that dashboard when the task is due there.
- Added choosing/removing/reordering up to three task priorities per date, suggested defaults until a date is customized, account-backed section visibility/collapse, useful empty states, save failure/retry, and keyboard/touch controls. Hiding sections does not change progress.
- Added `202611190003_connected_dashboard.sql`: owner-RLS settings and dated priority references, versioned save/read RPCs, serialized writes and direct-write task-reference validation. Existing activities and profile settings remain separate. Portable calculations and contracts can be reused by future native clients.
- Defined progress as unique due/time-blocked tasks, saved non-skipped routines with steps, and required scheduled habit check-ins. Excludes future dates, rest days, overdue-only tasks and weekly habits already meeting their quota before the selected date. Shows read-only future routine/habit/task previews and never fabricates past checklists. The visible “What counts?” explains the calculation.

#### Verification

- Passed all 71 automated tests, including eight new dashboard domain/PostgreSQL tests and all prior task/calendar/routine/habit/goal/project regressions. Verified due/block deduplication, rest days, weekly quotas, skipped routines, future exclusion, past snapshots, timezones around midnight, empty lists, ordered priorities, optimistic versions, rollback, anonymous denial and two-account ownership. Fixed a task-reference validation error exposed by these tests before completion.
- Strict TypeScript, production build and temporary Oxlint passed. Build retains a nonblocking approximately 709 kB initial-chunk advisory (206 kB gzip).
- SQL-backed local Edge with simulated authentication verified personalized real-account views without demo records; canonical task updates; two-way routine/habit synchronization; original event editing and goal links; priority reordering; hidden/collapsed settings across refresh; simulated save failure/retry; future read-only dates and date-specific quick add; past empty checklists; separate empty second account; and sign-out/sign-in persistence. Browser data was isolated from the user's hosted project. Verified widths 320/390/768/1440 and visually inspected desktop light and phone dark layouts.

#### Remaining setup and known limits

- The user reports running `202611190003_connected_dashboard.sql`. If it returned Success, that setup is complete and must not be repeated. This review adds no migration or environment changes. Follow any remaining README Stage 3B checks with the real Supabase account; hosted writes and cross-device persistence are not independently verified here.
- Historical tasks/goal status show their current saved state; routine snapshots and habit logs remain date-specific. Future days show previews with no completion/progress. Past dates without recorded routines stay empty. Linked routines and habits count separately when both are scheduled, as disclosed; skip removes the routine from the denominator.
- Priorities may reference any own active task; choosing one does not alter its deadline or schedule. Completed saved priorities retain their place until edited, while deleted/archived tasks disappear from display. Only tasks due or scheduled on the date contribute to progress. Settings/date-priority history currently loads together without pagination.
- External calendar synchronization, notification delivery, AI generation, focus/wellness logging and cross-feature analytics remain their later stages. Stage 3B is ready for user approval after hosted checks. Stage 3C has not started.

#### Final review · November 20, 2026

- Fixed a local-midnight preview cache bug. A selected future routine projection could remain rendered with enabled checkboxes when that date became today, before canonical occurrences loaded. Included the account-local current date in the projection cache dependencies, so only saved current-day checklists become editable. Reproduced the failure in an isolated browser component with an unchanged workspace; the same test passed after the fix.
- Added a portable regression for future preview expiry, no fabricated occurrence/progress, and appearance of a subsequently loaded saved occurrence. All 72 automated tests passed, including prior feature/database policy regressions. Strict TypeScript and the production bundle passed; the initial-chunk advisory remains approximately 709 kB / 206 kB gzip.
- Reran local Edge demo workflows for due/overdue sections, scheduled-task completion, task-screen navigation, two-way routine/habit check-offs, original calendar editing and goal links, chosen priority order after reload, hiding/collapsing without changing progress, previous/next/Today date controls, future read-only previews, date-aware quick add, date reload and existing module routes. Verified original task ID/deadline preservation, no browser exceptions, widths 320/390/768/1440, priority dialog bounds, and visually inspected phone dark layout. Production preview retained sign-in protection, password-reset entry and no demo access. These browser checks use isolated local fixtures; they do not exercise the user's hosted account.
- Attempted the existing temporary Oxlint both normally and outside the sandbox. Windows Application Control blocked its native binding, so lint could not run in this review. There is no repository lint script. The earlier successful lint result remains historical; do not describe this review's lint as passed. No dependency/configuration changes or application-control bypass were attempted.
- Remaining manual checks: confirm the hosted account retains priorities, collapsed/hidden sections and activity updates after refresh/sign-out/sign-in; check real phone touch behavior and separate-account isolation if not already tested. No additional SQL is required for this correction. Stage 3B is ready for approval with the lint environment limitation recorded; Stage 3C is not started.

### 3C · Progress history and analytics

#### Completed

- Added lazy Analytics navigation under Goals and profile settings. Weekly/monthly presets and inclusive custom ranges (up to 366 days, capped at today) drive task completions, on-time comparisons, routine step rates, habit consistency, category summaries and daily/weekly/monthly activity charts. Exact-value tables, labeled/differently styled chart lines and keyboard-scrollable phone plots provide alternatives to color-only charts. Invalid ranges and missing denominators have explicit states.
- Added `202611200001_progress_analytics.sql` with owner-scoped completion facts, an owner/task key and composite foreign key, RLS, an invoker capture trigger and `analytics_task_records`. New completions capture deadline/category/title/timezone/local date; metadata edits do not rewrite them. Reopening retracts a completion, re-completing makes one new current fact, and deletion cascades. Existing completed tasks are backfilled as real completions with unknown original deadlines, excluded from on-time calculations. The compatible task wrapper returns canonical facts atomically.
- Routine rates use actual non-skipped snapshot steps, reporting skipped/fully completed checklists separately. Missing historical occurrences are unknown, not created or assumed failures. Habit consistency respects historical rules and actual weekly quotas, excludes rest days, and separates unfinished today/open weeks/custom boundary weeks from finished-period percentages. Newly started weekly habits cap targets to available scheduled dates.
- Reused current goal/milestone helpers for clearly labeled current snapshots; numerical history charts use actual retained logs/opening balances and begin no earlier than goal creation. Other goal types display saved event history without inventing past percentages. Linked task/habit/routine/goal records open their original screens; completion updates shared state and recalculates charts.
- Added portable `weeklyStatistics` with schema version, definitions, denominators, current goal/milestone state, separate activity/category units, open periods and unavailable/null contracts for future focus, screen-time, mood and sleep metrics. The user can download this current-week JSON locally; no AI provider or Stage 4A functionality is implemented. There is no combined life score.

#### Verification

- Passed all 88 automated tests, including 16 new analytics domain/PostgreSQL checks and every prior module regression. Covered empty/range errors, future clamping, captured vs unknown deadlines, reopening/deletion, immutable metadata/timezones, timestamp equivalence, partial/skipped routines, four-per-week targets, rest days, historical habit rules, new accounts/partial weeks, end-of-week creation, bucket/category totals, numerical history and pre-creation dates, all goal types, structured summary and owner/anonymous isolation.
- Strict TypeScript and production build passed. Analytics is a lazy chunk; the existing initial bundle advisory remains approximately 716 kB / 208 kB gzip. The temporary Oxlint run was attempted but Windows Application Control still blocks its native binding. Lint is not claimed as passed; no dependency changes or control bypass were made.
- Local Edge with simulated authentication and the actual migrations/RPCs in isolated PostgreSQL passed old-deadline exclusion, known 4/4 weekly habit consistency, weekly/monthly/custom/invalid date filters, exact chart tables, summary JSON download, immediate task/routine completion updates, captured on-time results after deadline editing, original source links, numerical history/reload, profile entry, a second account's honest empty state, and no unexpected API/browser errors. Verified widths 320/390/768/1440 and visually inspected desktop light/phone dark. Live hosted records were not accessed.

#### Remaining setup and known limits

- Run only the new `202611200001_progress_analytics.sql` once after earlier successful migrations, then restart/refresh Align. Earlier successful dashboard/goal queries must not be repeated. No new environment configuration is needed. Follow the README Stage 3C manual checklist with the real account; hosted persistence/cross-device behavior remain manual verification.
- On-time percentages cannot reconstruct original deadlines for older completions. Counts reflect retained current completion records; reopening/deleting retracts them. Historical category metadata for backfilled tasks is the current retained metadata. Snapshot task dates retain their recorded timezone; routine/habit dates retain stored local dates; goal log dates use the current account timezone.
- Habit headline consistency excludes unfinished/partial periods, so a new account or current week with only weekly habits may correctly show “Not enough data.” Its in-progress check-ins remain visible below. Routine coverage is limited to saved occurrences. Current goal/milestone snapshots are not historical reconstructions. Numerical corrections retract removed entries.
- History currently loads with the workspace without pagination; custom analytics ranges are limited to one year for computation. Future health/focus metrics remain unavailable rather than fabricated. Stage 3C is ready for approval after hosted setup/manual checks, with the lint environment limitation noted. Stage 4A has not started.

#### Final review · November 21, 2026

- Reran all 88 automated tests successfully, including actual migrations, completion snapshots, date calculations, weekly habit targets, reopening/deletion and account isolation across the existing modules. Strict TypeScript and production build passed. Oxlint 1.94.0 completed successfully with no diagnostics across `src` and `tests`; the earlier Windows native-binding block did not recur. No further application errors were found, so this review makes documentation changes only.
- Ran local Edge against isolated demo records. Passed weekly/monthly/custom filters, invalid-range feedback, daily/weekly/monthly chart grouping and exact-value table access; quick add, captured on-time completion, original task link, completion retraction on reopening and shared Analytics state; profile entry and existing Tasks/Calendar/Routines/Habits/Goals routes. Verified phone/tablet/desktop widths 320/390/768/1440 and keyboard-focusable chart scrolling. No browser exceptions occurred.
- Verified the existing weekly download remains `.json`, parses as schema version 1 and contains the expected task count and unavailable/null future metrics. The user reported that Word displays this as code and explicitly deferred a readable format. That usability improvement remains a known, deferred task; no formatter or format change is included in this review. Preserve the structured statistics contract for future AI consumers.
- Production preview protected Analytics behind sign-in, retained password-reset entry and omitted demo access. Browser tests used local demo fixtures; PostgreSQL ownership tests were isolated, and live account/email actions were not performed. Earlier SQL-backed browser evidence remains documented above rather than being presented as a new live test.
- No new migration or environment setup is required for this review. If the analytics migration already succeeded, do not rerun it. Any remaining hosted persistence, separate-account and real-phone checks are in the README; already successful manual tests need not be repeated. The approximately 716 kB / 208 kB gzip bundle advisory, one-year range cap, retained-record history semantics and deferred readable export remain known limits. Stage 3C is ready for approval; Stage 4A has not started.

### 3D · Cross-feature verification

- Check rollups against saved records, including retries, edits, deletions, and different timezones. Verify that Today, Plan, Goals, and progress views agree.

## Stage 4 · AI assistant

### 4A · Assistant and data permissions

#### Completed

- Replaced the AI placeholder with a responsive chat screen: new/selected/deleted conversations, paginated message history, suggested prompts, keyboard/multiline input, loading/streaming/stop states, persistence feedback and reload/retry controls. Every assistant message identifies live AI, sample response or legacy provenance. Account history uses Supabase; labeled browser demo history stays separate.
- Added `202611210001_ai_foundation.sql` using the existing conversation/message/proposal records, plus request leases/usage counters. Added ordered positions, source-permission metadata, status/mode, retry deduplication and bounded history pages. Repeated completed requests return saved answers; failed attempts reuse the same user/assistant pair. Browser roles can read their own chats but cannot forge assistant messages, finalize requests or create/apply proposals. Checked RPCs create/delete conversations and save per-conversation privacy.
- Added a deployable Supabase Edge Function using a portable Fetch API handler and OpenAI Responses. Every call validates a user session through Auth; context queries run with that user's JWT/RLS. Only server-side request/finalization RPCs use the verified owner's ID with a secret/service key. Supported modern injected key dictionaries and legacy environments, with exact-origin CORS and server-side provider secrets. Modern secret keys are sent on `apikey`, not as user JWTs.
- Planning context is opt-in by source. Retrieval returns bounded basic preferences, open task titles/dates, the next seven days of expanded calendar titles/times, routine schedules, habit targets and goal titles/targets. Descriptions, notes, journal/wellness entries and step instructions are excluded. Recent history is independently controllable; earlier turns using revoked sources are excluded. Untrusted context is a user-role data envelope, separate from fixed system instructions.
- Sharing controls respond immediately and disable sending during saves. A failed save restores the previous selection and blocks sending/retry until corrected or reloaded, preventing accidental use of a source the user tried to turn off. Browser fault injection verified rollback, the explanatory error and send blocking before a successful retry.
- Mirrored versioned read-only Align AI instructions in PRODUCT_SPEC.md and the shared core, derived from the original specification's stated behavior (no separate verbatim prompt existed). Supportive plain-text advice, sustainable planning, no invented data/achievement claims and no unsaved-change claims are explicit. No planner tools, proposal generation or application exist in Stage 4A.
- Controlled cost/abuse with one active reply/account, five attempts/minute, fifty/day UTC, at most five attempts/request, 4,000-character input, bounded planning/history context, 1,200 output tokens / 8,000 text characters and 45-second timeout. Default model is `gpt-6-luna` with reasoning disabled; model configuration is server-side. Requests use `store:false`, no external tools and no automatic provider retry. Missing provider keys yield a persisted, clearly labeled sample without calling OpenAI.
- Added server TypeScript checking to the build and a separate `check:ai` command. Existing isolated database fixtures now include a non-browser server role so the real permission grants are tested. Kept the Analytics JSON download unchanged as requested.

#### Verification

- Passed 106 automated tests: 18 new AI domain/HTTP/streaming/PostgreSQL checks plus all 88 earlier regressions. Covered malformed/oversized input, consent whitelists, prompt/data separation and context bounds; expired/anonymous auth; exact-origin rejection; modern-key headers; stateless bounded provider requests; sample mode with no provider calls; stream chunk boundaries, non-stream fallback, incomplete output, provider failure and timeout; retry/cached-request/attempt ownership; rate caps; paginated ordering; forged assistant/proposal denial; private/foreign data exclusion; and deletion preserving tasks.
- Web and Edge/server TypeScript checks, production build and Oxlint passed. Initial bundle retains its existing approximately 716 kB / 208 kB gzip advisory; AI is a lazy chunk. No live credentials were used in verification.
- Local Edge exercised the actual Fetch handler and PostgreSQL RPCs with simulated Auth/provider traffic: incremental reply/loading and saved labels, opt-in authorized task retrieval, journal/description/other-account exclusion, refreshed history/privacy, provider errors with sanitized output, retry without duplicate user messages, source revocation, stop/retry, no-provider sample mode with zero upstream calls, conversation deletion preserving planner data and no proposals, signed-out protection and a separate empty second account. Verified 320/390/768/1440 widths and visually inspected desktop light/phone dark.

#### Remaining setup and known limits

- Apply only `202611210001_ai_foundation.sql` once after earlier successful migrations. Deploy the `align-ai` Edge Function using the README's beginner steps, and configure the allowed app origins. The CLI/Deno deployment runtime and live project were not available/authenticated here; code is deployable and locally tested, but hosted deployment is not claimed as complete.
- Without `OPENAI_API_KEY`, the deployed service offers labeled sample responses. Real replies require the user's OpenAI API project/key and available billing/credits, set only in Supabase Edge Function secrets. No provider account, live charge or live-model quality test was performed. Review spend/usage and follow the real-account checklist before approval.
- New planning sources default off; selected titles can themselves contain sensitive information, so the sharing UI explains this. History carries only bounded recent messages, and full older history is paginated for display. Conversation count/message/attempt caps and a 90-second stale-work lease are intentional limits. Stop/disconnect finalization is best effort; an interrupted pending reply may need a short wait before retry.
- Provider text is plain, escaped text; no Markdown/HTML renderer or attachment support. Exact context is a limited snapshot, not full records. The sample is static and explicitly not personalized analysis. No provider streaming/moderation/answer-quality guarantee is claimed beyond the implementation and fixture tests; users should review advice.
- Stage 4A is ready for hosted setup/manual review. Stage 4B has not started; proposal generation, editable previews, approved saves and the weekly AI review remain their later stages.

#### Stage 4A review · November 21, 2026

- The user reached sample replies after working through hosted setup and chose to enable live AI later. Repeated replies to different questions are expected sample behavior, not a provider defect. Hosted setup was not independently accessed in this review. Do not rerun successful SQL or redeploy the unchanged server function; the review changes only frontend chat and documentation.
- Fixed auto-create/send continuing after the new conversation failed to load. It now preserves the draft, blocks sending and recovers through reload. Disabled conversation switching while loading history to keep pagination attached to the selected conversation. Added a visible explanation of repeating sample replies and corrected the README deployment command to use `--remote=YOUR_PROJECT_REF`, matching the user's CLI diagnostic.
- Re-ran all 106 automated tests successfully, including AI authentication/context/RLS/rate limits/streaming failure fixtures and earlier task/calendar/routine/habit/goal/dashboard/analytics regressions. Web/server type checks, production build and Oxlint passed; the existing initial-bundle size advisory remains.
- Ran the app in local Edge with separate disposable browser demo storage. Fault-injected first-load failure: zero send calls, draft retained, send blocked, then reload/retry succeeded. Verified suggested prompts, repeated sample replies, saved sharing choices/history after refresh, 60-message pagination, loading locks, confirmed deletion, existing task completion and refresh persistence, earlier screen navigation, 320/390/768/1440 widths and no browser exceptions or provider/service calls. These browser checks do not prove hosted account persistence or live-model quality.
- Smoke-tested the production bundle in Edge: opening the protected AI route without a session shows sign-in, and a stale browser demo flag cannot bypass the production demo restriction.
- Remaining manual checks: with the real account, refresh and sign out/back in to reopen saved chats, save/reopen sharing settings, delete a disposable chat while keeping planner records, and verify a separate account cannot see its history. Live provider setup, streaming, answer quality and billing checks are explicitly deferred; no credentials or charges were used here. The Analytics JSON export remains unchanged as requested. Stage 4A is locally reviewed and ready for approval with those hosted checks outstanding. Stage 4B has not started.

### 4B · AI routine and goal generation

#### Completed

- Added Generate with AI to the routine library and Create Goal with AI to Goals. The generator collects a description, experience/products/preferences, optional target date and weekly available time. Planning context is opt-in by source; earlier chat history is excluded. The user can reopen saved drafts, edit all fields, exclude individual suggestions, reorder/add/remove routine steps, choose weekday-specific instructions or a shorter checklist, save draft changes, reject or explicitly approve.
- Added bounded, strict schema-version-1 routine/goal plans and matching JavaScript/PostgreSQL validation. Goals include measurable success criteria, milestone dates, task deadlines/estimates, optional habit/routine suggestions, weekly time estimates and explicit assumptions. Existing numerical, consistency and outcome rules remain intact. The short routine replaces the full checklist; it does not create a duplicate daily requirement.
- Extended the authenticated `align-ai` service with a dedicated generation operation using Responses structured outputs. Reused opt-in authorized context, no journal/wellness notes, server secrets, owner authentication, 45-second timeout, profile-serialized request leases, five attempts/minute and fifty/day limits. Generation allows at most 6,000 output tokens and validates the full response before saving a draft. Chat remains read-only. Without a provider, generation returns one labeled editable example without interpreting the request or making a provider call.
- Added `202611220001_ai_generation.sql`: proposal versions/provenance/results, atomic message-plus-proposal finalization, checked draft editing/rejection, and owner-scoped approval with canonical linked records. Planner writes happen only after explicit confirmation. Generated IDs originate in the database; whole-transaction rollback prevents partial saves. Repeat approval returns the same record IDs. Excluded milestones leave their selected tasks directly linked to the goal. Goal achievement and numerical progress are never invented.
- Added confirmation and practical undo: archive only created records if their saved versions are unchanged and there is no completion, scheduling or outside use. Preserve history, reject unsafe undo, and prevent reapplication of undone proposals. Demo drafts/results/records are persisted together in the separate demo workspace. No external synchronization, calendar generation, generalized action tools or Stage 4C work was started. The user's Analytics JSON export and deferred live-key setup remain unchanged.

#### Verification

- Passed 129 automated tests: 23 new structured-plan/domain/HTTP/PostgreSQL checks plus the earlier 106 regressions. Tested routine/goal schemas, shorter/day-specific steps, calendar dates, habit quotas, all goal target types, strict model requests, sample mode with zero upstream calls, malformed output, auth/input rejection, schema equality, edited/stale proposals, linkage, repeated approval, rejected proposals, account isolation and safe undo. Injected a database failure after habit creation and verified the entire approval rolled back with the draft still pending.
- Browser verification used local Edge with real migrations/RPCs and simulated Auth/provider traffic: generation and authorized context, no planner writes before approval, editing and saved draft reopening, day-specific routine integration, selected goal/task/habit creation, refresh persistence, tasks in Plan, rejection, undo, signed-out protection and an empty second-account proposal list. Layout checks passed at 320/390/768/1440 px; inspected desktop light and phone dark. A separate browser-only demo checked linked creation, refresh persistence, repeat approval and undo with no service/provider calls.
- Web/server type checks, production build and Oxlint passed. The initial bundle is approximately 734 kB / 214 kB gzip with the existing size advisory; the generator screen is lazy-loaded. No real account credentials, provider keys, paid API calls or hosted writes were used in local verification.

#### Remaining setup and known limits

- Run only the new `202611220001_ai_generation.sql` once after earlier successful migrations. Redeploy the existing `align-ai` function because server code changed. Keep the existing publishable configuration/origin settings; an OpenAI key remains optional. Do not rerun Stage 4A or earlier SQL if it already succeeded. README contains beginner setup and manual checks.
- Test real-account persistence, separate-account isolation and the routine/goal approval checklist after setup. Live model quality, true provider latency/refusal behavior and billing remain unverified and explicitly deferred until the user enables live replies. Examples do not personalize the user's request. Approving selected examples deliberately creates user-reviewed template content; no records are automatically seeded.
- The latest 100 proposals are listed. Generation shares the existing conversation/message/attempt limits and a 90-second stale-work lease. Failed/stopped generation may need a brief wait before retry; a completed retry returns the existing proposal. Draft changes require Save draft or confirmation before closing. Approval creates new records rather than matching/deduplicating independently generated similar suggestions; exclude existing work in the preview. Undo archives, it does not permanently delete, and stops if records changed or are in use. Deleting an associated AI conversation removes proposal history and undo controls but keeps planner records; the confirmation now discloses this.
- A routine has the existing one preferred time in the account timezone; weekday steps and optional shorter checklists are supported. Approving the shorter version stores only that chosen checklist. Reminder delivery and broader AI planning remain later stages. Stage 4B is ready for hosted setup and manual approval after local checks; Stage 4C has not started.

#### Stage 4B review · November 24, 2026

- Reviewed the original specification, current generation/approval implementation and the user's rejection test. Keeping the rejected goal in the preview is expected: it remains read-only history and creates no planner records. Added an explicit rejected/no-records-created explanation and direction back to the generator, preserving the existing behavior.
- Found and fixed a shared-validator gap: JavaScript's `in` operator admitted undeclared prototype-named fields or inherited required values. Added a regression that failed before the fix; own-property checks now reject them. PostgreSQL already independently rejected undeclared keys, so the gap did not permit unvalidated planner creation. Verified the same malformed-field case through the approval RPC.
- All 130 automated tests passed, including earlier task/calendar/routine/habit/goal/dashboard/analytics/chat regressions, same-account approval, cross-account denial, transaction rollback, repeat approvals and rejection/undo. Web/server TypeScript, production build and existing Oxlint checks passed. The approximately 734 kB / 214 kB gzip initial bundle advisory remains nonblocking.
- Ran the app in local Edge with disposable browser-demo storage: rejected goals stayed visible/disabled with no planner writes or approval controls after refresh; edited drafts and excluded suggestions persisted; edits reset consent; approval retries did not duplicate records; undo archived only created records; a shorter routine produced one chosen checklist in the existing library. Also verified task completion/refresh, Today/Calendar/Habits/Analytics navigation, existing sample chat and responsive light/dark previews at 320/390/768/1440 px. No service/provider calls or browser exceptions occurred. These are demo checks; database/Auth/provider fixtures and hosted behavior remain distinct.
- The production bundle also passed its Edge smoke check: protected Routines requires sign-in and stale browser demo state does not expose demo entry or generation controls.
- No SQL migration changed or was added. If Stage 4B SQL already succeeded, do not rerun it. Redeploy the same `align-ai` function once to include the shared-validator fix, then restart/refresh Align for the clearer rejected preview. No new environment values, provider key or billing setup is needed. The user reports working sample generation/rejection; this review did not independently access the hosted project.
- Remaining manual checks, only if not already completed: real-account saved draft/approved record persistence after sign-out/in, a second account's isolation, and undo on a disposable untouched proposal. Live AI remains explicitly deferred; its personalization, actual provider streaming/latency/quality and billing are unverified. Existing proposal/history limits and archival undo semantics remain documented above. Analytics JSON stays unchanged. Stage 4B is locally reviewed and ready for approval with remaining hosted checks noted; Stage 4C has not started.

### 4C · AI daily planning and smart scheduling

#### Completed · AI daily planning and smart scheduling

- Added all eight requested actions to AI: Plan my day/week, Find time, Break down a task, Reschedule unfinished work, Prioritize, Simplify an overloaded day, and Quick capture. Header capture works across navigation. The chronological, editable timeline includes reasons, individual selection, saved drafts/history, explicit confirmation, rejection, stop/retry and availability recheck. Calendar links focus the saved date; the All Tasks deep link exposes captured future/undated tasks. Fixed a narrow demo-header overflow while retaining its mode label.
- Added a deterministic availability engine and validated scheduling preferences for workdays/hours, sleep, breaks, gaps and daily task/routine time. It uses canonical expanded events/recurrences, original task IDs/deadlines/estimates/priorities, active linked goal targets, timed routines and reserved capacity for untimed routines. It never moves fixed commitments. Only explicitly chosen unfinished nonrecurring task blocks can move; they retain event/task IDs. Unscheduled work and conflicting edited times get explanations rather than automatic overlaps. Existing deadlines are preserved.
- Rules-based capture extracts supported relative/weekday/ISO dates, durations, categories, optional explicit times and task/event prefixes, including the requested groceries/chemistry/internship example. Ambiguity and assumed 30-minute estimates are disclosed. Breakdown appends selected canonical subtasks, and priorities update the source task. New timed tasks create one task plus its linked block. Goal completion/progress, routine/habit completion and Analytics calculations remain unchanged.
- Added authenticated `operation:schedule`, bounded optional strict model intents and independently consented planning context. Deterministic rules choose final times; models cannot overwrite timestamps or move fixed records. No provider is required for actual rules-based plans. Saved sleep settings, descriptions, journals and wellness notes are excluded from model inputs. Requests share the existing 5/minute, 50/day and retry/lease limits, with stable action/input hashes and cached results. Live API setup remains deferred.
- Added `202611240001_smart_scheduling.sql`: owner-RLS scheduling defaults, bounded current context, version-2 proposals, private finalization and atomic checked approvals. Profile/task/event locks, source versions, original deadlines, work/rest constraints, daily capacity and the final selected conflict graph are checked before writes. Repeated approvals return the same IDs; partial approvals keep unselected originals occupied. Generation-only RPCs are guarded from schedule payloads, and their old implementation is private. A calendar write failure rolls back newly captured tasks and proposal application together. No Stage 4D work was started; the deferred Analytics JSON report remains unchanged.

#### Verification

- Passed 156 automated tests: the prior 130 regressions plus 26 scheduling domain, service and PostgreSQL checks. Covered day/week/find/simplify capacity, fixed/routine/break protection, explicit-date capture, DST gaps/repeated hours and quarter-hour zones, original task linkage/deadline preservation, selective capture/subtasks/priorities, stale/foreign/anonymous denial, direct-settings/legacy-undo bypass denial, newly introduced conflicts, unchecked originals, atomic rollback and multi-block old-slot exchanges. Model tests use stubs with strict intent schemas and opt-in context; no paid provider calls or real credentials were used.
- Local Edge used separate demo storage through the normal app: global capture and scheduling defaults, task/event creation only after approval, All Tasks links, editable conflict detection, saved draft/refresh, linked task blocks, approved moves preserving IDs/fixed meetings/deadlines, selected subtask creation, priority changes, weekly rejection, and previous feature navigation. Verified 320/390/768/1440 widths and light/dark previews with no browser exceptions or service/model calls. These checks do not independently verify hosted Supabase sessions/writes.
- Web/server type checks, production build and existing Oxlint checks passed. Production Edge verified sign-in protection for AI/capture routes and ignored stale demo flags, with no demo entry. The initial bundle retains a size advisory (approximately 759 kB / 222 kB gzip); SmartPlanner is lazy-loaded. Shared functions use portable dates/instants/Intl and the same backend contracts for eventual native clients.

#### Remaining setup and known limits

- Run only `202611240001_smart_scheduling.sql` after already successful earlier migrations, then redeploy the existing `align-ai` function and restart/refresh Align. No new frontend credentials or provider/billing setup is needed. Follow the README real-account checks for persistence, separate accounts and approval with changed calendar data. Hosted deployment and live model quality/latency/billing remain unverified.
- Plans cover 1–7 future dates with one same-day working window, 15-minute placement starts and contiguous 5–480 minute blocks. Context shows up to 100 open tasks, 30 selected tasks/moves, 100 eligible flexible blocks and at most 500 calendar occurrences. Oversized context is rejected rather than silently dropping commitments. Large tasks need breakdown; longer shifts, automatic chunking and moving recurring/all-day/fixed entries are not offered.
- Untimed routines reserve their estimated minutes but need a preferred time to protect a specific slot. Overdue tasks retain their actual deadlines with a warning. Capture grammar is intentionally limited in rules mode: unsupported phrases require manual date/time review; missing duration assumes 30 minutes. Events outside working/rest constraints need edited preferences/times or the ordinary Calendar editor. Saved previews are snapshots; Recheck availability or regenerate after changes. Approval always rechecks fresh records.
- Only selected changes are applied once; unselected changes stay unsaved. Undo of scheduling changes is not automatic: edit the actual task/calendar record through its normal screen. Proposal/context histories are capped; deliberate new capture requests can create similar records, so review for existing work. Rules-based planning consumes the existing request allowance, including retries. No external calendar sync, notifications, wellness analysis or Stage 4D weekly review is implemented. Stage 4C is ready for hosted setup/manual approval after local verification.

#### Stage 4C browser review · November 30, 2026
- Exercised the normal app entry in isolated headless Edge with separate demo storage and a fixed test clock. The user's hosted account, browser session and planner records were not accessed. No external service or provider calls occurred.
- Passed capture of the three requested example tasks (no unintended calendar entries), explicit event capture, one-task day and week planning into the earliest suitable 9am opening, multi-task weekly planning, overload explanations, visible conflict/disabled approval, edited draft persistence after refresh, original task linkage/deadline preservation, approved block movement without duplication or changes to fixed events, selected edited subtasks, priorities without completion, rejection and read-only applied previews.
- Fresh availability rechecking detected a commitment saved after the draft and blocked unsafe approval. This used a newly saved commitment in the same isolated workspace; a two-tab hosted session was not independently exercised. Verified 320/390/768/1440 widths in light/dark modes, visually inspected a phone preview, and opened Today, Calendar, Routines, Habits, Goals and Analytics without browser errors.
- All 156 automated tests passed again, including actual-migration PostgreSQL rollback, ownership and anonymous-denial checks. No application code changed, so build/lint results above remain the latest results rather than new runs. No new architecture decision or migration was required. Hosted sign-out/sign-in persistence, live two-account/browser isolation and paid AI behavior remain unverified by this review. Stage 4D remains unstarted.

#### Stage 4C final review · November 30, 2026
- Re-ran all 156 automated tests successfully with zero failures/skips. Web and Edge/server TypeScript checks and the production build passed. Retained the nonblocking initial-bundle advisory: 759.19 kB / 222.27 kB gzip; SmartPlanner remains lazy-loaded. The installed Oxlint could not start because Windows Application Control blocked its native binding, including outside the restricted runner. This is an environment limitation, not a passing lint result or a reported source diagnostic. Earlier successful lint evidence remains historical. Tooling and Windows security settings were not changed.
- Ran the app again in isolated Edge through its normal entry: capture generates previews before writes, approved tasks/events persist after refresh, single-task day and week plans find the earliest eligible slot, rejected previews create nothing, edited overlaps visibly disable confirmation, and approved free blocks reference the original task with its deadline intact. Opened Today, Tasks, Calendar, Routines, Habits, Goals, Analytics and AI; verified widths 320/390/768/1440 in light/dark modes with no browser exceptions. Verified the new production build requires sign-in and prevents stale demo flags from exposing AI/capture. Previous broader browser review above additionally covers rescheduling, subtasks, priorities and fresh availability checks; no runtime source changed between reviews.
- No application defects were reproduced and no code/schema/environment changes were needed. Updated AGENTS.md with single-task planning, task-versus-block semantics and honest review evidence requirements. No new migration or function deployment is required by this review. If the existing Stage 4C migration/deployment already succeeded, do not repeat setup. User-reported hosted tasks are visible in All Tasks; this review did not independently use the hosted project or any real credentials/provider calls.
- Remaining manual checks are limited to the actual hosted environment: verify an approved task/block survives sign-out/in, a second account cannot see it, and a commitment added in another signed-in tab is caught by Recheck availability. Live provider quality/cost checks remain deferred. Existing capture grammar, seven-date/single-work-window/context limits, capped requests, no automatic schedule undo and Analytics JSON usability limits remain unchanged. Stage 4C is locally reviewed and ready for approval with the lint/hosted limitations recorded; Stage 4D remains unauthorized.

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
