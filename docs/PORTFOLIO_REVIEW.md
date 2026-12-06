# Portfolio review

December 6, 2026. This repository is a public source/demo portfolio, not a live hosted service.

## Publication boundaries

- Demo screenshots and video use sample data in a separate local workspace. No authenticated records, journal entries, passwords or tokens are shown.
- Resumes, local environment values, generated server bundles, temporary tooling and assistant configuration remain outside published content.
- Real AI is coming soon. Premade replies and rules-based planning are described accurately; no model-provider account or billing was activated.
- The local demo works without Supabase credentials. Production demo access remains disabled; no public app was deployed.

## Repository/history review

Before portfolio changes, scanned all 39 reachable commits and 527 unique historical file blobs, about 12.45 MB. Checked recognized private-key/API-key/database-credential/privileged-JWT patterns, personal-provider email addresses, project/key identifiers and sensitive file paths. No recognized credentials or personal-provider email addresses were found in file content or commit metadata. The flagged server `.env.example` contains empty or example configuration only.

Historical README versions contain machine-specific Windows account paths. Current setup documentation uses generic paths; the history was not rewritten. This review is a bounded check, not proof that every possible form of sensitive information is absent.

## Verification

- `npm run check`: 263 tests passed; lint, frontend/server TypeScript, production/PWA build and release-asset checks passed. Existing nonblocking bundle-size warning retained.
- Local sample startup was checked with backend configuration disabled. Opening sample mode showed the canonical demo records without a Supabase account or console errors.
- All new README/setup/demo links resolve to local files; no machine-specific user paths remain in those current guides.
- Video: 97 seconds, H.264, 1280×720, captioned still-image walkthrough, no audio. Successfully encoded and fully decoded; three representative frames were inspected for text/caption fit. SRT captions and a text transcript are included.
- Screenshots: 1280×720 desktop and 390×844 mobile browser viewport. These are not real phone or native-app verification.

The GitHub workflow is configured to repeat automated checks with public placeholders. Check its actual run result on the repository rather than treating the presence of a workflow as evidence of a pass.
