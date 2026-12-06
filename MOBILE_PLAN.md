# Align mobile plan

Stage 5D · December 3, 2026. Preparation only: no app-store submission, native project, native permissions, production deployment or paid service was enabled.

December 5 scope update: Stage 6 now means **web MVP QA and deployment preparation**, as explicitly requested. It does not authorize native implementation. The recommendation and physical-device/store gates below remain unchanged. Web account export/deletion now have reusable owner-scoped backend contracts; a later native client needs native secure reauthentication and private-file sharing/download adapters. See MVP_RELEASE_REPORT.md for current web verification and hosting status.

## Recommended approach

Keep the React/Vite web application and its PWA. Build a separate **React Native application with Expo development builds** when native work is authorized. Share the domain rules and Supabase backend, then introduce native screens gradually. This is an architectural recommendation based on Align's requested Screen Time extensions, widgets, health integrations and mobile lifecycle needs; it is not a claim that Expo provides those features automatically.

Capacitor is the faster route if the immediate goal becomes packaging today's web UI. Its runtime can be added to an existing JavaScript project and bridges native features through plugins ([Capacitor overview](https://capacitorjs.com/docs), [plugins](https://capacitorjs.com/docs/v8/plugins)). It still needs custom Swift/Kotlin work for specialized features. Expo development builds support custom native code/configuration; Expo Go alone is insufficient for this product's eventual native requirements ([Expo custom native code](https://docs.expo.dev/workflow/customizing/), [development builds](https://docs.expo.dev/develop/development-builds/introduction/)).

| Decision | React Native + Expo | Capacitor |
| --- | --- | --- |
| Existing HTML/CSS screens | Reimplement presentation with native components; keep web working | Reuse nearly all screens inside a WebView |
| TypeScript models, validation, calculations, RPC contracts | Reuse after extracting browser dependencies | Reuse directly, with platform adapters |
| Touch, keyboard, navigation, accessibility | Native components/navigation; dedicated platform testing | Web layout plus WebView/keyboard/safe-area testing |
| Screen time and blocking | Custom native modules/extensions and platform approval | Custom plugins/extensions and the same platform approval |
| Widgets and health | Native integrations outside the JS screen lifecycle | Native integrations outside the WebView lifecycle |
| Maintenance | Two presentation layers, shared domain/backend, platform-specific modules | One principal presentation layer, plugins plus native projects |
| Best fit for Align | Recommended long-term native product | Good alternative for an earlier web-wrapper beta if scope is narrowed |

Neither choice bypasses operating-system limits, store policies or user consent. Validate the most uncertain native capability in a small spike before committing to a release promise.

## Reuse boundaries

Do not reorganize the entire repository during preparation. A later incremental workspace could contain `apps/web` (this application), `apps/mobile` (Expo), `packages/domain` and `packages/contracts`. Keep current imports stable until extraction is authorized and verified.

- Reuse `src/lib/model.ts`, task/calendar/routine/habit/goal/dashboard/analytics calculations, focus timestamp arithmetic, notification candidates/quiet hours and wellness validation. Audit each module's dependency graph before extraction: some files mix portable rules with browser/demo adapters. `calendar.ts` and the Temporal polyfill need runtime parity tests on the chosen Hermes/native version.
- Shared server contracts and strict schemas in `supabase/functions/_shared` remain reusable where they are pure. Do not bundle Edge handlers, server request leases, provider secrets or privileged database clients into either frontend.
- Keep React DOM components, CSS, HTML dialogs, SVG charts, `window.location.hash`, media queries and DOM focus management in the web presentation. Native gets its own navigation, controls, charts and accessibility implementation.
- Replace local/session storage, Web Locks, Web Audio, Notification API, service workers, install prompts and document visibility with explicit platform adapters. Keep the canonical owner-scoped database identities, row versions, occurrence dates and stable request IDs unchanged.
- Continue using PostgreSQL migrations/RLS and the same authenticated RPCs. Existing `model.ts` and feature DTOs are the present client contracts; the repo does not yet have a generated full database type package. Generate and review `Database` types from an authorized schema export later, alongside typed RPC contracts, without exposing credentials. Do not pretend browser storage adapters are suitable native secure storage.

## Authentication and data

Keep the publishable key public and all privileged/provider secrets server-side. Native must use a reviewed Supabase session-storage adapter backed by platform secure storage, with storage-size/chunking and refresh-token lifecycle tested. Expo's SecureStore uses encrypted local device storage ([SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/)). Do not copy web localStorage tokens into a mobile build or place credentials in notification/widget payloads.

Add separate, allowlisted app links/universal links and recovery/OAuth redirects, validate callback origin/path and PKCE/state as appropriate, test cold/warm launch and cancellation, and preserve the existing authentication gate. Installed web apps can have browser-specific session containers; never promise automatic Safari/Chrome/PWA sign-in sharing. Reuse RLS and owner checks; device UI restrictions are not authorization. Revocation, logout, account switching, notification routing and pending response isolation need physical-device/two-account tests.

## Native capability requirements

| Capability | iOS | Android | Remaining work |
| --- | --- | --- | --- |
| Push | APNs credentials, push entitlement, explicit permission, device token lifecycle | FCM configuration, notification channels and applicable runtime permission | Server scheduler/queue, protected token registration and deletion, provider receipts/retries, quiet hours and source cancellation; existing foreground receipt claims alone are not a push worker |
| Secure sessions | Keychain-backed adapter | Keystore-backed adapter | Refresh/resume/logout and lost-device tests; no service-role key on device |
| Screen time | FamilyControls, DeviceActivity, ManagedSettings; user authorization and distribution entitlement for app/extensions | UsageStatsManager with usage-access special permission; not equivalent to blocking | Native feasibility spike, privacy-preserving selectors/reports and revocation handling |
| App/website blocking | Shield configuration and monitor extensions where permitted, app groups/entitlements as needed | No universal consumer blocking API; assess permitted accessibility or VPN approaches only if justified | Policy review and explicit disclosure/consent; VPN/domain filtering cannot promise universal app blocking or inspect encrypted page content |
| Home widgets | WidgetKit extension, approved shared snapshot/app group design | App Widgets/Glance with separate update/lifecycle behavior | Small privacy-filtered read model, authenticated refresh policy, deep links and stale-state disclosure |
| Health | HealthKit capability, usage descriptions and per-type consent | Health Connect permissions, compatible devices/versions and Play health declarations | Separate opt-in, minimum data types, on-device/server storage decision, retention/deletion and revocation; no automatic AI sharing |

Screen Time distribution requires Apple's entitlement request for the app and its relevant extensions ([Apple entitlement guide](https://developer.apple.com/documentation/FamilyControls/requesting-the-family-controls-entitlement)). Android usage statistics require usage access and do not grant control over other apps ([UsageStatsManager](https://developer.android.com/reference/android/app/usage/UsageStatsManager)). Google Play restricts AccessibilityService use and requires the relevant declarations/disclosures; a productivity app must not claim to be an accessibility tool merely to obtain access ([Play policy](https://support.google.com/googleplay/android-developer/answer/10964491)). Store acceptance is not guaranteed.

Push implementation references: [Expo notifications](https://docs.expo.dev/versions/latest/sdk/notifications/). Widgets: [Apple WidgetKit](https://developer.apple.com/documentation/widgetkit), [Android widgets](https://developer.android.com/develop/ui/views/appwidgets/overview). Health: [HealthKit authorization](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data), [Health Connect publishing](https://developer.android.com/health-and-fitness/health-connect/publish). Recheck these requirements before native implementation and store submission.

## Stage 5D web/PWA behavior

- Manifest, 192/512 PNG icons, maskable icon, Apple touch icon and theme metadata. The icon is a code-rendered adaptation of the existing orbit mark; source SVG and reproducible Windows generation script are committed.
- Production builds generate a content-versioned worker and precache public application files including lazy screen chunks. No new dependency is required. Development mode does not register the worker.
- The worker never caches account/API/Edge/auth responses, writes, bearer-authorized requests or arbitrary runtime files. Navigation with recovery parameters maps to the public index cache key; parameters are never stored in cache. The original URL remains available to the existing auth handler.
- Offline can reopen the public shell after a successful first online preparation. Account access/saves still require connectivity; already displayed records remain only in current application memory, and are not a new offline database. No background replay or conflict-resolution queue is implemented. Failed saves remain errors; do not claim a change was saved. On reconnection retry an action explicitly.
- Updates wait and offer Reload to update with an unsaved-edit warning. Do not activate or reload automatically while someone edits. Other open tabs may need reloading after an update. Static shell versioning must stay aligned with assets. Future hosting should serve `/sw.js`, `/index.html` and the manifest with revalidation and correct MIME types, hashed assets immutable; deploy shell/assets/worker together and avoid deleting prior assets while older tabs may still be open.
- No push handler, background sync, native permission simulator, device screen time or blocker was introduced. The earlier best-effort browser alert limits remain unchanged.

## Installation and verification

See README.md for beginner steps. HTTPS is required off localhost; a phone's `localhost` refers to that phone, and an ordinary HTTP LAN URL does not establish PWA support. No public host was deployed in this stage. Installation UI differs across browsers, and installation can be unavailable inside embedded browsers ([MDN installability](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)). Use the normal supported browser when testing.

Release gates still required on real iPhone/iPad and Android: home-screen install/relaunch, login/recovery/sign-out/account separation, rotation/notches, large text/screen readers, software keyboard and scrolled dialog submits, touch calendar/checklists, timer background/resume, offline first/revisit/reconnect, update with unsaved edits and multiple tabs, storage eviction and permission denial. Browser emulation is not physical-device evidence. App-store credentials, signing, entitlements, privacy forms, native projects and final deployment remain future authorized work.
