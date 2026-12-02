# Claude usage dashboard

Mobile dashboard (PWA). The Home tab tracks Claude session and weekly usage (numbers typed in with the + button, saved on the phone). The Lights tab controls Hubspace lights.

Run locally: `npm start` then open http://localhost:3000

## Deploy on Railway

New Project, Deploy from GitHub repo, pick this repo, then Generate Domain. No build step, no dependencies.

## Lights (Hubspace)

Hubspace has no official API. `hubspace.js` follows the login and device calls used by the open-source `aioafero` library, so a Home Depot change can break it.

Railway → Variables:

| Variable | What it is |
| --- | --- |
| `APP_PIN` | Required. PIN the app asks for before it will touch the lights. |
| `HUBSPACE_USERNAME` | Your Hubspace login email. |
| `HUBSPACE_PASSWORD` | Your Hubspace password. |
| `HUBSPACE_REFRESH_TOKEN` | Optional. Skips the password login. |
| `SESSION_FILE` | Optional. Where the login session is saved (default `data/session.json`). |

If your Hubspace account has a login code, the app asks for the code the first time and after each redeploy, because Railway wipes the disk. A Railway volume mounted at `/app/data` keeps the session between deploys.

On/off, brightness, white temperature, color and daily schedules are supported. Anyone with the link still needs `APP_PIN`.

`WEATHER_LAT`, `WEATHER_LON`, `WEATHER_NAME`, `AVIATION_STATIONS`, `AVIATION_BACKUP` (all optional) | Weather location (default Mexicali), the airports shown on the weather page (default `MMML,KCXL,KIPL,KNYL,KSAN`) and spare airports that appear only when a main one has no fresh report (default `KNJK,KYUM,MMTJ,KTRM,MMPE`).
`RAILWAY_API_TOKEN` (optional) | Optional. A Railway account token (Account settings → Tokens). Turns the Railway spend tile from an estimate into your real usage. `RAILWAY_WORKSPACE_ID` is optional if you have more than one workspace.
`SCHEDULE_TZ` (optional): time zone for light schedules | Optional. Time zone for light schedules (default `America/Tijuana`, Pacific). Schedules are saved next to the session file on the volume.


## Files
- `server.js`: setup and routing. `routes/*.js`: one file per feature (lights, stats, claude, health, settings, mcp).
- `index.html`, `app.css`, `app.js`: the app. `sw.js`: service worker (its cache number is the app version).
- `hubspace.js`, `schedules.js`, `metrics.js`, `railway.js`, `claudelog.js`, `usagestore.js`, `healthstore.js`, `backups.js`, `mcp.js`: server modules.
- `SETUP-CLAUDE.md` (connector and Action button), `SETUP-HEALTH.md` (Apple Watch sync), `PLAN.txt` (roadmap).


## Face ID

Settings > Security > "Set up Face ID" registers a passkey (WebAuthn). The server (passkeys.js, routes/passkey.js) stores only the public key in `passkeys.json` next to the other data files and checks a signed challenge; no outside packages. With Face ID on, the phone forgets the PIN and keeps only a 12 hour session token in memory. The app locks on every launch and after 5 minutes in the background. "Use PIN instead" always works, and the Claude connector still uses the PIN. Optional env var: `PASSKEY_RP_ID` (defaults to the site's host name).

## Weather dots and loader

Weather widgets (Home weather tile, Weather page hero, Wind, UV and Air quality tiles) have a dotted-glow canvas behind them (`dotGlow()` in app.js). Only the glowing dots take the severity colour: dark blue = good, yellow to orange = getting bad, red = dangerous. Severity comes from `wxSeverity()`: worst of feels-like heat or cold (tied to the heat alert setting), air quality, UV, wind gusts and storm codes. Loading states use the three-dot bouncing `loaderOne()`.

The Welcome to Jarvis screen plays once per app launch, right after the first successful login (Face ID or PIN), not before it. The Steps tile uses the same dotted glow in purple.

Top bar order: Edit widgets (the + tile on Home) has up/down arrows next to each top-bar item (Lights, Claude, Railway, Server, Claude log). The order is saved in this browser (`claude-usage-chiporder`). "Show all widgets" in Settings also resets the order. The Steps tile's dots run at 50% with no steps and reach full brightness at the 10,000 goal.

Status dots (top bar): the Lights chip has a dot, green when any light is on and red when all are off. The Server chip's dot comes from a ping to `/healthz` every 30 seconds while Home is open (not counted in the request stats): green = answered in under 1.5 s, yellow = slow, red = no answer (the chip then says "Offline").

Welcome screen is off by default. Turn it on in Settings > App > "Welcome screen" (saved per phone in `claude-usage-welcome`). When on, it plays once per launch after login.

World map: the Home camera placeholder was replaced by a dotted world map (dark version of Aceternity's "World Map", ported to plain JS/CSS). Land outlines are drawn by hand in `worldmap.js` and turned into dots; the six routes are the demo's placeholders (`WM_ROUTES` in app.js). The arcs draw once, then stay still.

Stats page gradient frames (port of Aceternity "Background Gradient"): Claude usage, Uptime and Hubspace latency have an animated gradient ring coloured by state. Claude usage: teal under 60%, yellow 60-90%, red 90%+ (worst of session and week). Uptime: teal normally, yellow if the server restarted in the last 10 minutes or is slow, red if it does not answer. Latency p95: teal under 1.5 s, yellow 1.5-2.5 s, red 2.5 s+ (no frame until there are calls).

Notifications (Web Push, no outside packages): `webpush.js` (VAPID keys and message encryption), `alerts.js` (checks every minute), `routes/push.js`. Settings > Notifications turns it on for this phone (iPhone: only works from the Home Screen app, iOS 16.4 or newer). Alerts: heat (your heat alert, once a day), Railway spend at 80% and 95% (once per period), Claude usage at 80% (once per window). The VAPID key and phone subscriptions live in `push.json` next to the other data files, so they survive redeploys only if that folder is on the Railway volume. Optional env var: `VAPID_SUBJECT` (defaults to the site's Railway domain). Railway spend now has the same gradient frame as the other Stats tiles.


Agents: the Projects tab lists what each Claude agent says it is working on (Needs you / Working now / Quiet / Finished), and Home has an Agents tile (ring = working agents). Agents report in with the connector tool `report_agent` (name, task, status working/waiting/done, note) or POST /api/agents with the PIN. A `working` agent that stays silent for 30 minutes shows as quiet; records are kept 48 hours (agents.json). Tap an agent card to remove it.

BajaMotors: Home has a BajaMotors tile and a detail sheet with the cars in your pipeline (Watching, Bought, Repairing, For sale, Sold), money out, money in, profit, and an USD/MXN switch that uses the live exchange rate (open.er-api.com, refreshed every 6 hours, falls back to 18 until the first lookup). The app only shows the cars; you update them by telling Claude, which uses the connector tools `update_car` (name, stage, buy, addRepair, addOther, ask, sold, currency USD/MXN, note) and `list_cars`, or POST /api/cars with the PIN. Pesos are converted to dollars at the rate of that day and stored in dollars (cars.json, included in backups). Tap a car to remove it.

Rearranging Home: touch and hold any widget (or tap Edit widgets, then Rearrange Home) and Home starts to jiggle like iOS. Drag a widget to a new spot, including into another section (Favorites, Lights, More; the round chips at the top reorder among themselves). The minus badge hides a widget, the bar at the top has Reset (original order), Widgets (switch widgets back on) and Done. Dragging near the top or bottom edge scrolls the page. The layout is saved in this browser (claude-usage-layout); the engine is homeedit.js, the order logic is in app.js.

Bottom bar: Home, Projects, Lights, Stats, System on the first page, Weather and Settings on the second. The Calendar tab was removed.

System page: **Tasks for Claude** (type something Claude should do, then tell Claude "check my dashboard tasks"; Claude reads it with `list_tasks`, marks it working or done with `update_task` and leaves a note, and the page updates on its own; done tasks are kept 7 days) and **Server** buttons (Back up now, Send test alert, Refresh all). Tasks are stored in `tasks.json` next to the session file and included in backups. If `ROUTINE_FIRE_URL` and `ROUTINE_FIRE_TOKEN` are set (see SETUP-CLAUDE.md), each new task also starts a Claude session through a routine API trigger (`routine.js`); the task shows an Open chat link and Claude's note. Files: `taskstore.js`, `routine.js`, `routes/tasks.js`, `syspage.js`, `syspage.css`.

Boot screen and live terminal: at launch the app shows a terminal that checks the server, your PIN, lights, agents, cars and weather for real (about 2 seconds when everything is fine). If the server is restarting, for example after an update, it waits and says so for up to a minute, then opens the app anyway. Tap to skip; it can be switched off in Settings (Boot screen) and shows once per launch. The terminal on Home is now a live feed of what the server does. It keeps one connection open (GET /api/activity/stream, the server writes each event the moment it happens, about 10 to 15 ms to the screen) and falls back to asking GET /api/activity every few seconds if streaming is blocked: restarts, every connector call Claude makes (update_car, report_agent, set_light and so on), changes made from the phone, background checks, backups and alerts. While something runs, the terminal header and the round logo at the top of Home pulse, a Claude connector call also flashes the island, and Home reloads its data. The feed is in memory and starts empty after a restart. The old typing demo is still in terminal-demo.js but no longer mounted.

Alerts: besides heat, Railway and Claude usage, the server can notify for lights left on after 12:30 AM, Hubspace login or connection trouble, 5 or more server errors in 10 minutes, and a car stuck too long (bought 7+ days, repairing 14+, for sale 30+). Each one has its own switch in Settings > Notifications (stored on the server in push prefs).

Stats > Trends: `history.js` saves one record per day (lights-on time, requests, errors, latency, memory, Railway usage, tasks, cars) to `history.json` next to the other data files, sampled every 5 minutes. `GET /api/history?days=N` returns it with the Apple Watch health days. The Trends view draws 7/30/90-day charts from it (tap or drag a chart to read any day). History survives redeploys only if the data folder is on the Railway volume. It is included in backups.
