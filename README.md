# Align

A connected life planner for turning tasks, schedules and longer-term goals into manageable daily actions.

**Portfolio project · local demonstration · React + TypeScript + Supabase**

Align brings tasks, calendar time blocks, recurring routines, habits, goals, focus tools and wellness features into one responsive web application. Its screens share the same saved records: completing a task from Today updates its task and calendar views instead of creating a separate dashboard copy.

**There is no publicly hosted app.** Explore the source, watch the walkthrough, or run the sample workspace locally. Live AI is **coming soon**; current assistant replies are labeled premade examples, while scheduling uses deterministic rules and explicit approval.

![Align Today dashboard with sample progress, task priorities and calendar blocks](docs/media/today-desktop-current.jpg)

## Demo

**[Watch the 97-second captioned walkthrough](docs/media/align-walkthrough.mp4)** · [Transcript and screenshot gallery](docs/DEMO.md) · [Video captions](docs/media/walkthrough.srt)

The video is a captioned screenshot walkthrough of actual local interactions, rather than a continuous screen recording. It shows a task being created, scheduled into a free slot and completed from Today, followed by routines, habits, goals, analytics and mobile layouts. Every capture uses a separate labeled sample workspace—no real account, private journal or credential appears.

<details>
<summary>More screenshots</summary>

| Task manager | Internal calendar |
| --- | --- |
| ![Tasks with deadlines, priorities, filters and scheduling links](docs/media/tasks.jpg) | ![Internal calendar with a task-linked time block](docs/media/calendar.jpg) |

| Routines | Analytics |
| --- | --- |
| ![Recurring routines with dated checklist progress](docs/media/routines.jpg) | ![Analytics with metric definitions and insufficient-data states](docs/media/analytics.jpg) |

Mobile checklists, captured at a 390px browser viewport; this is the responsive web app, not a native build:

<img src="docs/media/today-mobile.jpg" alt="Mobile Today checklist showing task completion and daily routines" width="260">

</details>

## Features

| Area | What is implemented |
| --- | --- |
| Tasks and projects | Create/edit/archive/complete tasks, subtasks, recurrence, project grouping, filtering, search and quick add. |
| Calendar | Day/week/month/agenda views, recurring/all-day events, timezone-aware timestamps, overlap checks and blocks referencing original tasks. |
| Routines and habits | Day-specific ordered checklists, dated completion snapshots, numeric/duration habits, weekly targets, rest days and streaks. |
| Goals | Milestones, numeric progress entries, consistency goals and links to daily activities. Preparation does not automatically confirm an achieved outcome. |
| Today and analytics | Connected daily priorities, routines and habits; progress calculated from saved records with clear missing-data disclosures. |
| Focus and wellness | Timestamp-based focus sessions, manual screen-time planning, check-ins, private journals, breathing tools and Overwhelm Mode. |
| Assistant and planning | Premade chat examples, editable routine/goal proposals and rules-based scheduling/capture. Changes require approval; retries cannot create duplicate records. |
| Accounts and privacy | Supabase authentication, row-level security, owner-scoped APIs, explicit private-data export and password-confirmed account deletion. Hosted privacy operations require the documented backend setup. |
| Web/mobile preparation | Responsive navigation, accessible chart tables, reduced-motion controls and an installable public-shell PWA. No native device APIs are simulated. |

## Technical approach

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, shared design tokens and Lucide icons; feature screens load lazily.
- **Backend:** Supabase Auth, PostgreSQL migrations/RLS and owner-scoped RPCs. Version checks and transactions protect linked writes and stale edits.
- **Dates and recurrence:** IANA timezones and Temporal-based calculations, with PostgreSQL/domain parity checks around daylight saving changes.
- **Completion data:** routine definitions remain separate from dated occurrences; habits and tasks retain their canonical identities across screens.
- **Planning safety:** deterministic availability/conflict checks precede approval; fixed commitments and task deadlines are not silently changed.
- **Privacy boundaries:** private journals stay outside the shared workspace and automatic assistant context. Privileged keys remain server-side.

```text
src/components/                  Screens, shared controls and navigation
src/lib/                         Domain calculations and browser/data adapters
supabase/migrations/             Versioned schema, RLS and transactional RPCs
supabase/functions/_shared/      Server validation and service contracts
tests/                           Isolated PostgreSQL and domain/service regressions
docs/                            Demo media and optional backend setup
```

This project was developed iteratively with AI-assisted coding. Product scope, architecture, verification evidence and limitations are recorded in [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md), [AGENTS.md](AGENTS.md) and the [release review](MVP_RELEASE_REPORT.md). Live model integration is not presented as a completed portfolio feature.

## Run the local demo

Use Node.js 22.12+ in the Node 22 line and npm. No Supabase account or API key is needed for the sample workspace.

```sh
git clone https://github.com/Daniel444444444/Align-app.git
cd Align-app
npm ci
npm run dev
```

Open the Local URL printed by Vite, normally `http://localhost:5173`. On the sign-in screen expand **Development preview tools**, then choose **Open demo workspace**. Sample changes are stored locally and remain separate from authenticated accounts. The demonstration entry is development-only and excluded from production builds.

To use real accounts, follow the [optional backend setup guide](docs/SETUP.md). Copy only the public Supabase URL/publishable configuration into your ignored local environment file. Never place service-role, server-secret or provider keys in frontend configuration.

## Verification

```sh
npm run check
```

This runs lint, isolated automated tests, strict frontend/server type checks, the production/PWA build and release-asset checks. **263 tests passed in the December 6, 2026 review**, including ownership denial, transactional approval/duplicate prevention, recurrence/timezone behavior, routine history, habit quotas, goal progress, timer recovery and privacy boundaries. Tests use isolated PostgreSQL/simulated services, not a live user account or paid AI provider.

Individual commands: `npm test`, `npm run lint`, `npm run check:ai`, `npm run build`. The GitHub workflow runs these checks with public placeholder configuration. A workflow file alone does not establish that a particular cloud run passed.

## Scope and limitations

- **No public deployment:** this repository and its demo media are the portfolio deliverables.
- **Live AI coming soon:** examples are static; supported scheduling/capture actions are rules-based, not general natural-language understanding.
- **Browser reminders:** in-app/foreground delivery and optional permitted browser alerts; no guaranteed closed-browser/native push.
- **Manual screen time:** no device-wide usage access or app blocking. Native iOS/Android work remains in [MOBILE_PLAN.md](MOBILE_PLAN.md).
- **Offline public shell only:** authenticated data and saves require connectivity; no private response cache or offline write queue.
- **Verification limits:** physical phones, target-domain email delivery and the newly added hosted export/deletion flow need their own acceptance tests. The production build retains a nonblocking bundle-size advisory.

See [MVP_RELEASE_REPORT.md](MVP_RELEASE_REPORT.md) for detailed evidence and limitations, and [PRODUCT_SPEC.md](PRODUCT_SPEC.md) for the longer-term specification.
