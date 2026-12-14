# Progress

Progress connects visual notes, live brainstorming, decisions, delivery, focus, team collaboration, and personal reflection.

This version runs locally without Firebase, Google sign-in, Gemini, or any cloud credentials. The uploaded screens and their playful sticky-note styling are retained. Local accounts and data from the existing repository remain compatible.

## Start

Install Node.js 22 or newer, then run these commands in this folder:

```
npm install
npm start
```

Open **http://127.0.0.1:8888**. Create a local account or sign in with an existing account. Keep the terminal open. The server saves data to `.progress-local.json`, which must stay private and is excluded from Git.

Read [LOCAL-SETUP.md](LOCAL-SETUP.md) for the complete setup, two-account testing instructions, supported features, and deployment preparation.

## Verify

```
npm run check
npm run build
npm test
npx playwright install chromium
npm run test:browser
```

The browser suite uses two independent browser contexts to exercise the workflow. API tests cover saved data, restart persistence, private records, team permissions, authenticated collaboration, and compatibility with the original API.

## Architecture

- Root HTML files: the existing original screens, preserved. `src/screens/` supplies the per-screen interactions, built with Vite; `src/lib/shell.ts` handles account and workspace loading.
- `src/lib/localAuth.ts` and `localService.ts`: local authentication and data subscriptions.
- `server/local-model.mjs`: local data adapter, validation, and permission checks.
- `scripts/local-app.mjs`: local HTTP server, JSON persistence, and authenticated WebSocket rooms.
- `server/model.mjs` and `server/api.mjs`: original data model and compatible HTTP API.
- `web/`, `scripts/build.mjs`, and `design/Progress___Screens.html`: retained earlier implementation and original design reference.
- `netlify/` and `db/`: earlier deployment files retained for the future hosting migration.

AI generation and GitHub activity are explicitly unavailable in local mode. Basic activity briefings work without AI. Collaboration updates saved records approximately every 0.7 seconds and shares cursors and round/focus timers through local WebSockets. Changes to the same record use the most recent save. This is a single-process local server.

Netlify Database, AI Gateway, and an appropriate hosted collaboration transport still need to be connected and tested before deployment. The retained Netlify function supports the earlier API and does not yet handle the new local routes. Nothing in `npm start` provisions or deploys cloud services.

## Latest source merge

The second uploaded ZIP adds screen modules, source comparisons, decision criteria and scores, milestones, focus/distraction tracking, preferences, audit history, and an explicit demo workspace loader. Its empty React starter, Gemini dependency, replacement single-page build, and public server binding were excluded. The twelve existing HTML files and original design export are retained unchanged. Sticky notes keep the original paper corners, tape, shadow and handwriting.

Use the workspace menu's **Explore design demo workspace** to load sample shared records deliberately. Existing accounts, passwords and records are preserved. Sample private records appear only inside their demo workspace; other users cannot see them. `npm run seed:demo` also creates the demo when it is absent; stop the server before running that command.

GitHub settings save a repository name; Calendar settings enable the local deadline view. Neither connects an external account or synchronizes data. Notification and advisory switches currently save preferences without scheduled delivery or AI processing. Harbor stays private in local mode. AI generation still requires the future server integration.
