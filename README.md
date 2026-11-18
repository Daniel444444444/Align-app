# Align

Align includes the responsive app foundation, Supabase accounts, onboarding, and the Stage 2B task manager with projects, subtasks, archive/restore, filters, and recurring tasks.

If signing in already works, continue with [Stage 2B](#enable-stage-2b-in-your-existing-supabase-project). Each migration runs once. You can skip setup and account tests you have already completed successfully.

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

1. Create a Supabase project. In **SQL Editor → New query**, run each file from `supabase/migrations` once in filename order. If you already applied a migration, skip that file. The newest migration for this stage is `202611170002_task_manager.sql`.
2. Copy `.env.example` to `.env.local` in this folder. Enter the HTTPS project URL and the **publishable** key from the Supabase dashboard. The key starts with `sb_publishable_`. HTTP is supported for local Supabase on `localhost`, `127.0.0.1`, or `[::1]`. Keep service-role and secret keys out of frontend files. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
3. In **Authentication → URL Configuration**, set the **Site URL** to the exact local address you use and add that address to **Redirect URLs**. For example, use `http://localhost:5173` in both places if that is the address you open. Keep email signups and email confirmation enabled. [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)
4. Restart the development server. Open the app, choose **Create an account**, and confirm the email to enter onboarding. A real account starts with your own saved records.

Run `npm.cmd run build` to check TypeScript and create a production bundle in `dist`. Run `npm.cmd test` for the isolated PostgreSQL regression tests. These commands check the code on this computer.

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

Stage 2C adds calendar scheduling after approval. See [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) for the remaining web stages and the native iOS and Android release plan.
