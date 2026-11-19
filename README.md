# Align

Align includes Supabase accounts, onboarding, task/project management, the calendar with task time blocks, and Stage 2D routine building with dated recurring checklists.

If your calendar already works, continue with [Stage 2D](#enable-stage-2d-in-your-existing-supabase-project). Each migration runs once. Skip setup and account tests you have already completed successfully.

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

1. Create a Supabase project. In **SQL Editor → New query**, run each file from `supabase/migrations` once in filename order. If you already applied a migration, skip that file. The newest migration for this stage is `202611180003_routine_builder.sql`.
2. Copy `.env.example` to `.env.local` in this folder. Enter the HTTPS project URL and the **publishable** key from the Supabase dashboard. The key starts with `sb_publishable_`. HTTP is supported for local Supabase on `localhost`, `127.0.0.1`, or `[::1]`. Keep service-role and secret keys out of frontend files. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
3. In **Authentication → URL Configuration**, set the **Site URL** to the exact local address you use and add that address to **Redirect URLs**. For example, use `http://localhost:5173` in both places if that is the address you open. Keep email signups and email confirmation enabled. [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)
4. Restart the development server. Open the app, choose **Create an account**, and confirm the email to enter onboarding. A real account starts with your own saved records.

Run `npm.cmd run build` to check TypeScript and create a production bundle in `dist`. Run `npm.cmd test` for the isolated PostgreSQL regression tests. These commands check the code on this computer.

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

Schedules use your account timezone. A saved occurrence keeps its local date and timezone when preferences change. Today's checklists are generated when you load Align; unrecorded past dates are not backfilled. Reminders save their timing now; notification delivery arrives in Stage 5C. Habit links are prepared for Stage 2E.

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

Stage 2E adds habits and shared routine/habit completion after approval. See [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) for the remaining web stages and the native iOS and Android release plan.
