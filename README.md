# Align

## Stage 6: MVP release preparation

The working web app is prepared for a **small, supervised beta**, subject to the hosted checks below. It has **not been deployed to a new public website**. Real AI remains off for initial release; examples are labeled and rules-based planning uses the existing approval flow. See [MVP_RELEASE_REPORT.md](MVP_RELEASE_REPORT.md) for implementation status, evidence, costs and beta gates. Native apps remain future work in [MOBILE_PLAN.md](MOBILE_PLAN.md).

### Open the project and run checks

Press the Windows key, type **PowerShell**, and open it. This folder is the project folder. Paste this line and press Enter:

```powershell
cd "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app"
```

Use Node.js **22.12 or newer in the Node 22 line**. On a new computer or after dependency changes, run `npm.cmd ci`. Then run:

```powershell
npm.cmd run check
```

This runs the installed linter, automated tests, web/server TypeScript checks, production build and release-asset checks. Passing checks finish with **Release checks passed**. The existing large-bundle warning is an advisory, not a failed build. `npm.cmd test`, `npm.cmd run lint`, `npm.cmd run check:ai` and `npm.cmd run build` can also run separately. Tests create isolated databases and simulated services; they do not erase your hosted records or verify live email delivery. GitHub Actions runs the same checks if this repository is later connected to GitHub; that cloud workflow has not run yet.

You can leave the PowerShell window running Align open and use a **second tab** for checks. To start Align again:

```powershell
npm.cmd run dev
```

Open the Local address it prints, normally `http://localhost:5173`. Keep that window open. To stop that server, press **Ctrl+C** there. A production preview after building is `npm.cmd run preview`; use its printed Local address. Development does not register the PWA worker.

### One new database migration

For the existing Stage 5C/5D database, apply **only** `202612050001_account_privacy.sql`. Do not rerun migrations that already succeeded. In PowerShell:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202612050001_account_privacy.sql"
```

In Notepad press **Ctrl+A**, then **Ctrl+C**. Open your Supabase project → **SQL Editor → New query**, paste, then click **Run** once. Expect **Success. No rows returned.** This adds a private export function and rate-limit table; running the migration does **not** delete an account. It does change permissions, which Supabase may flag for review. If you receive an actual SQL error, stop and keep the error text. For a brand-new project, apply every file in `supabase/migrations` in filename order. Keep RLS enabled.

### Update the server functions

No OpenAI account, provider key or AI billing is needed. Keep `ALIGN_LIVE_AI_ENABLED` unset or `false`.

Generate complete, server-only dashboard files:

```powershell
npm.cmd run bundle:functions
```

1. Open `align-ai-dashboard.local` in Notepad, select all and copy. In **Supabase → Edge Functions → align-ai → Code → index.ts**, replace the file and click **Deploy updates**. This updates the initial-release sample replies and default-off provider gate.
2. Open `align-account-dashboard.local` in Notepad and copy it. In **Edge Functions**, create a function using the editor named **align-account**, replace `index.ts` with this complete bundle, and deploy it. This function handles permanent account deletion.
3. Both functions validate the bearer token through Supabase Auth internally. Their gateway **Verify JWT** setting should be off, matching `supabase/config.toml`, so modern publishable-key requests can reach that validation. This does not remove the handler's authentication. Keep privileged keys only in Supabase's server environment. Standard Supabase function environments supply the server credentials; never copy them into Vercel, `.env.local` or frontend code.
4. Keep existing secrets unchanged except for the exact allowed app origins described below. The generated `.local` files are ignored by Git and Vercel upload rules. Never put them in `public` or `dist`.

This dashboard method avoids the Windows CLI spawn problem. Regenerate bundles after any server source change; do not paste just an entry file with unresolved shared imports.

### Export and deletion checks

After the migration and function deployment, sign in and open **Profile and settings → Privacy, export and account deletion**.

- **Export my data** downloads structured JSON with your saved application records, including private journals, wellness entries, AI records and preferences, plus basic account metadata. It excludes passwords, tokens and server secrets. Keep the file private. It is separate from the unchanged Analytics statistics JSON download and is not a Word document.
- Exports are limited to three per hour and 100,000 rows / 20 MB of serialized table content. Oversized exports fail explicitly without downloading a partial file; the app operator must arrange a complete secure export. Avoid editing from another tab during export: it is a read across current records, not an audit-grade cross-table historical snapshot or an import/restore format.
- Test deletion **only with a disposable test account**, after checking its export. Expand **Delete my account permanently**, enter that account's current password, type **DELETE MY ACCOUNT**, then press **Permanently delete my account** and confirm. The password goes to Supabase Auth; the deletion function receives a fresh token, never the password. The server requires password authentication within five minutes, derives the target from Auth and hard-deletes through the Auth admin endpoint. All linked application records cascade away. The main browser session is then cleared locally.
- Verify that the deleted account cannot sign in and that a second account's records are unchanged. Existing JWTs may remain cryptographically valid until expiry, but deleted owners have no application rows and foreign keys prevent new owner records. Other devices may show already-loaded content until refresh/sign-out. Exported copies and provider backups follow their separate retention; this is not a claim to erase all backups instantly. Align has no user-upload storage feature; if future storage objects block deletion, handle their owner-safe removal before retrying.

### Deploy the web app with Vercel

No Git remote or Vercel project is configured in this checkout. The repository includes `vercel.json` for Vite, `dist`, security headers, revalidated HTML/worker/manifest and immutable hashed assets. `.vercelignore` excludes environment files, private local bundles and agent/test artifacts from CLI uploads. The Content Security Policy supports standard `*.supabase.co` endpoints; a custom Supabase domain needs a deliberate `connect-src` adjustment.

1. Create/sign into a Vercel account in your browser. Check whether its plan fits your use: Hobby is personal/non-commercial; commercial use requires a suitable plan. No paid plan has been enabled here.
2. From a second PowerShell tab in the project folder run these lines **separately** and complete the browser login yourself:

   ```powershell
   npx.cmd vercel@latest login
   npx.cmd vercel@latest link
   ```

   Link/create the Align project. Use **Vite**, build command **npm run build**, output **dist**, Node **22.x**. Do not upload `.env.local` or paste any access/verification code into chat.
3. In **Vercel → your project → Settings → Environment Variables**, add these for the environments you intend to test/deploy:

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | The HTTPS project URL from your existing Supabase project |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | The `sb_publishable_...` key, never a service-role/secret key |
   | `VITE_ENABLE_DEMO` | `false` |

   These settings are public frontend configuration. Keep server keys and all provider keys in Supabase only. Each environment needs its own correct values before building; changing a Vite variable requires a new deployment.
4. Run `npx.cmd vercel@latest` to deploy the linked project's preview, then check its environment in the Vercel dashboard. Record the HTTPS address. Keep preview access restricted to your testers; Vercel protection can require their access invitation. Do not invite general users before the release checks pass.
5. In **Supabase → Edge Functions → Secrets**, set `ALIGN_ALLOWED_ORIGINS` to the exact approved app origins, separated by commas, without paths, hashes or a trailing slash. Include the stable preview/production origin as needed and your local development origins. Do not use a wildcard. Deploy both functions after configuring it. CORS failure means the address is missing here; it is not a reason to remove authentication.
6. In **Supabase → Authentication → URL Configuration**, set **Site URL** to the approved app URL and add its exact callback URL (the root `/` address) under **Redirect URLs**. Keep `http://localhost:5173/` only while developing. Test confirmation and password recovery against the actual target URL. Avoid broad wildcard redirects.
7. Before inviting users beyond your Supabase team, configure a verified **custom SMTP email sender** under Authentication. The built-in sender is intended for development and has recipient/rate restrictions, so successful owner-account email tests do not establish beta signup delivery. Choose your own provider and verify its sender domain/rate limits. See [Supabase SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp).
8. Run the hosted beta checks in the release report, including disposable account export/deletion, two-account separation, CSP/network errors and real phones. Confirm `/sw.js` is JavaScript, the manifest has the right MIME type, entry files revalidate and old tabs survive deployment or offer a safe reload. The local preview does not establish Vercel's actual response headers. Preserve prior deployments for rollback; do not run destructive database rollback scripts against user data.
9. When the release gates pass, run `npx.cmd vercel@latest --prod`, record the production URL and repeat the URL/origin/email/phone checks there. Use Vercel's deployment rollback for frontend failures and reviewed forward migrations for database fixes. Publish your operator/support contact, privacy notice and retention policy before wider signup. No invented contact or legal policy is included.

### Troubleshooting the release

- **Account export needs a migration:** apply only the new privacy migration, then refresh.
- **Account deletion cannot be reached / CORS:** deploy `align-account`, check its name, allowed origin and gateway setting. Do not remove its Auth validation.
- **Password could not be confirmed:** use the current password; reset it through the normal flow if needed. The initial MVP uses password accounts, not social sign-in deletion.
- **Deletion timed out:** it may have completed on the server. Check whether that disposable account can still sign in before retrying. Never automatically replay deletion or proposal approvals.
- **Loading/error after a new deployment:** use the offered Reload to update after saving drafts. Build and publish the matching worker/assets together; keep prior deployment assets available for old tabs. Offline account reads/writes are not supported.
- **Signup/reset email missing:** check custom SMTP setup, sender verification, Auth logs, rate limits and the target redirect URL.
- **Lint blocked by Windows:** record the block and keep security settings intact. Run the same checks in the included GitHub workflow or an authorized compatible environment; a blocked tool is not a pass.

## Earlier December 5 usability updates (before Stage 6)

Refresh or restart your local Align server to load the web changes. **No new SQL query, API key or billing setup is required.** Quick add now offers Task, Event and Schedule task; tasks also have Schedule links. Events default to one day, with a separate last-repeat date. The saved timezone is managed in Profile and settings; calendar displays use it automatically.

Today cards have X controls. Restore the wellness shortcut under Customize dashboard → Wellness shortcuts and extras, the mood card under Wellness preferences, and daily/weekly suggestions under Weekly review → Feedback preferences. Screen time now has its own Wellness tab with manual tracking and personal goals; the web app cannot read device-wide usage or block apps.

Real AI is **coming soon**, including for initial release. Use premade topic examples, editable Routine starting points and rules-based planning now. Example previews never create planner records until explicitly approved. Stop works during stalled setup, and bounded requests provide retry/recovery messages rather than waiting indefinitely. A timed-out server request may still have finished: inspect saved records/previews before retrying.

The changed server-side example replies and default-off live-AI guard require updating the existing **align-ai** function once. Frontend changes do not require a new migration. The ignored, generated `align-ai-dashboard.local` file packages the complete updated function for the dashboard fallback:

1. Open `align-ai-dashboard.local` in Notepad from this project folder, then select all and copy.
2. In Supabase, open **Edge Functions → align-ai → Code → index.ts**. Replace its contents with the copied bundle.
3. Click **Deploy updates**. Keep existing function settings and secrets unchanged. The bundled handler still authenticates every request.
4. Refresh Align and try two different example topics, such as a focus session and a routine.

No provider setup is needed. Keep `ALIGN_LIVE_AI_ENABLED` unset or false; merely adding a provider key must not turn live AI on. Future live activation requires separate authorization and frontend configuration changes. The server bundle is generated from repository sources, contains no embedded credential values and is excluded from Git. Regenerate it after server changes.

Align includes accounts, tasks/projects, calendar time blocks, routines, habits, goals, Today, Analytics, AI chat, routine/goal drafts, Stage 4C smart scheduling/quick capture and Stage 4D weekly reviews/optional feedback, Stage 5A Focus/manual distraction planning, Stage 5B Wellness/private journal/Overwhelm Mode, Stage 5C notifications/reminders, and Stage 5D mobile/PWA preparation.

If Stage 5C already works, Stage 5D needs no new database query or Edge deployment. See [installation and mobile testing](#install-align-and-test-mobile-preparation-stage-5d). Earlier setup below is retained for projects missing those stages; do not repeat successful migrations.

## Enable Stage 5C Notifications

There is **one new SQL migration** for an existing project. **You do not need to redeploy `align-ai`, run the blocked Supabase command, add keys or enable paid AI for Stage 5C.** Do not repeat earlier successful queries.

1. Open this file in Notepad (or paste this line into a PowerShell tab):

   ```powershell
   notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202612020001_notifications.sql"
   ```

2. In Notepad press **Ctrl+A**, then **Ctrl+C**. Open your Supabase project, choose **SQL Editor → New query**, paste with **Ctrl+V**, and click **Run** once. Expect **Success. No rows returned.** This migration adds reminder tables/functions and source-change triggers and restricts direct access to the new tables; it does not delete existing tasks or other activities. Supabase may flag permission changes as potentially destructive. Review only this specific new file; if you get an actual SQL error, save that error before continuing.
3. Refresh Align. Click the **bell → Reminder settings**, or **Profile and settings → Notifications and reminder preferences**. Check **Enable in-app reminders**, choose categories/times, and click **Save reminder settings**. Both in-app reminders and optional browser alerts start off.
4. If you want browser alerts on this device, use **Request browser notification permission** and decide whether to allow the browser prompt. If granted, enable the separate **browser alerts** checkbox and **save**. This is optional; the in-app center works without it. Permission denied/unsupported states explain the limitation. No permission request runs automatically.

## Manually verify Stage 5C

1. Enable in-app reminders, keep browser alerts off, and set a date-only deadline time earlier than now. Add a clearly named test task due today. Open the bell or press **Refresh notifications**. Its reminder should appear once as Unread; refreshing repeatedly should not duplicate it.
2. **Mark read**, open **Read**, then **Mark unread** and return to **Unread**. **Dismiss reminder** should move it to **Dismissed** and keep the original task intact. Opening an active reminder should show the same task/event/routine/habit/goal, not a copy.
3. Set snooze to one minute and save. Snooze an unread reminder, check **Scheduled**, refresh the entire app and reopen the center. It should retain its snooze, then return once to **Unread** after the minute while Align is open (allow a foreground check/network delay). Quiet hours may defer it longer. Snoozing past an activity's expiry is refused with an explanation.
4. Create an event starting soon and select an explicit reminder offset. Confirm the reminder's timing; move the event or cancel a recurring occurrence and refresh the center. Old timing should no longer deliver. Complete/archive a task or skip/complete a routine; its active reminder should stop. Delete only disposable test activities through their normal confirmation dialogs.
5. Try a scheduled habit on a rest day and a weekly habit whose quota is already reached: neither should generate another requirement for those dates. Check an active goal milestone with a target date and a planned Focus-category calendar block. Notification links should open those existing records.
6. Set quiet hours to include the current time; new due reminders should wait until the next allowed time, unless the activity expires first. Check cross-midnight quiet hours and your account timezone. A late return during quiet hours must not immediately replay an overdue snooze. Existing already-delivered unread items remain available in the in-app center.
7. Enable **Morning summaries** and choose a time; its task/event counts must reflect saved records. Weekly invitations require **Weekly reviews** plus the existing proactive/weekly choices in **Manage AI suggestions and weekly review preferences**. Turning those feedback choices off should stop new invitations. Reminders never generate AI replies automatically.
8. Disable a category and save; its active reminders should stop. Change a preference without saving, refresh notifications, and verify the edit remains available. Sign out/back in to check saved settings/read/dismiss/snooze state. Use a separate browser context/account to check owner isolation.
9. Optionally grant real browser permission yourself and save browser alerts. Keep Align visible for a newly due reminder. Alerts use generic text, obey quiet hours, avoid duplicates across tabs and are capped at three attempts/hour and twelve/day. Test blocked permission as well; in-app reminders must keep working. Check the layout on your phone.

**Delivery limits:** the web app checks every 30 seconds while visible and on return. It provides persistent in-app reminders and best-effort browser alerts, **not reliable closed-browser background push**, mobile push, email/SMS or an alarm guarantee. Browser/OS/network restrictions can delay or suppress alerts. Returning checks the previous 24 hours rather than replaying old expired work. Events/routines with explicit offsets use those; with no selected offsets, the category default applies. Date-only deadlines and untimed routines/habits use your configured local time without changing their dates. **Stage 5D has not begun.**

## Enable Stage 5B Wellness

If earlier stages already work, there is **one new migration and an Edge function update**. Do not repeat earlier successful queries. No paid AI account or provider key is needed for the labeled rules mode.

1. In a separate PowerShell tab, open the new file:

   ```powershell
   notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202612010002_wellness.sql"
   ```

2. In Notepad press **Ctrl+A**, then **Ctrl+C**. In your Supabase project choose **SQL Editor → New query**, paste and click **Run** once. Expect **Success. No rows returned.** The migration adds wellness fields/tables/functions and replaces direct check-in writes with checked owner-only operations; it does not delete your existing planner records. If you receive an actual SQL error, copy that error before continuing.
3. In a PowerShell tab that is **not running Align**, move to the project folder and deploy the updated authenticated service:

   ```powershell
   cd "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app"
   npx.cmd supabase@latest functions deploy align-ai --remote=jwijyposiezvypuxyjxt --use-api --no-verify-jwt
   ```

   This is your previously used project reference; use your new reference if you have changed projects. Sign in through the CLI if prompted; do not paste tokens into chat. The function still verifies every caller through Supabase Auth.
4. Restart your existing local app with `npm.cmd run dev`, or refresh if the development server already loaded the changes. Open **Wellness → Wellness**. Keep `.env.local` private. No environment changes are needed if earlier stages work.

## Manually verify Stage 5B

Use temporary test entries you are comfortable deleting.

1. In Wellness, choose today's mood and optional stress/energy, add a private test note and **Save check-in**. Edit it, save, refresh and confirm the same date has one updated entry. Choose a past date, add another entry and inspect the history/chart; blank optional ratings should say **Not recorded**. Use **Delete check-in** and its confirmation to remove a test entry.
2. Enable **Show optional mood check-in on Today** and **Save wellness preferences**. Open Today and edit its mood card. Return to Wellness: the mood should match and the private note should still be present. Disable the card and save; it should disappear from Today. Keep the Overwhelm shortcut available.
3. Open **Private journal → New journal entry**. Add a title, date, text and optional mood tag; save. Edit and save again, search for part of the text, refresh/reopen and verify persistence. Try a gratitude prompt: it should create an editable draft, not silently save. Delete a test entry and confirm. Journal text is never included in AI retrieval, and is not part of global search.
4. Choose a one-minute breathing session and start. Check the inhale/exhale words, pause, resume and stop. Refresh while running/paused; remaining time should recover. Let a short relaxation session finish. Try your browser/system reduced-motion setting: timing words/controls remain while orbital motion stops. Follow your own comfortable pace and stop if uncomfortable.
5. Open Overwhelm Mode, type a disposable private cause and choose capacity. Inspect one to three suggested actual tasks and **Show all responsibilities**. Select **Preview a gentler schedule**: selected tasks and capacity should carry across, while the private cause stays out of the request. Review conflicts/unscheduled explanations. Reject and confirm no planner change. Try again on a date with available capacity, explicitly approve selected blocks, then check Calendar and the original tasks/deadlines. This day preview does not move existing blocks; choose the separate rescheduling action and selected flexible blocks for postponement.
6. Try **Get wellness support** with sharing off: it should be labeled rules-based, with no ratings used. Enable numeric-rating sharing, save preferences, and request support again; expand its ratings section. Notes/journals/private cause must not appear. Unsave a privacy change: support should be disabled until saved. Revoke and save. Live AI stays optional; no provider is required, and general chat still cannot retrieve wellness ratings.
7. Sign out/back in and check saved check-ins, journal and preferences. In a truly separate browser context, use a second account and verify it cannot see the first account's wellness records. Check small-screen layout and the existing Focus, Tasks and Calendar screens.

Privacy uses authenticated owner access and database policies; the journal is not end-to-end encrypted. Recent history displays actual ratings only, with missing days unknown. Check-ins load the account history; charts/table show 30/60 dates. Journal pages contain 30 entries; support lists 20 saved snapshots. Breathing/relaxation clocks are local per tab/account, have no guaranteed closed-browser alarm and do not count as Focus sessions. Overwhelm still respects full task estimates, routines and fixed commitments, so a low capacity may produce no safe blocks. These tools offer general support, not diagnosis or treatment. Live provider, hosted account and real device checks remain yours to verify. **Stage 5C has not begun.**

## Enable Stage 5A Focus

**Stage 5A review:** if the Focus migration already succeeded, there is no new query or deployment for this review. The application code is unchanged; remaining checks are on your real account/devices.

This stage needs **one new SQL query**, then an Align restart. **Do not redeploy `align-ai`** for Focus; no AI provider, new credentials or environment settings are required.

1. In a setup PowerShell tab, open the new file:

   ```powershell
   notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202612010001_focus_system.sql"
   ```

   In Notepad press **Ctrl+A**, then **Ctrl+C**. Open your existing **Supabase → SQL Editor → New query**, paste, and click **Run** once. Expect **Success. No rows returned.** This adds the timer and manual tracking APIs, restricts direct timer writes, preserves earlier completed focus amounts and classifies old unfinished pre-timer rows as discarded. It does not delete tasks, goals or calendar records. Skip this exact file if it already succeeded; do not rerun Stage 4 migrations.

2. In the PowerShell tab running Align, press **Ctrl+C**, answer **Y** if asked, then run **`npm.cmd run dev`**. Keep that tab open and open the exact printed address. Go to **Wellness → Focus**, or **Today → Start Focus**.

## Manually verify Stage 5A

1. Try **Pomodoro · 25 min**, **50 min focus**, **90 min focus**, and custom minutes. For a quick test choose **1 minute**. Select an existing task and optionally a goal, then click **Start session**. Alternatively open a saved task's details and use **Start Focus**; this preselects the task and lets you choose duration before starting.
2. Let it run for about ten seconds, click **Pause**, and note the remaining time. Navigate to Today and return using **Focus paused · return**. Refresh: the paused time should remain. Wait and then resume; paused time must not count. Try **Enter minimal view / Exit minimal view**. Optional **Play soft noise** and its volume control require a click; sound stops on pause, leaving or hiding Focus and does not restart automatically.
3. While running, switch to another tab or briefly background the browser. Return or refresh: time should be calculated from the saved end, not restart. On a second window/device signed into the same account, **Refresh focus** should show the same session and prevent another active session. Changes may take up to the 15-second active polling interval to appear across windows; stale commands reject rather than overwrite.
4. At zero, check that nothing is counted yet. Click **Confirm session → Save completed time**. It should appear once in history and **Focus today/this week**, and in **Goals → Analytics → Confirmed focus time**. Refresh and sign out/back in: the confirmed record should remain. The linked task/goal must remain unchanged. Returning late caps time at the chosen duration, not the full time away.
5. Start another session and end it early: **End session → Save completed time** records only elapsed active time. Try another and choose **Discard session**: it remains labeled in history but contributes no focus minutes. Run a short/long break: its confirmed time is break history, not focus Analytics.
6. With no active session, choose duration/task/goal and click **Schedule focus on Calendar**. Review the date/time, choose an available slot and **Save event**. It should be a normal editable Focus-category block linked to the original task when selected, with the task deadline unchanged. It must not start a timer, create a new task or count as completed focus. Refresh should not reopen an extra draft. Goal-only blocks show the chosen goal title; they do not create another goal relationship.
7. In **Screen time · manual planning**, enter total minutes and distracting minutes (part of total) for today, then save. Add a personal goal and planned daily distracting minutes. Refresh and check persistence. Edit an entry: there should remain one row for that date. Excess/negative/future values should fail without replacing saved data. Clear the optional planned-minutes field and save to disable that personal target.
8. Use another account in a separate browser context: it must not see or change the first account's focus or manual records. Check phone/tablet layouts, light/dark appearance, and previous Tasks/Calendar/Routines/Habits/Goals/AI behavior. Live multi-device sign-ins, actual long browser/device sleep, and your audio hardware still need real-device verification; isolated demo/clock tests and SQL fixtures are not hosted-account evidence.

Confirmed focus is split across local dates by actual active intervals, including midnight/DST; pauses/breaks/discarded/unconfirmed sessions are excluded. Session history retains its original timezone; charts use your current account timezone. Older completions without intervals retain their saved amount and use a labeled completion-date allocation. The history UI reveals 30 rows at a time, but the current API loads the owner's full history; large histories may need server pagination before launch.

Account changes require connectivity. During an outage, the displayed countdown is a projection from the last saved clock; retry the same action or Refresh focus after reconnecting. There is no guaranteed closed-browser/background alarm or notification delivery in this stage. Sound may be suspended by the browser and is not a timer source. Demo focus storage needs Web Locks support (current Edge/Chrome over localhost/HTTPS); it is separate from real account data.

Manual screen time is self-reported and cannot verify device usage, block apps or enforce a limit. Missing dates are unknown. Analytics keeps its `.json` download; focus availability now contains actual confirmed minutes, and screen-time availability is labeled **manual_only**. No paid AI calls or new sharing permissions are involved. **Stage 5B now has its separate setup above.**

## Enable Stage 4D in your existing Supabase project

**December 1 review:** the preference form now keeps unsaved edits through an activity refresh. If the Stage 4D migration/deployment already succeeded, restart/refresh Align for this fix; no new query, function deployment or credentials are needed for this review.

Real AI is still optional. Weekly metrics and rules-based reflections use your saved activity. Daily suggestions never make automatic paid API calls.

1. In PowerShell, open the **new** migration:

   ```powershell
   notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611300001_ai_feedback.sql"
   ```

   In Notepad press **Ctrl+A**, then **Ctrl+C**. Open your existing **Supabase → SQL Editor → New query**, paste, and click **Run** once. Expect **Success. No rows returned.** This adds feedback preferences, owner-scoped review evidence and saved reflections; it does not delete tasks, routines, goals or calendar records. Skip this exact file if it already succeeded. Do not repeat Stage 4A–4C migrations.

2. In a **separate PowerShell tab** from the one running Align, run these lines separately. Use your existing project reference in place of `YOUR_PROJECT_REF`:

   ```powershell
   cd "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app"
   npx.cmd --yes supabase@latest functions deploy align-ai --remote=YOUR_PROJECT_REF --use-api --no-verify-jwt
   ```

   Confirm the existing Align project. If necessary, sign in with `npx.cmd supabase@latest login`. Keep verification codes and access tokens out of chat. This updates the same function. No new frontend environment values, provider key or billing setup is required for rules-based feedback.

3. In the tab running Align, press **Ctrl+C**, answer **Y** if asked, then run **`npm.cmd run dev`**. Open the exact printed address. Go to **AI → Weekly review**, or **Profile and settings → Weekly review and feedback preferences**.

## Manually verify Stage 4D without live AI

1. Open **Weekly review**. Choose this week or a previous week. Completed tasks must match saved completion records. Routine percentages use recorded, non-skipped snapshot steps, not assumed missed dates. Habit rates count finished daily periods/full weeks, respect weekly quotas and exclude rest days. Open periods show observed check-ins separately. An empty denominator says **Not enough eligible records**. Today's unfinished week is labeled.
2. Complete a disposable task/checklist/habit in its normal screen, return to the review and click **Refresh review**. Check the appropriate counts. Explicitly checked milestones appear in their completion week; completed preparation tasks must not claim a goal's outcome. Goal values and upcoming deadlines are labeled as current saved state even when viewing older weeks.
3. Click any of the five reflection questions, then **Generate reflection**. Leave **Use live AI if configured** unchecked. Expect a **Rules-based reflection · no live AI called** label, actual evidence, cautious explanations and experiments. Expand **Supporting evidence**. Generating a reflection must not create or modify planner records. Refresh and reopen **Recent saved reflections** to verify persistence.
4. Open **Preview next week's plan**, **Preview a lighter schedule** or **Break a task into steps**. These open the existing editable planner. The next-week button starts on next Monday. Choose your tasks; nothing changes until you generate, review, select and explicitly confirm. Reject a disposable preview and check nothing was saved. Approve another and check the existing task/calendar records, original deadlines and duplicate protection. **Review a routine** opens its normal detail/editor; only an explicit editor save changes it.
5. Under **Feedback preferences**, enable proactive feedback, choose daily suggestions/weekly invitations, and click **Save feedback preferences**. Go to Today: its current date should show your enabled card/invitation, with no notification or background AI request. Refresh to verify settings persist. Disable just daily suggestions and then disable proactive feedback entirely; the card/invitations should disappear, while manual reviews remain accessible. Historical/future Today dates do not show a current daily suggestion.
6. Sharing with live AI is a separate, initially off permission. Save it only if you want a live request later. Unchecking it clears the live selection. With no provider, reflections still use clearly labeled rules. Revoking permission prevents new live requests; existing saved reflections are retained. Do not enable a provider or billing just to finish this stage.
7. In your real account, verify saved reflections/preferences survive sign-out/in, and a second account in a separate browser context cannot see them. Check phone scrolling, light/dark appearance and existing Tasks/Calendar/Routines/Habits/Goals/Analytics. Local database/provider fixtures and isolated demo browser checks are not proof of your hosted deployment or email/session setup.

Reviews cover the current or last thirteen Monday-start weeks; only actual saved data is counted. Current goal values and upcoming deadlines are not historical snapshots. Suggestions describe possible experiments, not diagnoses or proof of causes. The latest 50 reflections are listed; deleting the associated AI conversation also deletes its saved reflections, while planner records stay intact. Requests use the existing five/minute and fifty/day UTC allowance, including rules mode/retries. A stopped request may need the existing 90-second stale lease before retry. New Generate requests create separate reflections; Retry uses the same request to avoid duplicate provider calls.

The Analytics **Download weekly summary** remains structured `.json`, as requested; the new review screen does not change that export. Existing scheduling limits/approval checks remain. No push notifications, automatic edits, focus timer or Stage 5A functionality is added.

## Enable Stage 4C in your existing Supabase project

**Live AI is still optional.** Unlike the fixed chat/routine examples, the new rules-based scheduler and supported capture phrases use your actual saved tasks and commitments without calling an AI provider. All changes still need your approval.

1. Open the **new scheduling migration** in PowerShell:

   ```powershell
   notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611240001_smart_scheduling.sql"
   ```

   In Notepad press **Ctrl+A**, then **Ctrl+C**. In your existing Supabase project open **SQL Editor → New query**, paste, and click **Run** once. Expect **Success. No rows returned.** The script adds scheduling settings and checked proposal operations, updates allowed proposal kinds and protects the earlier generator API. It preserves existing planner records. Skip it if this exact new file already succeeded; do not rerun Stage 4A/4B queries.

2. In the setup PowerShell tab, run these separately. Replace `YOUR_PROJECT_REF` with your existing project reference:

   ```powershell
   cd "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app"
   npx.cmd supabase@latest functions deploy align-ai --remote=YOUR_PROJECT_REF --use-api --no-verify-jwt
   ```

   Confirm your existing Align project. If asked to sign in, use `npx.cmd supabase@latest login`; keep verification codes/access tokens out of chat. This updates the same server function. Existing publishable settings and allowed origins remain valid; no provider key is required for rules mode.

3. Restart the tab running Align: **Ctrl+C**, **Y** if asked, then `npm.cmd run dev`. Open the printed address. Use **AI → Planning actions**, or the **sparkles Quick capture button in the top bar** from any screen.

## Manually verify Stage 4C without live AI

1. Click the global sparkles button. Expand **Working hours, sleep and breaks** and choose realistic hours, working days, a break, spacing and daily task/routine minutes. Save as defaults, close/reopen and check they remain. Sleep settings are used for availability, not sent to the model. Leave **Use live AI assistance** unchecked.
2. Enter: **Buy groceries tomorrow, study chemistry for one hour, and apply to an internship Friday.** Generate a preview. Check the three titles, dates, durations and categories; chemistry should estimate 60 minutes. Dates use your account timezone. Missing dates stay undated; missing duration assumes 30 minutes and is labeled. Edit the preview or exclude an item. Nothing should exist in Tasks yet. Check **I approve only the selected changes**, then **Confirm selected changes**. Open Tasks and refresh: only approved tasks should exist.
3. Try a timed event using an explicit future date/time, for example **event: Study meeting tomorrow at 3pm for one hour**. Choose a working day/time that is actually free. Review/edit its start/end and approve. It should appear in the existing Calendar. A `task:` entry with an explicit time creates one task and a linked calendar block; it does not create two tasks. Use explicit AM/PM or `HH:mm`; ambiguous times are flagged for review.
4. Create a test task due tomorrow with a 60-minute estimate. Add a fixed meeting and optionally a routine with a preferred time. Open **AI → Find time for a task**, select the task and starting date, and generate. The preview should avoid the meeting, routine, sleep and break. Change it into the meeting's time: a conflict should appear and approval should disable. Restore a free time, Save schedule draft, close/reopen from Saved scheduling previews, then approve. Verify the block references the original task and its deadline stayed unchanged.
5. Try **Plan my day**, **Plan my week** and **Simplify an overloaded day** with several selected tasks. Lower the daily limit to distribute work across the next seven dates; work that cannot fit before its deadline should remain unscheduled with an explanation. Rest days should not get new blocks. Untimed routines reduce capacity but need a preferred time to reserve a specific slot.
6. Open **Reschedule unfinished work**. Explicitly select an unfinished task block under permission to move. Adjust and approve its proposed time. Its original event/task IDs should be reused; ordinary fixed, recurring and all-day commitments must not move. The task deadline must remain unchanged. If you uncheck a proposed move, its original time remains occupied when approving other changes. Completed or changed tasks/blocks should be rejected if the preview is stale.
7. Use **Break down a large task** on one task. Edit/exclude suggested steps and approve. Only selected new subtasks should appear on that original task, retaining existing steps and its deadline. Use **Prioritize my responsibilities**, review reasons and edited priority choices, then approve; no tasks should be marked complete automatically.
8. Generate a disposable preview and reject it. It should remain read-only without planner writes. Refresh and sign out/back in to check draft/approved record persistence. Reopen an applied preview: it must not create duplicates. Use a second account in another browser/profile; it must not see the first account's schedules or records. Check narrow phone layouts and existing Today/Calendar/Goals/Habits/Analytics behavior after changes.
9. Try **Recheck availability** after adding a new calendar event in another window. Conflicts or stale task versions must prevent approval until you adjust/regenerate. Approval rechecks current database records even if the preview looked free earlier. If a long editing session leaves a proposed time in the past, choose a later time or regenerate.

Rules-based capture recognizes a bounded English grammar, not arbitrary language. Review unsupported/ambiguous phrases and estimates. Plans cover up to seven dates, one working window per day, up to 30 selected tasks/blocks and contiguous 5–480 minute blocks. Fixed/recurring/all-day events are protected. Approval creates only selected records or edits; independent new captures are not automatically deduplicated against similar existing tasks. There is no automatic schedule undo: edit saved tasks/events normally. The existing **five attempts/minute and fifty/day UTC** cap also covers planning/retries; wait if you reach it.

When you eventually configure real AI, explicitly enable assistance and opt in to sharing selected planning facts if desired. Typed requests are shared with live AI; notes, journals, private descriptions, wellness logs and saved sleep settings are excluded from automatic provider context. Live model output is validated intent data; deterministic checks still control times and database writes. Hosted behavior and actual model quality/billing remain your manual verification. Stage 4D feedback has its separate setup section above.

## Enable Stage 4B in your existing Supabase project

This stage needs **one new query and an update to the existing server function**. Keep real AI disabled if you prefer; the generator has clearly labeled editable examples. No API key, billing change or frontend environment change is required for sample mode.

**November 24 review:** if the Stage 4B query already returned Success, do not run it again. This review adds no SQL. Redeploy `align-ai` using step 2 to pick up tighter shared validation, then restart/refresh Align. Rejected proposals intentionally remain in the boxes as read-only history; the new message confirms that no planner records were created.

1. In a PowerShell tab, open the new migration:

   ```powershell
   notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611220001_ai_generation.sql"
   ```

   In Notepad press **Ctrl+A**, then **Ctrl+C**. In your existing **Supabase → SQL Editor → New query**, paste and click **Run** once. Expect **Success. No rows returned.** This adds proposal controls and validation; it does not delete your planner records. Skip it if this exact file already succeeded. Do not rerun earlier queries.

2. In the setup PowerShell tab, run these lines separately. Replace `YOUR_PROJECT_REF` with your existing project's reference, as you did in Stage 4A:

   ```powershell
   cd "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app"
   npx.cmd supabase@latest functions deploy align-ai --remote=YOUR_PROJECT_REF --use-api --no-verify-jwt
   ```

   Confirm your existing Align project when asked. If the CLI says you need to sign in, first run `npx.cmd supabase@latest login` and complete its prompts. Keep verification codes and access tokens out of chat. This updates the same `align-ai` function; it does not create another app. Authentication remains checked inside the function.

3. In the PowerShell tab running Align, press **Ctrl+C**, answer **Y** if asked, then run `npm.cmd run dev`. Keep that tab open and open the printed address. Go to **Goals → Routines → Generate with AI**, or **Goals → Create Goal with AI**.

Existing allowed-origin settings and publishable configuration still apply. Optional real AI setup is below in Stage 4A. Live generation uses [Responses structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs), with the same server-only key and model. It has a larger bounded output budget than chat (6,000 tokens), shares the existing request limits, and creates drafts only. Saving approved records uses a separate authenticated database transaction.

## Manually verify Stage 4B

1. Open the routine generator, describe your desired routine and optionally add experience/products, a target date and weekly time. Leave planning context off unless you want to share specific sources. Click **Generate preview**. Without a provider, expect an example learning routine regardless of your description: it is not personalized hair-care advice. Nothing should appear in the library yet.
2. Edit the routine name/category/time, weekday selections, steps and instructions. Use different steps for different days. Every selected day must have a step. Test reordering and the optional shorter checklist; choosing it replaces the full checklist rather than saving both. Save draft, close the dialog, reopen the generator and select the saved pending proposal. Your saved edits should remain.
3. Read the selected-record counts. Check **I approve creating these selected records**, then click **Confirm and create selected**. Open the routine link. It must appear in the existing library; scheduled days should show the correct checklist. Refresh and check it remains. Do not approve example content you don't want as your own planner records.
4. Open **Create Goal with AI** and generate a preview. Edit its title, success criteria, target date, milestones and suggested task deadlines. Exclude a task, habit or routine you don't want. Excluding a milestone keeps any selected task linked directly to the goal. Save draft or confirm your selected records. The goal, milestones, tasks, habits and routines should use their existing screens and share the same links. Numerical goals start at zero; preparation does not automatically achieve a goal.
5. Refresh and sign out/back in. Reopen the saved proposal and actual goal/routine. Reopening an applied proposal must not create duplicates. Generation retries use the same request, while deliberately generating another plan creates a separate draft. Exclude suggestions duplicating records you already have.
6. Generate a disposable draft and click **Reject proposal**. No planner records should be created; the proposal stays marked dismissed. On a newly approved untouched plan, try **Undo creation → Confirm archive created records**. Its created records should be archived, preserving history. Editing/completing/scheduling or linking a generated record elsewhere should make unsafe undo fail with an explanation.
7. Use a second account in another browser/profile: it must not see the first account's proposals or generated records. Check mobile scrolling, keyboard inputs and light/dark appearance. Completing generated tasks, routines and habits should update the existing Today/Goals/Analytics features.
8. When you eventually enable live AI, verify personalized suggestions, realistic time estimates, structured validation, stop/retry and safe error messages. Stored private notes, journals and sensitive wellness logs must not be retrieved automatically. Real model answer quality and API billing were not exercised by local tests.

Draft edits are saved only by **Save draft** or confirmation. Approval always creates new selected records; it does not merge similar existing records. Undo archives instead of deleting and is available only while created records remain untouched and unused. Deleting the associated AI conversation removes its proposals and undo controls while preserving saved planner records. Full and shorter routine drafts remain in the saved proposal, but only the chosen version is created. Stage 4B itself remains limited to routine/goal drafts; the separate Stage 4C section above enables scheduling and capture. Chat stays read-only. The Analytics JSON download remains unchanged.

## Enable Stage 4A in your existing Supabase project

There are two required setup steps: **one new SQL migration** and **deploying the AI server function**. An OpenAI account/key is optional until you want real AI replies. Without it, the deployed function clearly labels its sample replies.

### 1. Run the new AI migration once

Open PowerShell and run:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611210001_ai_foundation.sql"
```

In Notepad press **Ctrl+A**, then **Ctrl+C**. In your existing **Supabase → SQL Editor → New query**, paste with **Ctrl+V**, then click **Run** once. Expect **Success. No rows returned.** This adds chat controls and restricts direct assistant/proposal writes; it does not delete planner records. If it already succeeded, skip it. Do not rerun earlier successful migrations. Keep the full text of any actual `ERROR:` message.

### 2. Deploy the server function

Use PowerShell in the project folder. Run these lines separately:

```powershell
cd "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app"
npx.cmd supabase@latest login
```

If asked to install the CLI, answer **Y**. Follow the browser sign-in instructions for your Supabase account. Do not paste access tokens into this chat.

Find your **project reference** under Supabase project settings, or in your project URL: for `https://abcdefghijkl.supabase.co`, the reference is `abcdefghijkl`. Replace `YOUR_PROJECT_REF` below with your own reference, then run:

```powershell
npx.cmd supabase@latest functions deploy align-ai --remote=YOUR_PROJECT_REF --use-api --no-verify-jwt
```

Check the displayed target is your existing Align project, and confirm the deployment if asked. `--use-api` bundles on the server without requiring Docker. The gateway flag is needed for modern keys; the function itself still checks every user's session through Supabase Auth before reading context or creating chat messages. Never remove that handler check. [Supabase deployment reference](https://supabase.com/docs/reference/cli/supabase-functions-deploy)

The function accepts `http://localhost:5173` and `http://127.0.0.1:5173` by default. If Align opens at another port/address, go to **Supabase → Edge Functions → Secrets**, add `ALIGN_ALLOWED_ORIGINS`, and set its value to the exact app origin (for example `http://localhost:5174`). Multiple origins are comma-separated; omit URL paths and trailing slashes. Add your eventual hosted origin there before launch. [Function environment variables](https://supabase.com/docs/guides/functions/secrets)

Supabase supplies the server's database keys automatically; the code supports new named key dictionaries and legacy keys. You do not put these server keys in `.env.local`. After deployment, restart Align with **Ctrl+C**, answer **Y** if asked, then run `npm.cmd run dev`. Open **Align AI** and send a message. With no provider key you should see **Demo · no live AI** and **Sample response · no live AI**, while real account conversations still persist in Supabase.

### 3. Future live AI setup · deferred beyond initial release

Do not perform this setup for the current release. Real AI remains coming soon. Future activation requires separate approval, enabling the frontend live-AI controls and the server `ALIGN_LIVE_AI_ENABLED` switch. The historical provider steps below are retained for that later work; adding a key alone no longer enables real replies.

1. Open the [OpenAI API quickstart](https://developers.openai.com/api/docs/quickstart) and sign into/create an API account. Create an API project/key and check the API billing/credits page; do not assume your chat subscription supplies a server key or unlimited API usage.
2. Review the current [model pricing](https://developers.openai.com/api/docs/models/gpt-6-luna), set budget/usage alerts where available and monitor charges. The default is efficient `gpt-6-luna` with reasoning disabled for routine requests. App request limits reduce use but are not a dollar-denominated spending guarantee. Supabase usage is subject to your Supabase plan too.
3. In **Supabase → Edge Functions → Secrets**, add `OPENAI_API_KEY` and paste the API key into its value. This is a **server secret**. Never put it in a `VITE_` variable, browser code, Git, this chat or the frontend `.env.local` file. Do not paste it into a PowerShell command that will save it in shell history.
4. Optionally add `ALIGN_AI_MODEL` to select another Responses-compatible model that supports `reasoning.effort=none`. Otherwise keep the default. Reload the AI screen or click **Check service again** when shown; redeploy if a changed secret has not taken effect. You should see **AI-generated replies** and incremental text while the reply is being generated.

The implementation uses the [OpenAI Responses API](https://developers.openai.com/api/docs/guides/streaming-responses) with `store:false`, bounded context and output, and no planner tools. This setting does not claim a special provider data-retention agreement; review the provider's account/data controls for your needs. For optional local function serving, server-only variable placeholders are in `supabase/functions/.env.example`; actual `.env` files remain ignored.

## Manually verify Stage 4A

If your signed-in account already saves conversations and shows sample replies, the migration and function setup are working for that flow: do not rerun successful migrations. The December 5 server update adds distinct premade examples selected by topic; older deployments still repeat the earlier example until `align-ai` is updated. Examples do not analyze your records. Real AI stays disabled through initial release; paid-provider quality and streaming remain deferred.

1. Open **Align AI**. Click **+** next to **Conversations**, choose a suggested prompt or type a message, then send. Verify the reply is clearly labeled sample or AI-generated. Sample mode must never pretend to analyze your records or use a live model.
2. With real AI enabled, confirm loading/streaming indicators appear. Try **Stop reply**, then **Retry message**. Retry a failed request and confirm the original user message is not duplicated. You may need to wait briefly if an interrupted reply is still pending. Test a temporary service/provider failure only with a disposable setup, not by sharing your key.
3. Refresh, open the saved conversation from the history list, then sign out/back in and reopen it. Messages and sharing settings should remain. Use **New conversation** for another thread. On phones, expand **Conversations** to see the list. Older messages load through **Load older messages**.
4. Open **Sharing settings**. Planning sources start off. With all sources off, ask about your schedule; live AI must not invent saved commitments. Enable **Tasks** or another chosen source and ask a related question. Only authorized bounded titles/dates/targets should be available. Do not put actual secrets in test records. Descriptions, notes, journals, routine instructions and wellness logs are never retrieved automatically.
5. Turn a source off and send another message. That source is not freshly retrieved, and earlier turns that used it are excluded from future history. For complete separation from earlier chat content, disable **Earlier messages** or start a new conversation. Old visible messages remain until you delete the conversation.
6. Ask it to save a task or change your schedule. It should explain that this chat is advice-only. Verify Tasks/Calendar/Routines/Habits/Goals remain unchanged. Proposal generation and saving are not part of Stage 4A.
7. Sign into a second account in a different browser/profile. It must not see the first account's conversations, messages or planning context. Signed-out requests must be rejected. Check narrow phone layouts, keyboard input, Shift+Enter and the conversation list.
8. Delete a disposable conversation after reading the confirmation. Its messages should disappear while planner records remain. A reply in progress must finish/stop before deletion.

Limits: five attempts/minute, fifty/day (UTC), one active reply/account, up to five attempts per message, 4,000 input characters, bounded recent history/context and a 45-second provider timeout. Replies count as saved only after finalization; partial/interrupted output is not a completed saved reply. You can keep using explicitly labeled samples without enabling OpenAI billing. Actual hosted deployment, email/session behavior and live-model answer quality still require your real-account verification.

## Enable Stage 3C in your existing Supabase project

This is a **new analytics migration**, separate from the dashboard query. Open it in PowerShell:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611200001_progress_analytics.sql"
```

In Notepad press **Ctrl+A**, then **Ctrl+C**. Open your existing **Supabase → SQL Editor → New query**, paste with **Ctrl+V**, and click **Run** once. Expect **Success. No rows returned.** This adds completion tracking and imports only your existing completed tasks; it does not delete your tasks or create sample activities. Skip this file if it already succeeded, and do not rerun earlier successful migrations. Keep the full text of any actual `ERROR:` message.

Restart Align: press **Ctrl+C** in its PowerShell window, answer **Y** if asked, run `npm.cmd run dev`, and keep that window open. Open the printed address and sign in. Find **Goals → Analytics**, or **Profile and settings → Analytics**. No new environment variables are needed.

## Manually verify Stage 3C

1. Open Analytics. Try **This week**, **This month** and **Custom range**. Apply a past range, an empty range and a start date after the end date. You should see actual data, honest empty states or a clear validation message. Future dates are excluded; the limit is 366 days.
2. Create a task due today, complete it on Today and return to Analytics. Its completed count and activity chart should increase once. Because this completion was recorded after the new migration, it should enter the on-time comparison. Reopen it and verify the count retracts. Older completions may show “Original deadline unknown” and stay out of the on-time percentage.
3. Complete a task with an earlier deadline and check its “After deadline” label under **Completed tasks and recorded checklists**. Change that completed task's deadline to a later date through its task link. Its captured on-time result must stay unchanged. Uncheck/re-complete only if you intend to record a new completion.
4. Check one routine step, then return to Analytics. Its step count/rate should update. Try a linked habit step and confirm its actual habit activity updates too. Skipped checklists are reported separately; missing old checklists are not invented.
5. Check **Habit targets and partial periods**. A four-workout weekly target requires four completed dates, not seven. Current/open weeks and today appear as in progress, excluded from the finished-period consistency rate. A newly created account can correctly show **Not enough data**. Use a range covering a fully finished week if you already have that history; do not fabricate old records just to test it.
6. Try **Group by → Day / Week / Month** and **View chart data**. Verify the category table matches the separate task, routine-step and habit counts. On a phone, swipe charts sideways or use the exact-value tables.
7. Open a task, habit, routine occurrence and goal through their analytics links; verify each opens the existing record. Check current goal/milestone percentages match Goals. Add a numerical goal progress entry and verify its logged-balance chart changes; removing that entry should retract it. Current goal snapshots are labeled separately from the historical date filter.
8. Click **Download weekly summary** and open the downloaded JSON file. It should contain actual weekly counts and definitions, with unavailable future metrics set to null. This stays on your computer and does not contact an AI provider.
9. Refresh and sign out/back in to check persistence. Try a second account in a different browser/profile; its Analytics must show only its own records. New/empty accounts must not show demo statistics.

Task counts represent retained current completions; reopening/deleting retracts them. Routine rates describe recorded checklists. Habit consistency uses finished days/full finished weeks, with rest days excluded. Goal and milestone cards show current saved state; historical milestone percentages are not reconstructed. Focus time, screen time, mood and sleep remain future features.

## Enable Stage 3B in your existing Supabase project

This is a **new dashboard migration**, separate from the goal migration you ran earlier. It saves dashboard preferences and priority task references; it does not delete existing activities. Open it with PowerShell:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611190003_connected_dashboard.sql"
```

In Notepad press **Ctrl+A**, then **Ctrl+C**. Open your existing **Supabase → SQL Editor → New query**, paste with **Ctrl+V**, and click **Run** once. Expect **Success. No rows returned.** If this exact file has already succeeded, skip it. Keep the full text of any actual `ERROR:` message. Do not rerun earlier successful migrations.

Restart Align in its PowerShell window: press **Ctrl+C**, answer **Y** if asked, run `npm.cmd run dev`, and keep the window open. Open the printed local address and sign in. No environment changes are needed.

## Manually verify Stage 3B

1. Open **Today**. Confirm your name, account timezone, current date and your own records. Create test tasks due yesterday, today and tomorrow. Check **Overdue tasks**, **Tasks due**, and **Upcoming deadlines**. Archive a disposable task and confirm it disappears from active dashboard lists.
2. Complete today's task on Today, then open **Plan → Tasks** and confirm the same task is complete. Uncheck it there and return to Today. Both screens should agree. If linked to a goal, check its preparation progress too.
3. Schedule that same task in Calendar today. Today should display its time block. It must count as only one task in daily progress even though it is due and scheduled. Use the schedule checkbox to complete/undo it. Click the event title, edit its time, save and return. Its deadline must stay unchanged. Try opening a recurring event on another selected date; the editor should show that occurrence.
4. Check a scheduled routine step directly on Today. Open **Goals → Routines** to confirm the same checklist changed. If the step links to a habit, check **Scheduled habits** and the Habits screen. Undo the habit check-in and confirm the linked step updates. Try a numerical habit with **Save check-in**. Rest-day habits should not appear as required activities.
5. Click **Choose priorities**. Select up to three tasks, use the arrows to reorder them, then **Save priorities**. Refresh and verify the order. Remove all selections and save to verify an intentional empty list. Choosing priorities must not change deadlines.
6. Click **Customize dashboard**, uncheck a section and save. Click another section heading to collapse it. Refresh, then sign out/back in: both choices should remain. Restore hidden sections through **Customize dashboard**. Progress must stay unchanged by hiding/collapsing sections.
7. Change **Selected date**, or use the previous/next arrows. Try yesterday, tomorrow and **Today**. Future dates must show a preview with disabled check-offs and no progress percentage. No routine history should be invented on an unrecorded past date. Click **Add task** on tomorrow's preview: its due date should default to tomorrow and it should appear there after saving. Refresh and verify the selected date remains.
8. Open an active goal from **Goal progress** and verify it is your existing goal. Use a phone or narrow window to check the date controls, lists and priority dialog. Sign into a second account in a separate browser/profile; its records, priorities and hidden sections must remain independent.

Open **What counts?** in the daily progress card for the calculation. Linked routine and habit completion can advance two distinct scheduled activities. Weekly habits become optional after their quota was reached before the selected date. Historical tasks and goal status reflect their current saved state; routine snapshots and habit logs are date-specific. AI, focus and wellness are labeled placeholders for later stages.

## Enable Stage 3A in your existing Supabase project

Run only this new goal migration after the earlier successful migrations. Open it in Notepad:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611190002_goals_milestones.sql"
```

Press **Ctrl+A**, then **Ctrl+C**. In your existing Supabase project, open **SQL Editor → New query**, paste with **Ctrl+V**, and click **Run** once. Expect **Success. No rows returned.** Supabase may show a warning because this file changes the schema and defines delete functions. Running this exact setup file does not delete your tasks or goals. If an `ERROR:` appears, stop and keep its full text. Skip earlier successful files, and skip this file if it already succeeded.

Restart Align: in its PowerShell window, press **Ctrl+C** (answer **Y** if asked), then run `npm.cmd run dev`. Keep the window open, open the printed local address and sign in. Choose **Goals → Goals**.

## Manually verify Stage 3A

1. Create a milestone-based outcome goal, such as receiving an offer. Enter success criteria describing the real result, motivation, category, date and notes. Add two milestones, set dates, reorder them, save and refresh.
2. Link an existing task to a milestone. Complete the task and verify the milestone's progress changes. Check the milestones themselves. Even at 100% preparation progress, the goal must remain Active until you choose **Mark achieved → Confirm achieved**. Try Reopen, Pause/Resume and Archive/Restore.
3. Select a milestone and use **New goal task**. Give it a deadline, save, then click **Schedule** on its row. Calendar should open an event draft linked to that same task. Save/move the block and verify the task count and deadline stay unchanged. Refreshing Calendar should not reopen the draft.
4. Create a numerical goal with a target of 2,000 USD and starting progress of 500. Use **Log progress** to add 1,500. Verify a total of 2,000 with distinct history entries and no automatic achievement. Remove the 1,500 entry after confirming; the total should return to 500. Entries add amounts rather than replace the total.
5. Create a consistency goal for four days per week. Link an existing habit and a routine that includes that habit. Complete them for today. That date must count once, even if both sources are complete. The goal counts completed dates in the current Monday–Sunday week, since goal creation, using the currently linked records.
6. Check active/completed/paused/archived views, category/search filters, upcoming milestones, goal search results and Today goal actions. Verify profile/theme, tasks, routines and habits still work.
7. Delete a test milestone and verify its tasks remain linked to the goal. Delete a disposable goal after reading the warning: its milestones/history disappear, while the original tasks, habits, routines and calendar events remain.
8. Sign out and back in; verify metadata, links and history persist. Try a narrow phone window and two real accounts in separate browser profiles; each should see only its own records.

Goal achievement is always explicit. Recommended next actions use existing records; they are not AI-generated. Numerical goals use positive logged amounts and permit corrections through entry removal/re-entry. While amount entries exist, their goal type/unit cannot change. Consistency goals count days rather than sessions; linking different sources recalculates progress from those current links.

## Enable project deletion

The project delete button needs this new migration after the earlier setup. Open it in Notepad:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611190001_project_deletion.sql"
```

Copy the entire file into **Supabase → SQL Editor → New query**, then click **Run** once. Expect **Success. No rows returned.** Defining this function does not delete any records. Skip earlier successful queries, and skip this file if it already succeeded.

Refresh Align, open **Plan → Tasks**, select a project, and click **Delete project** beside Edit project. The confirmation explicitly warns that all its tasks, including completed and archived tasks, and their subtasks will be permanently deleted. **Keep project** cancels. Linked calendar events remain without their task links. Test with a disposable project and verify another project remains intact after refresh.

## Run it on your computer

From this folder, run these commands in PowerShell with Node.js 22.12 or newer installed.

```powershell
npm.cmd install
npm.cmd run dev
```

Open the local address printed in the terminal, usually [http://localhost:5173](http://localhost:5173). The app opens in labeled demo mode when Supabase is unconfigured. You can add and complete tasks, search records, change the theme and try setup through **Profile and settings → Preview onboarding**. Demo data stays in this browser.

Demo entry is enabled in development by default. Set `VITE_ENABLE_DEMO=false` in `.env.local` and restart the server to hide it locally. Production builds disable demo entry automatically. An owner-only hosted demo requires authenticated access controls before launch.

Tabs and windows in the same browser profile share a Supabase login. Use a separate browser profile or a separate browser to test another account independently. Private windows in the same private session may share a login with each other.

## Enable real accounts

1. Create a Supabase project. In **SQL Editor → New query**, run each file from `supabase/migrations` once in filename order. If you already applied a migration, skip that file. The newest migration is `202611210001_ai_foundation.sql`.
2. Copy `.env.example` to `.env.local` in this folder. Enter the HTTPS project URL and the **publishable** key from the Supabase dashboard. The key starts with `sb_publishable_`. HTTP is supported for local Supabase on `localhost`, `127.0.0.1`, or `[::1]`. Keep service-role and secret keys out of frontend files. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
3. In **Authentication → URL Configuration**, set the **Site URL** to the exact local address you use and add that address to **Redirect URLs**. For example, use `http://localhost:5173` in both places if that is the address you open. Keep email signups and email confirmation enabled. [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)
4. Restart the development server. Open the app, choose **Create an account**, and confirm the email to enter onboarding. A real account starts with your own saved records.

Run `npm.cmd run build` to check TypeScript and create a production bundle in `dist`. Run `npm.cmd test` for the isolated PostgreSQL regression tests. These commands check the code on this computer.

## Enable Stage 2E in your existing Supabase project

If the routine setup succeeded, run only this new habit migration. It is a different file from the earlier routine and calendar queries:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611180004_habit_tracking.sql"
```

In Notepad, press **Ctrl+A**, then **Ctrl+C**. Open the same Supabase project → **SQL Editor → New query**, paste with **Ctrl+V**, and click **Run** once. Supabase may ask for confirmation because the migration changes the schema and defines delete functions. This exact file adds the habit foundation and preserves existing records during setup. Expect **Success. No rows returned.** If an `ERROR:` appears, stop and keep its full text. Do not repeat earlier successful queries. Skip this file if it already succeeded.

Restart Align: press **Ctrl+C** in the PowerShell window running the app (answer **Y** if asked), then run `npm.cmd run dev`. Keep that window open and open the printed address. Sign in and choose **Goals → Habits**.

## Manually verify Stage 2E

1. Create a yes/no habit. Mark it complete, refresh, then undo it. The grid and history should match your saved check-in.
2. Create a numerical habit with a target of 8 glasses. Save 7, then 8. Only 8 meets the target. Create a duration habit with a target of 15 minutes and test 10, then 15.
3. Create a Weekly habit with a target of 4 days. Each day counts once when its amount target is met. Four successful dates meets the weekly goal; every day is not required. The first or otherwise partial active week is capped at available scheduled days.
4. Use Custom frequency and select only your preferred weekdays. Unchecked days are rest days and do not break the daily streak. Try previous/next week and This week. On your phone, swipe the grid sideways to see every day.
5. Open Goals → Routines, edit an unstarted routine and choose an existing habit under a step's Linked habit field. Save and complete that step. The habit should reach its date-specific target. Completing another linked step should keep one habit log, rather than add to the value.
6. Change the habit check-in from the Habits screen or Today. Linked saved routine steps should update immediately. Unchecking a linked step clears the shared value for that date. If today's routine was already started before adding the link, use a future date's checklist; started snapshots keep their original links.
7. Edit a habit's target or schedule and read the effective-date notice. Tracking changes start tomorrow, or next Monday if either rule is weekly. Past statistics should keep their previous targets. Archive/restore a habit and verify its history remains. Delete only a test habit after reviewing the history warning.
8. Sign out and back in. Verify habit values and routine progress persist. Use another account in a different browser profile to verify it sees only its own records.

Weekly targets count separate completed days, not multiple separately counted sessions on one day. Check-ins set the day's total. Monthly consistency includes weighted contributions from weeks crossing the month boundary. Current daily/weekly streaks are not reset while the current day/week remains open. Existing goal-link relationships are ready for Stage 3; the goal builder has not started.

The November 19 review requires no new SQL. If the habit migration and project-deletion migration already succeeded, skip them and refresh Align. Duration history uses minutes; changing a habit's type resets incompatible units while older history keeps its original type and unit.

## Enable Stage 2D in your existing Supabase project

If the earlier calendar setup succeeded, run only this new routine migration. It is a different file from the calendar queries:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611180003_routine_builder.sql"
```

In Notepad, press **Ctrl+A**, then **Ctrl+C**. In the same Supabase project, open **SQL Editor → New query**, paste with **Ctrl+V**, and click **Run** once. Expect **Success. No rows returned.** If an error appears, stop and keep the full error text. Do not rerun earlier successful migrations. If this routine migration already succeeded, skip it.

Restart Align: in the PowerShell window running the app, press **Ctrl+C** (answer **Y** if asked), then run `npm.cmd run dev`. Keep that window open. Open the printed local address, sign in, and choose **Goals → Routines**.

## Manually verify Stage 2D

1. Create a routine scheduled for today with two steps. Add instructions, step minutes, a category, icon, color, preferred time and reminder. Move the second step up, save, and open its checklist.
2. Check one step. Open Today and confirm the same step is checked. Complete the other step there, then return to the routine detail and refresh. Both should remain checked.
3. Skip and resume the routine. Partial step progress is retained. Try Complete all, then uncheck a step to reopen completion.
4. Edit a started routine and change a step's name. Today's saved checklist should keep its original step; a future scheduled date should preview the edited step with no completions. Future checkboxes are disabled. Edits to an unstarted checklist today take effect immediately.
5. Try Starter templates → Weekly curly hair care. Save it, then choose a future Sunday and Monday in its detail view. Sunday should show wash-day steps; Monday should show refresh steps. Change step weekdays in the builder to try your own plan.
6. Duplicate a routine and verify its progress is independent. Archive it, find it with Show archived, then restore it. Delete a test routine only after reviewing the permanent-history warning.
7. Sign out and back in. Your routines and saved completion history should remain. Try a narrow window/phone and another account in a separate browser profile; that account should show only its own data.

Schedules use your account timezone. A saved occurrence keeps its local date and timezone when preferences change. Today's checklists are generated when you load Align; unrecorded past dates are not backfilled. Reminders save their timing now; notification delivery arrives in Stage 5C. Habit links are implemented in Stage 2E above.

The Stage 2D review requires no additional SQL migration. If `202611180003_routine_builder.sql` already succeeded, refresh Align and continue testing. Saved dates that become future dates after a timezone change remain read-only until their scheduled date.

## Enable Stage 2C in your existing Supabase project

Apply only the calendar migrations you have not already run. If `202611180001_calendar.sql` already succeeded, skip it and run only the precision follow-up below. Otherwise, run the base calendar migration first:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611180001_calendar.sql"
```

In Notepad, press **Ctrl+A**, then **Ctrl+C**. In your Supabase project, open **SQL Editor → New query**, paste with **Ctrl+V**, and click **Run** once.

Then apply this follow-up using the same copy, paste and Run steps in a new query:

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611180002_calendar_precision.sql"
```

The follow-up preserves existing calendar records and corrects expansion of an existing recurring event that starts in the earlier repeated daylight-saving hour. If both calendar migrations already succeeded, no SQL setup is needed. Restart Align and open **Plan → Calendar**.

## Manually verify Stage 2C

1. Switch between Day, Week, Month and Agenda. Try previous/next, Today and Jump to date.
2. Create an event with a category, location, notes and a reminder. Edit it and refresh to verify persistence. Try an all-day event.
3. Create an overlapping event. Verify the warning and choose whether to allow the overlap.
4. Create a task, then select it under **Linked task** in a new event. Move the block using the editor or drag it to a different desktop slot and confirm the change. Verify the task's deadline stays the same.
5. Complete the task under Tasks or Today. Its calendar block should show the completion.
6. Create a recurring event. Edit one occurrence, cancel another and verify neighboring dates. Whole-series edits reset occurrence exceptions, as stated in the editor.
7. Create an event in another timezone and verify its displayed time. Try the calendar on your phone or in a narrow browser window; Agenda is the default mobile view.
8. Delete a test event, then verify your other events and tasks remain after signing out and back in.

Reminder timing is saved with events. Delivery will arrive with the notifications stage. Timed repeats keep their local time; skipped DST times move forward and future repeated hours use the later offset. Existing first-occurrence timestamps and unchanged time fields retain their saved precision and offset. All-day dates stay on the same calendar dates across display timezone changes.

## Enable Stage 2B in your existing Supabase project

If `202611170002_task_manager.sql` already ran successfully, continue to the manual checklist below. Otherwise, open the task migration using PowerShell.

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611170002_task_manager.sql"
```

In Notepad, press **Ctrl+A**, then **Ctrl+C**. In Supabase, open **SQL Editor → New query**, paste with **Ctrl+V**, and click **Run** once. You should receive a success message. Then restart Align and open **Plan**.

## Manually verify Stage 2B

1. In **Plan**, use **New project** to add a name, deadline and notes.
2. Add a task to that project. Enter a description, category, priority, due date, estimated minutes and two subtasks. Save, edit it, and verify your changes.
3. Expand **Subtasks** and check one step. Refresh and confirm the step stays checked.
4. Try the task views, search, priority/category filters and sorting. Archive a task, find it under **Archived**, and restore it.
5. Create a daily task due today. Complete it on **Today**, then open **Plan → Completed** and **Upcoming**. The completed record and the next incomplete occurrence should both exist. Daily, weekly and monthly repeats are supported.
6. Open the project to verify its tasks and progress. Edit project notes and verify they survive refresh.
7. Delete a task and confirm deletion. Try **Quick add**, then sign out and back in to check persistence.

Repeating tasks create the next occurrence after completion. Edits and archive/delete actions affect the selected occurrence. Future occurrences already created keep their own records. Browser filters and the selected project reset on refresh.

## Earlier account checks

Repeat these checks only if you have yet to verify them, or if you change the account setup.

1. Verify that your existing account's display name and timezone survive saving and refreshing.
2. Use **Forgot password?**, follow the emailed link, and verify your new password.
3. Use different browser profiles or different browsers for two accounts. Verify each sees only its own tasks.

The local build and tests cover the application and database policies. Live confirmation emails, reset emails, and cross-browser sign-ins must be verified with your configured Supabase project.

## What comes next

Stage 5D prepares the existing app for mobile and PWA use; native implementation and final deployment still need approval. The Analytics weekly download remains JSON as requested. See [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) for verification limits and [MOBILE_PLAN.md](MOBILE_PLAN.md) for the native iOS and Android release path.
## Install Align and test mobile preparation (Stage 5D)

No new SQL query, Supabase function deployment, API key or billing setup is needed for Stage 5D. Keep your existing environment configuration. Final hosting deployment has not been performed.

To preview the installable production version locally, open a **separate PowerShell tab** in the Align project folder. Run each line separately:

```powershell
npm.cmd run build
npm.cmd run preview -- --host 127.0.0.1 --port 4173
```

Leave that tab running and open **http://127.0.0.1:4173/** in Chrome or Edge. This is a separate browser origin from your usual development address, so it may ask you to sign in again. The normal development server remains available; it deliberately does not install the offline worker.

Open **Profile and settings → Install Align**, or expand **Install Align on this device** on the sign-in screen. Use the browser's install icon/menu when offered. On iPhone/iPad use Safari → Share → Add to Home Screen; on Android use the browser menu → Install app or Add to Home screen. Supported devices may use different wording. Installation does not grant notifications, app blocking, health or device screen-time access.

A phone cannot access your computer by opening `localhost` or `127.0.0.1`; those addresses point to the phone itself. Real phone installation requires an approved HTTPS test address. Ordinary HTTP over a local network is not sufficient for PWA verification. This stage does not publish that address or change your Supabase redirect allowlist.

After **Offline application files are ready** appears, public app files can reopen without the app server. Account loading, sign-in and database saves still need internet; private account records are not cached for offline access. Keep unsaved forms open, and explicitly retry failed saves when connectivity returns. A failed request can have an uncertain server outcome, so refresh and check the saved record before creating another copy. There is no offline write queue or closed-browser push.

When a new app version is available, save your work before choosing **Reload to update**. Reload other open tabs if they still display an older version. PWA/browser storage can be evicted by the device, requiring another online visit.

Manual device checks: install/reopen, sign in/out and recovery links, all five navigation sections, scrolling long forms with the software keyboard open, calendar scheduling and checkboxes, offline/reconnect, safe areas/rotation and an update with an unsaved draft. Repeat on actual iOS and Android hardware; browser-size testing does not replace these checks. See [MOBILE_PLAN.md](MOBILE_PLAN.md) for the native architecture, permissions and remaining release work.
