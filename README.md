# Progress

Progress is a shared workspace for brainstorming, making decisions, planning delivery, focusing, and reviewing work. The source ZIP includes the original 12-screen export, the app, local and hosted server adapters, and automated tests.

## Run locally

Use Node.js 22 or later. Run `npm start`, then open `http://127.0.0.1:8888`. The local server builds the app and saves data in `.progress-local.json`. Create an account to open a personal workspace. To try collaboration, create a team in Teams and use its invite link from a second browser profile.

## Work through the MVP

1. **Workspace** keeps notes and research sources. Start a brainstorm from the original Workspace toolbar.
2. **Live brainstorm** supports named sessions, sticky notes, shared cursors, dragging, linked ideas, and freehand ink. Select a note to edit its title, details, position, or link. Use **Copy board link** to share with existing workspace members. End a session to make its work read only and reveal the original celebration.
3. **Junctions** turns brainstorm ideas into options. Team members can vote on options. Mark the selected option complete and use **Plan in Ship**.
4. **Ship** connects projects to decisions and tasks to projects. Assign tasks, record delivery, and post team check-ins. The delivery report uses current task status.
5. **Sprint** records focus sessions. **Lantern** shows recorded work, tracks private experiments, and lets the team post retrospective notes.
6. **Harbor** stores private wellbeing check-ins and journal entries and offers a recovery break. **Teams** shows contributions from shared ideas, completed tasks, and check-ins. Owners manage member roles.

The build reuses the uploaded screen layouts, type, colors, navigation, hero actions, and original canvas styling. Live data replaces sample records in the active layouts. The original upload in `design/Progress___Screens.html` is preserved byte for byte. The original standalone confetti variant remains available at `/confetti.html`.

## Verify

- `npm run build` generates the 12 screen routes in `dist/`.
- `npm test` runs the HTTP integration test against a disposable local server. It checks persistence across restart, workspace permissions, private records, board isolation, revision conflicts, strokes, and voting.
- `npm ci`, `npx playwright install chromium`, and `npm run test:browser` run the Chromium suite. It uses two separate browser contexts to test account creation, invitations, synchronized mind maps, decisions, delivery, check-ins, focus, reviews, Harbor privacy, roles, settings, and sign-out.

## Deploy on Netlify

1. Import this source as a Git repository or link it with the Netlify CLI. Use the included `netlify.toml` and Node 22 or later. Deploy from source so Netlify bundles the API function alongside the generated HTML.
2. The project includes the official Netlify Database package and a versioned migration under **netlify/database/migrations**. Netlify can provision the database and apply the migration during deployment. The function uses the database for its current deploy context.
3. Optionally enable AI Gateway and set `PROGRESS_AI_MODEL` to a supported model. The function reads `OPENAI_BASE_URL` and `OPENAI_API_KEY` from its environment. The Home briefing can send up to 20 open task titles to the model. It falls back to workspace task counts when the gateway is unavailable. Private entries are excluded.
4. Set **PROGRESS_TEST_URL** to the dedicated deployment HTTPS URL and **PROGRESS_TEST_AI** to **1**, then run **npm run test:browser**. The suite creates two synthetic accounts and a team on the target site.

[Netlify Database tooling](https://docs.netlify.com/build/data-and-storage/netlify-database/tooling/) · [AI Gateway overview](https://docs.netlify.com/build/ai-gateway/overview/)

## Limits

- Mind maps poll for saved changes about every 800 ms in an active tab. Presence updates about every 700 ms and expires after five seconds. A drag or stroke is shared on release, and competing edits to the same note are revision-checked. Simultaneous text editing and streaming in-progress ink are outside this MVP.
- Local persistence supports a single server process per data file. The hosted adapter serializes writes in one PostgreSQL row, which is sized for a small team demo. The active focus timer stays in the browser until the session is saved.
- Sign-in uses email and password. Google sign-in, password recovery, email verification, and email delivery are outside this MVP. An invite code remains valid until a team manager replaces it.
- Research comparison, advanced analytics, and direct messages are outside this MVP. The hosted database and AI Gateway require live site provisioning to verify end to end.

