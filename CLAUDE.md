# Instructions for Claude (read this first)

This repo is Luis's personal mobile dashboard ("a little of everything" app): lights (Hubspace), Claude usage/log, Railway spend, Apple Watch health, weather, BajaMotors cars, tasks, and a Stats tab with daily Trends charts. Hosted on Railway: https://hopefully-this-works-production.up.railway.app

## How to work with Luis
- He works only from his iPhone and does not write code. He describes what he wants; you build it. Never ask him to edit files or run terminal commands.
- Push changes straight to `main`. No pull requests. Railway redeploys on every push.
- Keep explanations short and direct. Give copy-paste-ready text when he has to do something himself (e.g. a Railway variable).
- His design ideas are suggestions: say whether each one is a good idea before adding it.
- Dates and times: Pacific (America/Tijuana), never UTC.
- Test before pushing: run `node --check` on edited files, start the server locally (see below), hit the API, and screenshot UI changes with headless Playwright at 390x844.

## Architecture
- Zero-dependency Node server (`server.js`), vanilla JS front end (`app.js`, `app.css`, `index.html`), installable PWA (`sw.js`, `manifest.webmanifest`). No npm packages; do not add any.
- Look: `apple.css` loads last and gives the app its Apple style (grey page, white cards, system font, frosted tab bar). Art widgets (weather, steps, agents, BajaMotors, map) stay dark on purpose. The Lights tab is styled in the Lights section of `app.css`: white top, the light's own colour glowing in the middle, black below; its glow colour is the `--gc` variable set by `paintLamp` in `app.js`. New static files must be added to `FILES` in `server.js` and `SHELL` in `sw.js`.
- Slim HOME app for now: Luis wants just a main page and the Lights pages. `LIGHTS_ONLY = true` near the end of `app.js` adds `html.lights-only` (hides the tab bar) and opens `#view-main`: a purple-black page with a greeting and four cards (`renderMain`, built by `mainCard`: icon, a toggle or chevron, title, subtitle and a value pill at the bottom; a full-card `.mn-hit` button sits under the toggle so buttons never nest): Room → Lights (its orange toggle switches all lights), Automations → `#view-auto`, Energy → Lights > Stats, Scenes → the scenes on Lights. The Lights page has a back button (`#lvHomeBtn`) to it. The main page is exactly one screen with no page scroll ("HOME app fit" block in `app.css`): `100dvh`, safe areas via `--sat`/`--sab`, grid rows that stretch, tighter cards under 830 px tall and fewer weather stats under 700 px. Keep anything new on it inside that height; test at 375x667 up to 430x932. All other pages are still in the code; set `LIGHTS_ONLY` to false to bring the full app back. The app reloads itself on a new deploy when it comes back on screen (version check at the end of `app.js`).
- Automations page (`#view-auto`, `renderAuto` in `app.js`): four routines from `routines.js` (Coming Home, Leave Home, Good Morning, Good Night); tapping a card runs it now; Good Morning and Good Night also have a daily switch and time that the server runs every 15 s tick, even with the app closed. Below: "Coming up" (everything that runs by itself, soonest first) and the daily light schedule (`buildSchedule(l, box)`, the same card as on Lights). API: `GET /api/routines`, `POST /api/routines/:key` (`{enabled, at}`, timed ones only), `POST /api/routines/:key/run`.
- Pilot weather: a wide card under the four main cards (`wxCard`) and a page `#view-wx` (`renderWx`), both from `/api/weather` (`weather.js`: NOAA Aviation Weather Center METAR/TAF for `AVIATION_STATIONS`, default MMML, KCXL, KIPL, KNYL, KSAN, plus `sun` times computed on the server). Shows flight category, wind, visibility, ceiling, clouds, temp/dewpoint spread, altimeter, density altitude, decoded weather, runway head/crosswinds (`AIRPORTS` in `app.js` holds runway headings and magnetic variation), sunrise/sunset/civil dusk, TAF and raw METAR. The picked airport is saved in localStorage `wx-station`. Always aviation units; times in Pacific with Zulu.
- Page changes animate: wrap any new page switch in `navTo(fn, 'fwd'|'back')` (`app.js`). It uses the View Transitions API for an iOS-style push/pop (CSS at the end of `app.css`), falls back to a short slide-in, and skips motion when Reduce Motion is on.
- API routes live in `routes/<name>.js`, listed in `routeModules` in `server.js`. All `/api/*` calls need the PIN (header `X-Pin`).
- Data stores are JSON files next to `SESSION_FILE` (default `data/`): schedules, routines, claude-log, claude-usage, health, cars, tasks, metrics, railway, history, passkeys. `backups.js` snapshots them daily; new data files must be added to its `FILES` (and `RESTORABLE`) lists and to the `reload` map in `server.js`.
- Lights > Stats (chart button on the Lights page, `openLightStats` in `app.js`, `routes/lightstats.js` → `/api/lightstats?id=`): energy per day for 30 days, minutes on per hour today, total time on, bulb health. Time on is real (`metrics.js` tracks per day and per hour, and each minute logs the light's share of rated power from its brightness and white/color mode via `powerShare`; history keeps `lightsOn` and `lightsPw` per day). Energy = that share × the bulb's rated wattage, looked up by the model Hubspace reports (`WATTS_BY_MODEL` in `routes/lightstats.js`, default 9 W; the page lets Luis override it). Energy and rated life used (25,000 h) are estimates and are labelled so on the page, because Hubspace reports neither.
- `history.js` + `/api/history`: one record per day, sampled every 5 min; Stats > Trends draws charts from it in `app.js` (`trendChart`).
- `railway.js`: real Railway spend via `RAILWAY_API_TOKEN` (account or workspace token); falls back to an estimate if the token is missing or rejected.
- `mcp.js` / `routes/mcp.js`: the `/mcp` endpoint that Claude connects to as a custom connector (see `SETUP-CLAUDE.md`). Tools include get_dashboard, get_health, list_cars, list_tasks, set_light, and others.
- Roadmap: `PLAN.txt`. Feature docs: `README.md`, `SETUP-HEALTH.md`, `SETUP-CLAUDE.md`.

## Railway variables (set in Railway, never commit values)
`APP_PIN`, `HUBSPACE_USERNAME`, `HUBSPACE_PASSWORD`, `RAILWAY_API_TOKEN`, optional `RAILWAY_WORKSPACE_ID`, `ROUTINE_FIRE_URL`, `ROUTINE_FIRE_TOKEN`, `VAPID_SUBJECT`. History and other data only survive redeploys if a Railway volume is mounted at `/app/data`.

## Run it locally for testing
```
mkdir -p /tmp/td && SESSION_FILE=/tmp/td/session.json APP_PIN=1234 PORT=3999 node server.js
curl --noproxy '*' -H 'X-Pin: 1234' http://localhost:3999/api/history?days=7
```
The browser stores the PIN in localStorage under `claude-usage-pin`.

## Do not
- Commit secrets, tokens, or the Hubspace session file.
- Break the zero-dependency rule or the PIN gate on `/api/*`.
