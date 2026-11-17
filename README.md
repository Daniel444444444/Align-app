# Align

Stage 1 is a responsive web app with a Today dashboard, five workspace sections, skippable onboarding and a Supabase account foundation.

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

1. Create a Supabase project. Open its **SQL Editor**, paste the contents of `supabase/migrations/202611160001_align_foundation.sql` into a new query and run it once. Then run `supabase/migrations/202611170001_profile_preferences.sql` in another new query. If you already ran the foundation migration, run only the newer profile preferences migration.
2. Copy `.env.example` to `.env.local` in this folder. Enter the HTTPS project URL and the **publishable** key from the Supabase dashboard. The key starts with `sb_publishable_`. HTTP is supported for local Supabase on `localhost`, `127.0.0.1`, or `[::1]`. Keep service-role and secret keys out of frontend files. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
3. In **Authentication → URL Configuration**, set the **Site URL** to the exact local address you use and add that address to **Redirect URLs**. For example, use `http://localhost:5173` in both places if that is the address you open. Keep email signups and email confirmation enabled. [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)
4. Restart the development server. Open the app, choose **Create an account**, and confirm the email to enter onboarding. A real account starts with your own saved records.

Run `npm.cmd run build` to type-check and create a production bundle in `dist`. Configure the same publishable settings before building for another environment.

## Update an existing Stage 1 database

Open the following file in Notepad, select all its contents with **Ctrl+A**, and copy with **Ctrl+C**.

```powershell
notepad "C:\Users\danie\OneDrive\Documents\ChatGPT\Align app\supabase\migrations\202611170001_profile_preferences.sql"
```

In your Supabase project, open **SQL Editor → New query**, paste the contents, and click **Run** once. This adds timezone preference saving. Restart your local Align server after configuration or application changes.

## Manually verify Stage 2A

1. Create an account and confirm its email. Complete or skip onboarding questions.
2. Open **Profile and settings**, edit your display name and timezone, and save. Refresh and verify both values remain.
3. Add a task with Quick add. Sign out, then sign in again. The task and profile should remain.
4. Use **Forgot password?** and follow the emailed link. Set a new password and verify that it signs you in.
5. Sign into another account in a private browser window. Its dashboard should show its own records. Add a task there, then verify the first account still shows only its own tasks.

The local build and tests cover the application and database policies. Live confirmation emails, reset emails, and cross-browser sign-ins must be verified with your configured Supabase project.

## What comes next

Stage 2A strengthens authentication and database access. Stage 2B expands task, project and calendar management after approval. See [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) for the remaining web stages and the native iOS and Android release plan.
