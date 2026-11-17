# Align

Stage 1 is a responsive web app with a Today dashboard, five workspace sections, skippable onboarding and a Supabase account foundation.

## Run it on your computer

From this folder, run these commands in PowerShell with Node.js 22.12 or newer installed.

```powershell
npm.cmd install
npm.cmd run dev
```

Open the local address printed in the terminal, usually [http://localhost:5173](http://localhost:5173). The app opens in labeled demo mode when Supabase is unconfigured. You can add and complete tasks, search records, change the theme and try setup through **Profile and settings → Preview onboarding**. Demo data stays in this browser.

## Enable real accounts

1. Create a Supabase project. Open its **SQL Editor**, paste the contents of `supabase/migrations/202611160001_align_foundation.sql` into a new query and run it once.
2. Copy `.env.example` to `.env.local` in this folder. Enter the HTTPS project URL and the **publishable** key from the Supabase dashboard. The key starts with `sb_publishable_`. HTTP is supported for local Supabase on `localhost`, `127.0.0.1`, or `[::1]`. Keep service-role and secret keys out of frontend files. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
3. In **Authentication → URL Configuration**, set the **Site URL** to the exact local address you use and add that address to **Redirect URLs**. For example, use `http://localhost:5173` in both places if that is the address you open. Keep email signups and email confirmation enabled. [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)
4. Restart the development server. Open the app, choose **Create an account**, and confirm the email to enter onboarding. A real account starts with your own saved records.

Run `npm.cmd run build` to type-check and create a production bundle in `dist`. Configure the same publishable settings before building for another environment.

## What comes next

Stage 2A expands quick task capture into full task and project management. See [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) for the remaining web stages and the native iOS and Android release plan.
