# Align MVP release report

Reviewed December 5–6, 2026. **Local release preparation passes. Public deployment and hosted acceptance are pending.** The working web application was preserved; native implementation and live AI were not enabled. This report distinguishes implemented code, isolated fixtures, browser-demo evidence and checks that still need the real hosted environment.

## 1. Implemented features

The following have working implementations and relevant passing automated coverage. This is not a claim that every behavior has been retested on every real device or hosted account.

| Module | Implemented behavior | Evidence and remaining verification |
| --- | --- | --- |
| Authentication/account | Email signup, login, logout, password recovery, account/onboarding route gates and saved profile/preferences | Existing Auth/service fixtures; production protected route returned sign-in. Actual target-domain emails and two real accounts need hosted acceptance. |
| Tasks/projects | CRUD, complete/archive, subtasks, recurrence facts, categories, priorities, search/filter/sort, projects and confirmed project-with-tasks deletion | PostgreSQL/domain regressions, including ownership, rollback, persistence and linked records. |
| Calendar | Day/week/month/agenda, timed/all-day/repeating events, exceptions, category colors, reminders, conflict checks and canonical task blocks | SQL/portable parity tests, DST/precision/recurrence/conflicts; earlier demo CRUD retained as historical evidence. No external calendar sync. |
| Routines | Builder/templates, ordering/day-specific steps, dated snapshots, history, skip/complete and habit links | SQL/domain tests cover distinct occurrences, history preservation, dates/timezones and duplicates. |
| Habits | Boolean/numeric/duration tracking, quotas/rest days, revisions, streak/history/statistics and routine links | Actual-log calculation and owner/RPC regressions; no daily requirement invented for weekly quotas. |
| Goals | Three goal types, milestones, linked tasks/habits/routines, logged numeric progress, history and explicit outcome completion | SQL/domain tests including preparation vs achievement, task reopening/scheduling and linked-date deduplication. |
| Today/Analytics | Shared canonical records, date selection, editable priorities, collapsible/hideable sections, real statistics and accessible chart data tables | Dashboard/analytics tests and fresh loaded-screen checks. Historical task/goal displays can reflect current saved state, as disclosed. |
| Assistant/proposals | Labeled premade chat examples, conversation persistence, editable routine/goal drafts, deterministic scheduling/capture, reviews and selected atomic approval | Service/schema/PostgreSQL tests cover privacy, grounding, stale writes, approval/rejection/undo boundaries, retry leases, rate caps and duplicate prevention. Live model personalization is intentionally unavailable. |
| Focus/manual screen time | Timestamp-based timer, pause/recovery/confirmation, history/analytics/links, optional local sound, calendar plans and manual distraction tracking | Existing time-jump, SQL, duplicate/stale-state and midnight/DST tests. Real device sleep/audio behavior still needs hardware evidence. |
| Wellness | Dated check-ins, private searchable journal, breathing/relaxation controls, optional Today card and Overwhelm planning handoff | SQL/service/domain privacy tests, numeric-only consent boundaries, journal isolation and timestamp exercise arithmetic. No diagnosis or treatment claims. |
| Reminders | Owner-scoped in-app history/read/dismiss/open/snooze, preference categories, quiet hours, account-zone scheduling, source cancellation and deduplication | SQL/domain fixtures and existing foreground lifecycle tests. Optional OS/browser alerts have separate permission/delivery limits. |
| Mobile/PWA | Responsive navigation/forms/dialogs, touch rules, connectivity/error states, manifest/icons, public-shell precache and explicit updates | Fresh 13-screen checks at 320/1440 widths, production Auth/update check; earlier broader layouts/PWA outage evidence remains dated in the plan. Phone installation is not established by these tests. |
| Private data controls — new | Owner-only JSON export and recent-password-confirmed hard account deletion | Eighteen new tests and isolated component layout/disabled-confirmation checks; requires the new migration and `align-account` deployment before hosted use. |

## 2. Partially implemented or deliberately deferred

- **Real AI:** coming soon for initial release, by explicit user choice. Premade examples are not personalized model replies. Rules-based planning and supported capture patterns work without a provider; they do not parse every possible natural-language request. No provider key/billing was configured and no live provider-quality claim is made.
- **Notifications:** in-app reminders reconcile while the app is active/visible and on return. Optional browser alerts require permission and remain best effort. Closed-browser/background/native push, alarm guarantees and a server push-delivery worker are not implemented.
- **Screen time/native:** manual records and personal goals only. No device-wide measurement, app blocking, widgets or health integrations. No iOS/Android native build or app-store release.
- **Offline:** cached public application files can reopen; authenticated records/saves still require connectivity. No private response cache, offline write queue or automatic replay.
- **Export:** structured JSON, including private application records, rather than Word/PDF. No import/restore feature. Self-service is capped at 100,000 rows / 20 MB of serialized table content and three exports per hour; larger complete exports require operator assistance. Concurrent cross-table edits are not guaranteed to form a historical snapshot.
- **External integrations:** Google/Apple/Outlook synchronization remains future work. Current calendar and focus plans are internal.

## 3. Known limitations and remaining release gates

No failing automated check or reproduced persistent regression remains in this review. That does not establish a bug-free product or an independent penetration test/WCAG certification.

- Initial bundle remains **822.48 kB / 241.91 kB gzip**, producing the existing nonblocking Vite size warning. Lazy feature screens are preserved. Measure actual low-end phone/network load before expanding the beta.
- Older Analytics JSON download remains unchanged at the user's request. Word shows structured data, not a formatted report.
- Account deletion requires the current password; social sign-in is not part of this MVP deletion flow. Network timeout can mean an operation finished without its response arriving: check saved state/sign-in before retrying. Never automatically replay approvals or deletion.
- User deletion cascades application rows and invalidates future sign-in. Existing JWTs can remain cryptographically valid until expiry; foreign keys prevent a deleted owner creating new records. Another device may temporarily display already-loaded content. Downloads and provider backups are not instantly erased. See [Supabase user management](https://supabase.com/docs/guides/auth/managing-user-data).
- Actual hosted migration application, Auth-admin deletion, private export download, target-domain email delivery, real cross-account UI and physical phone/PWA tests remain pending for this release. Existing dated hosted tests are not fresh Stage 6 evidence.
- Do not invite general users until a custom SMTP sender, support contact, privacy/retention notice, backup/restore responsibility and monitoring/incident contact are established. The built-in Auth sender is for development with restrictions; it is not a release email-delivery guarantee. [Supabase SMTP guidance](https://supabase.com/docs/guides/auth/auth-smtp).
- Accessibility implementation includes native controls/dialogs, labels, visible focus, chart tables, reduced motion and touch/scroll rules. Full keyboard journeys, VoiceOver/TalkBack/NVDA and large-text/zoom checks on target hardware remain beta gates; no formal accessibility score is asserted.
- No database load/concurrency soak or large-account benchmark has been completed. Existing feature limits fail explicitly; history pagination and growth limits vary by module.

## 4. Actual verification results

| Check | Fresh result | Scope |
| --- | --- | --- |
| `npm.cmd run check` | Passed | Pinned project linter, all tests, both TS projects, production/PWA build and release script |
| Automated tests | **263 passed**, zero failed/cancelled/skipped | Real migrations in isolated PGlite plus portable calculations and simulated Auth/provider/browser adapters; eighteen new privacy tests |
| TypeScript | Passed web and Edge/server projects | Strict compile checks, not runtime/hosted evidence |
| Lint | Zero diagnostics; 90 files / 96 rules | Pinned Oxlint 1.94.0 now installed through the project/lockfile |
| Dependency advisories | Zero reported vulnerabilities in production-only and full dependency audits | npm advisory snapshots during this review; not proof of no undisclosed vulnerabilities |
| Production build | Passed; 28 precached public files | `dist` output; existing size advisory above |
| Release assets/config | Passed; 24 text assets scanned | Revalidation configuration, demo/live-AI gates, manifest/worker presence, recognized private-key/privileged-JWT patterns absent. This is a bounded scanner, not an exhaustive secret detector. |
| Edge dashboard bundles | Both generated and validated | Single complete module each, no unresolved imports, Auth gate retained, AI release-provider guard retained. Ignored server files were not published. |
| Browser routes/layout | All 13 loaded screens passed at 320 and 1440px | Local demo: Today, Tasks, Calendar, Goals, Routines, Habits, Analytics, Wellness, Focus, Screen time, Overwhelm, AI and Review; 26 checks without page-wide overflow |
| Settings/privacy UI | Passed 320px layout, scrolling, focus/autocomplete and disabled deletion with empty confirmation | Existing settings demo disclaimer plus an isolated non-demo component fixture. Fixture removed after use. No real password submission, private export or account deletion was performed in the browser. |
| Production authentication/PWA | Protected Goals hash showed sign-in, no demo entry; public files ready; waiting update applied only after confirmation; no console errors in that production check | Separate local production preview served with the configured global security headers; not a deployed Vercel header test or a real-phone installation |

The new privacy suite verifies: caller validation before JWT AMR inspection, recent password proof, caller-derived deletion target, body/origin/header checks, no upstream credential/detail leaks, isolated memory-only reauthentication, no deletion after failed password/identity change, account switches before/after submission without signing out the newly selected account, uncertain-failure recovery without retries, minimal export metadata, complete allowlist coverage for **44 owner-scoped application tables**, RLS on all of them, anonymous denial, owner separation, export limits and oversized-export rejection. Linked project/goal/milestone/task/calendar/routine/habit/conversation fixtures cascade away when their Auth owner is deleted while a second owner's task remains. Auth deletion HTTP itself is simulated; hosted behavior still needs a disposable-account check.

A transient development hot-reload error occurred while a newly added component prop and its caller were being edited in separate updates. Reloading the completed source resolved it; subsequent settings and isolated-component checks passed. It is not counted as a clean console history for that entire development tab. Final production checks and isolated privacy form had no console errors. No normal account records, permissions, provider settings or Windows security settings were changed. The review-created production preview was stopped; the user's development server was preserved.

The production UI smoke preceded the final account-switch adapter guards. Those guards passed the final simulated-adapter regressions, lint, type checks and production build; they were not exercised through a real hosted account or a second browser UI.

## 5. Deployment status and setup

**Not publicly deployed.** No Git remote/Vercel project is configured in this checkout, no hosting account was linked and no public URL was generated. No paid plan was activated. Deployment configuration and beginner instructions are ready in README.md.

Before hosted acceptance:

1. Apply only new `supabase/migrations/202612050001_account_privacy.sql` to an already up-to-date project. New projects need all migrations in filename order. Do not repeat successful earlier migrations.
2. Run `npm.cmd run bundle:functions`. Update `align-ai` from its ignored dashboard bundle and deploy new `align-account` from its own bundle, using the documented Auth/gateway settings. Do not add a provider key or turn on live AI.
3. Configure only Supabase HTTPS URL/publishable key and `VITE_ENABLE_DEMO=false` as public Vercel build variables. Keep admin/provider credentials server-side in Supabase.
4. Link the Vercel project, create an approved HTTPS preview, set exact Edge allowed origins and Auth callback/Site URLs, and configure the custom email sender.
5. Complete the hosted beta gates below. Verify actual host headers/MIME/CSP, production demo exclusion, offline public-shell boundaries and old-tab update/rollback behavior before promoting production.

GitHub CI is configured with public placeholders and no credentials, but has not run on GitHub. Windows previously blocked the Supabase CLI, so reproducible dashboard bundles remain the fallback. `.vercelignore` also excludes ignored credential/artifact files from CLI uploads.

## 6. Estimated ongoing costs

Planning estimates in USD, checked against official pricing during this review. Actual bills depend on usage, region, plan changes and selected email/domain services; no spending commitment is made.

| Service | Initial estimate | Conditions |
| --- | --- | --- |
| Supabase | $0 for a small test within Free limits; Pro from $25/month | Free includes 500 MB database and may pause after inactivity; paid usage/extra projects can add cost. [Supabase pricing](https://supabase.com/pricing) |
| Vercel | $0 Hobby only where eligible; Pro starts at $20/month plus applicable usage/seats | Hobby is personal/non-commercial; a commercial MVP needs a suitable plan. [Vercel pricing](https://vercel.com/pricing), [Hobby restrictions](https://vercel.com/docs/plans/hobby) |
| AI API | **$0 while disabled** | Current examples/rules make no model-provider call. Future live activation needs separate authorization and a fresh model/usage budget. |
| Email, optional domain, monitoring | Provider dependent; excluded from base estimate | Choose and verify a sender before beta. No email subscription/domain purchase was made. |

A small eligible personal test may have $0 platform base cost. A one-project Supabase Pro plus Vercel Pro setup starts around **$45/month before extras/usage/tax**; that is a planning scenario, not a measured bill. Enable spending controls and inspect usage weekly before scaling.

## 7. Recommended beta testing plan

Start with the owner and one disposable second account on the HTTPS preview; then invite roughly 5–10 trusted testers for a week. Use synthetic journal/wellness data at first. Collect issue reports with screen, steps, expected/actual result, date/timezone, device/browser and a redacted screenshot. Do not request passwords, exported private files or tokens in reports.

| Gate | Steps / expected result |
| --- | --- |
| Setup/auth | Confirm signup email on the actual host, finish/skip onboarding, save name/timezone, refresh, sign out/in, then recover a password through its email. No owner demo entry in production. |
| Account isolation/privacy | Account A in a normal browser, B in a genuinely separate profile/context. Create distinct test planner/journal records; each sees only its own. Check exported JSON contents locally, without sending it to chat. Delete **only** a disposable account after explicit confirmation, verify its sign-in fails and the other account remains. |
| Connected daily work | Create a project/task/subtask, schedule its existing task ID, move the block without changing its deadline, complete from Today, then refresh and compare Tasks/Calendar/Analytics. Test a repeat across dates and a DST boundary when applicable. |
| Routines/habits/goals | Check a day-specific routine step linked to a habit, confirm no duplicate log, verify another date stays independent and history survives template edits. Test a weekly quota/rest day and all three goal types; preparation must not confirm an outcome. |
| Proposals | Generate a premade routine/goal example and a rules-based schedule; edit/select/reject before approval. Rejection creates nothing; explicit approval creates canonical records once even after retry/refresh. Check conflicts, one selected task and exhausted capacity. No live-AI claim. |
| Focus/wellness | Start/pause/resume across navigation/refresh and a second tab; return after real device sleep, explicitly confirm completion once, compare Analytics. Check journal search/edit/privacy and breathing pause/reduced motion. |
| Reminders | Explicitly enable selected in-app categories, test a near-future deadline, read/open/dismiss/snooze, change/delete the source, test quiet hours and a timezone change. Browser permission is optional and closed-browser delivery is not promised. |
| Phones/accessibility | Real iOS Safari and Android Chrome: install/relaunch, sign-in/recovery, soft keyboard, rotation/notches, long dialogs, calendar/checklist touch, text zoom, VoiceOver/TalkBack, permission denial, offline/reconnect and explicit app update with drafts. |
| Operations | Verify deployed headers, Auth/Edge error logs without private content, backups and a test restore procedure, support contact and privacy notice. Roll back a test frontend deployment safely. Review error/latency/cost reports before expanding invitations. |

Exit the initial beta only after no unresolved data-loss/security blocker, the hosted privacy flow and account separation pass, target email delivery succeeds, and phone core journeys have recorded evidence. Expand gradually rather than presenting local checks as launch certification.

## 8. Remaining native release work

Follow MOBILE_PLAN.md: a separate React Native/Expo development-build client is recommended; Capacitor is an alternative when fast reuse of the web presentation is the priority. Share audited domain/RPC contracts while replacing browser storage, navigation, notifications, lifecycle/audio and download adapters. Preserve the web app.

Remaining native work includes secure session storage and account/recovery links, real-device lifecycle/timer tests, a server push-delivery system and token lifecycle, iOS/Android permissions, Apple Screen Time entitlements/extensions, Android permitted usage/blocking approaches, widgets/health integrations if chosen, signing/developer accounts, privacy/store declarations, beta distribution and store review. No PWA installation provides these capabilities automatically, and none were implemented in Stage 6.

**MVP status:** ready to carry into supervised hosted acceptance after setup. Not yet verified or promoted as a public production release.
