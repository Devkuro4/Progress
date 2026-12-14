# Running Progress on your computer

Use Node.js 22 or newer. Open a terminal in the Progress folder and run:

```
npm install
npm start
```

Open http://127.0.0.1:8888. Leave the terminal open while using Progress. Stop it with Ctrl+C. The server rebuilds the screens each time it starts; restart after changing source files.

Use **Create local account** on the sign-in screen, with an email and a password of at least eight characters. Existing accounts from this folder still work. Google sign-in is hidden in local mode. No Firebase project, Gemini key, database account, or AI key is required.

Your accounts, workspaces, boards, messages, private entries, and focus sessions are stored in `.progress-local.json` in the folder where you run `npm start`. This file is excluded from Git and source ZIPs. Do not delete it to update the application. Back it up while the server is stopped. Passwords are salted and hashed, and sessions use HTTP-only cookies. Only the local computer can reach the server by default.

To test two accounts, use a normal browser window for one and an incognito/private window for the other. Create a team in Teams, create an invite, and use it to join with the second account. Both accounts must select the same workspace and brainstorm session. Board updates refresh about every 0.7 seconds; cursors and shared round/focus timers use a local WebSocket connection. Completed timers and other saved data survive restarting the server. An interrupted personal focus timer is kept in that browser's storage by the screen code.

## What works locally

- Email/password accounts and persistent sign-in.
- Personal and team spaces, invites, member profiles, and owner-controlled roles.
- Notes, documents and sources; brainstorm sessions, sticky/text/image nodes, connections, drawing, voting, comments, and live cursors.
- Decisions linked to ideas, projects linked to decisions, assigned tasks, goals, blockers, check-ins, announcements, events, and retrospectives.
- Personal focus/recovery logs, shared focus timers, experiments, journal and wellbeing entries.
- Team channels and private direct messages between workspace members.
- Activity-based briefing without AI generation.

## Current limitations

AI generation is intentionally unavailable until we configure Netlify AI Gateway. The AI buttons show an explanation; they do not produce pretend responses or call Gemini. Activity briefings are calculated from saved records and labelled “Workspace activity.”

GitHub activity fetching is not connected; repository settings can be saved. Image nodes use image URLs rather than an upload service. Collaboration supports local browser sessions on one computer; internet collaboration needs a hosted backend and a supported realtime transport. Simultaneous edits to one record use the most recent save, rather than character-by-character conflict merging. No email delivery, password reset, account verification, or production rate limiting is implemented for local accounts.

## Deployment later

Do not upload this local version to Netlify and expect the server to run there. Its new `/api/local` routes and WebSocket server run in Node on your computer. The repository retains the earlier Netlify database/function files as a migration starting point; they do not serve this new interface yet.

Before deployment, adapt these routes to Netlify functions and Database, choose a hosted collaboration transport, connect AI Gateway on the server, and migrate the local records deliberately. Keep credentials out of the browser and Git. Run the two-account workflow again against the deployed backend before publishing. No deployment or cloud provisioning is performed by the local setup.

## Checks

```
npm run check
npm run build
npm test
npx playwright install chromium
npm run test:browser
```

The original `web/` and design export are retained for comparison; the active interface is `src/screens/` and the existing twelve root HTML screens. The original HTTP API is retained for data compatibility. The newer ZIP's empty React starter and cloud-only dependencies were excluded.

The workspace menu can load the design demo explicitly. Existing data is never replaced by the demo loader. Demo private entries stay in the demo workspace. New preferences, decision criteria, comparison views, milestones and distraction logs save locally. External GitHub/calendar synchronization, scheduled notifications and AI generation remain unavailable; saving a setting does not provision a cloud service.
