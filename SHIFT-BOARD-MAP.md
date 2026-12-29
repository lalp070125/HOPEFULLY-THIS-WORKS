# Shift Board map

The source of truth for Shift Board's code (Luis asked, Dec 28: change only the layer and segment a request is about, never remake things). Built by `node tools/shift-map.js --write` from `tools/shift-segments.js`; line numbers are from shift.js when it was built (12/28/2026, 9:42:10 PM Pacific).

## How to change Shift Board

1. Find the segment below that the request is about. Change only the functions, ids and files that segment lists.
2. Make the change in the **test copy first** (`shift-lab.js`, `shift-lab.css`, `shift-lab.html`, page `/shift-lab`, data `shift-lab.json`). The live board (`shift.js`, `/shift`, `shift.json`) stays as it is until Luis says to switch.
3. Run `node tools/shift-map.js --check --lab` (and without `--lab` for the live files). It fails if any mapped function, element or button of the inventory has gone missing.
4. When Luis says to switch: `node tools/promote-lab.js` copies the test copy over the live files (the page script works on both addresses), then check again and push.
5. Run `node tools/shift-map.js --write` so the line numbers and the inventory are current, and commit the map with the change.

## Test copy

- Page: `/shift-lab` (same server, same codes). An orange "Test copy · own data" pill shows at the bottom.
- Data: `shift-lab.json`, `shift-lab-history.json`, `shift-lab-backups/`, `shift-lab-requests.json`, `shift-lab-opens.json`. It was copied once from the live data when the test copy first started; it never reads or writes the live files after that.
- Phone storage: every key starts with `lab-`, so the live board's copy on the phone is never touched. No plug: the Light Off button does nothing there.
- Server: `/api/shift-lab/*` runs the same routes as `/api/shift/*` (routes/shift.js) on the test copy's stores.

## Layers

- **L1 Page and look (front end)**: The HTML views, the CSS, page changes, the home screen and the small building blocks every page uses.
- **L2 Data model**: What one saved document holds (team, settings, rules, one plan per day) and the helpers that read it.
- **L3 Saving and sync**: Talking to the server, saving on the phone, offline, two phones at once, and reloading after an update.
- **L4 Server (backend)**: The Node routes, the code check, the stores that write the data files, and their safety copies.
- **L5 Board engine (rules)**: Making the board: seats, rotations, who goes where, lunches, the lead, training, coverage.
- **L6 Tools (her buttons and sheets)**: One segment per tool she uses. A change to a tool touches its segment only.
- **L7 Developer page (Luis only)**: The owner-only page: rules, team scores, who leads, history, test day.

## L1 Page and look (front end)

The HTML views, the CSS, page changes, the home screen and the small building blocks every page uses.

### S01 Page shell and views

shift.html views (#v-home, #v-shift, #v-board, #v-team, #v-after, #v-settings, #v-study, #v-dev) and the sheets.

Elements: `#v-home`, `#v-shift`, `#v-board`, `#v-team`, `#v-after`, `#v-settings`, `#v-study`, `#tp`, `#ol`, `#sc`, `#fx`

Files: `shift.html`, `shift.css`

### S02 Page changes and back

iOS push/pop between pages, Back buttons, Back to HOME.

| Code | Where |
| --- | --- |
| `navTo` | shift.js:1881-1891 |
| `showPage` | shift.js:1892-1900 |
| `go` | shift.js:1901 |
| `back` | shift.js:1902-1906 |
| `swapTo` | shift.js:1907-1910 |

Elements: `#homeBack`

Buttons and lists: Cancel (3489); Done (3489); Developer: data and rules (3497); Back to HOME · #homeBack (41); Back · in #v-shift (50); Back · in #v-board (50); Back · in #v-team (50); Back · in #v-after (50); Back · in #v-study (50); Back · in #v-brew (50); Back · in #v-settings (50); Back · in #v-light (50); Back · in #v-dev (50); Back · in #v-copy (50)

### S03 Home screen

Greeting, the four cards, the right-now card, the three tiles.

| Code | Where |
| --- | --- |
| `render` | shift.js:3403-3407 |
| `renderShift` | shift.js:3402 |
| `madeFor` | shift.js:1876 |
| `greeting` | shift.js:2074 |
| `homeCard` | shift.js:2075-2087 |
| `boardDay` | shift.js:2088-2092 |
| `nowCard` | shift.js:2093-2118 |
| `tileOne` | shift.js:2119-2124 |
| `tile` | shift.js:2125-2131 |
| `fitHi` | shift.js:2135-2141 |
| `renderHome` | shift.js:2143-2169 |

Buttons and lists: o.title + ', ' + o.sub + ', ' + o.pill (2077); (icon) (2094); (icon) (2120); (icon) (2126)

### S04 Building blocks

el, chip, icons, toasts, time text helpers.

| Code | Where |
| --- | --- |
| `$` | shift.js:46 |
| `clamp` | shift.js:48 |
| `pad` | shift.js:49 |
| `iso` | shift.js:50 |
| `dayFrom` | shift.js:51 |
| `newId` | shift.js:58 |
| `mulberry` | shift.js:59 |
| `clone` | shift.js:61 |
| `ss` | shift.js:125 |
| `when` | shift.js:3424 |
| `el` | shift.js:47 |
| `chip` | shift.js:1912 |
| `toggle` | shift.js:1913 |
| `svg` | shift.js:1871 |
| `icon` | shift.js:1872 |
| `say` | shift.js:361-367 |
| `clock` | shift.js:52 |
| `hour` | shift.js:53 |
| `range` | shift.js:54 |
| `half` | shift.js:55 |
| `hrsText` | shift.js:56 |
| `longDate` | shift.js:57 |
| `shortDate` | shift.js:1874 |
| `dayWord` | shift.js:1875 |
| `nowMin` | shift.js:1873 |
| `ampm` | shift.js:1099 |
| `fromTo` | shift.js:1100 |
| `field` | shift.js:2822 |
| `mini` | shift.js:2823 |
| `sure` | shift.js:2824-2831 |
| `setRow` | shift.js:2670 |
| `select` | shift.js:2671-2675 |
| `lbl` | shift.js:2678 |
| `sw` | shift.js:2669 |

Buttons and lists: text (1912); text (1912); label (2669); (pick list) (2672); text (2823)

## L2 Data model

What one saved document holds (team, settings, rules, one plan per day) and the helpers that read it.

### S05 Rules data and defaults

DEF_CONFIG (spots, seats, optional seats, weights) and DEFAULTS (settings); checked and applied.

| Code | Where |
| --- | --- |
| `mergeConfig` | shift.js:65-102 |
| `applyConfig` | shift.js:104-117 |
| `const DEF_CONFIG` | shift.js:15 |
| `const DEFAULTS` | shift.js:35 |

### S06 Document and day plans

norm (loads and upgrades a saved document), blank/fixPlan/plan/peek (one day), people and levels.

| Code | Where |
| --- | --- |
| `norm` | shift.js:132-157 |
| `blank` | shift.js:370 |
| `fixPlan` | shift.js:371 |
| `plan` | shift.js:372 |
| `peek` | shift.js:373 |
| `modeOf` | shift.js:374 |
| `crewOf` | shift.js:375 |
| `S` | shift.js:158 |
| `person` | shift.js:159 |
| `sameName` | shift.js:162 |
| `nameOf` | shift.js:163-168 |
| `level` | shift.js:172 |
| `rating` | shift.js:175 |
| `notPicked` | shift.js:171 |
| `toPick` | shift.js:173 |
| `picked` | shift.js:174 |
| `critical` | shift.js:176 |
| `lunchOk` | shift.js:177 |
| `count` | shift.js:178 |
| `posOf` | shift.js:179 |

### S07 Shift times

Each person's time that day (timeFor/timeOf) and freezing times on made boards.

| Code | Where |
| --- | --- |
| `timeFor` | shift.js:385-392 |
| `timeOf` | shift.js:393 |
| `freezeTimes` | shift.js:395-404 |
| `firstIn` | shift.js:405 |
| `here` | shift.js:406 |

## L3 Saving and sync

Talking to the server, saving on the phone, offline, two phones at once, and reloading after an update.

### S08 Server calls and saving

call, save (debounced), push, open, the phone copy (cache), sign-in.

| Code | Where |
| --- | --- |
| `call` | shift.js:182-194 |
| `setAccess` | shift.js:205 |
| `cache` | shift.js:206 |
| `save` | shift.js:214-222 |
| `push` | shift.js:223-234 |
| `open` | shift.js:3577-3601 |
| `useDoc` | shift.js:3567-3575 |
| `showApp` | shift.js:3576 |
| `showLogin` | shift.js:3562-3566 |
| `putBackPhoneCopy` | shift.js:208-213 |

Elements: `#lgBtn`

Buttons and lists: Open · #lgBtn (31)

### S09 Two phones at once

Three-way merge of the document, the day plans and the team (names are never lost).

| Code | Where |
| --- | --- |
| `takeServer` | shift.js:308-320 |
| `mergeDocs` | shift.js:254-275 |
| `mergePlan` | shift.js:280-307 |
| `mergePeople` | shift.js:239-253 |

### S10 Offline and updates

Offline pill and retries, reload after a new version, the test copy switch (LAB).

| Code | Where |
| --- | --- |
| `offPill` | shift.js:329-334 |
| `paintOffline` | shift.js:335-346 |
| `setOffline` | shift.js:347-353 |
| `retry` | shift.js:354 |
| `explainOffline` | shift.js:355-359 |
| `whenShort` | shift.js:323-328 |
| `const serverVersion` | shift.js:3642 |
| `sw.js` | shift.js:197 |

Buttons and lists: (icon) (330)

## L4 Server (backend)

The Node routes, the code check, the stores that write the data files, and their safety copies.

### S11 Routes and code check

Static files, the Shift Board code (shiftGate), /api/shift and /api/shift-lab.

| Code | Where |
| --- | --- |
| `function shiftGate` | server.js:308 |
| `'/shift-lab'` | server.js:64 |
| `urlPath.startsWith('/api/shift-lab/')` | server.js:340 |
| `urlPath === '/api/shift/state'` | routes/shift.js:26 |

### S12 Stores and safety copies

shift.json (and shift-lab.json for the test copy), undo history, backups.

| Code | Where |
| --- | --- |
| `class ShiftStore` | shiftstore.js:62 |
| `const shiftLab = new ShiftStore` | server.js:144 |

### S13 Requests, opens, plug (server)

Ask Luis store, last-opened log, Briturn plug.

| Code | Where |
| --- | --- |
| `class RequestStore` | shiftrequests.js:36 |
| `class OpenLog` | shiftopens.js:22 |
| `urlPath === '/api/shift/plug'` | routes/shift.js:63 |

## L5 Board engine (rules)

Making the board: seats, rotations, who goes where, lunches, the lead, training, coverage.

### S14 Seats and rotations

slots (seats, optional seats, ranks), spans (rotations, her rotation times), seat changes for a day.

| Code | Where |
| --- | --- |
| `slots` | shift.js:444-455 |
| `seatsAt` | shift.js:441 |
| `openAt` | shift.js:442 |
| `spans` | shift.js:407-428 |
| `onCuts` | shift.js:431-437 |

### S15 Filling one rotation

buildRound: best total fit, the lead, Training (3rd Machine and Blender rules), keeping a board after a change.

| Code | Where |
| --- | --- |
| `hungarian` | shift.js:469-492 |
| `emptyRound` | shift.js:495 |
| `dayHistory` | shift.js:496-508 |
| `roleOf` | shift.js:517-522 |
| `leadAt` | shift.js:523-533 |
| `buildRound` | shift.js:534-648 |

### S16 The day and lunches

timeline (hand-offs as people come and go), lunch planning and team clashes, making a board.

| Code | Where |
| --- | --- |
| `timeline` | shift.js:651-729 |
| `lunchWindow` | shift.js:457-462 |
| `spanOf` | shift.js:463 |
| `lunchHalves` | shift.js:465 |
| `lunchInSpan` | shift.js:466 |
| `planLunches` | shift.js:732-761 |
| `findClash` | shift.js:762-772 |
| `fixLunchGroups` | shift.js:774-797 |
| `spreadLunches` | shift.js:799-816 |
| `fill` | shift.js:817-847 |
| `refill` | shift.js:848 |
| `clashCount` | shift.js:855 |

### S17 Keeping a made board

keepFill/adjust/keepMade: a change moves as few people as it can.

| Code | Where |
| --- | --- |
| `keepFill` | shift.js:856-901 |
| `adjust` | shift.js:943-954 |
| `keepMade` | shift.js:957-972 |
| `onSkill` | shift.js:973-979 |

### S18 Coverage and warnings

expected seats for the crew size, warnings, gaps, extras and who learns.

| Code | Where |
| --- | --- |
| `expected` | shift.js:1033-1051 |
| `wanted` | shift.js:1052 |
| `problems` | shift.js:1053-1078 |
| `gaps` | shift.js:1083-1098 |
| `lineup` | shift.js:987-1004 |
| `extraSpots` | shift.js:1007-1022 |
| `cap` | shift.js:1023 |
| `extraName` | shift.js:1025-1028 |

## L6 Tools (her buttons and sheets)

One segment per tool she uses. A change to a tool touches its segment only.

### T01 Pick someone / trade places

A spot's list on the Board page. Picking someone trades places: the one who had the spot takes theirs, or an open spot they can work; never dropped while a spot they can work is open. A pick that causes a problem opens the fix sheet (OK, do it / Only move).

| Code | Where |
| --- | --- |
| `applyPick` | shift.js:2387-2406 |
| `pickFor` | shift.js:2407 |
| `tryPick` | shift.js:2441-2481 |
| `issuesAt` | shift.js:2413-2429 |
| `whereAt` | shift.js:2430-2434 |
| `movesIn` | shift.js:2435-2439 |
| `renderFx` | shift.js:2483-2504 |
| `applyFx` | shift.js:2505-2514 |
| `closeFx` | shift.js:2482 |

Elements: `#fx`, `#fxCancel`

Buttons and lists: OK, do it (2491); ok ? 'Only move ' + name : 'Move ' + name + ' anyway' (2499); Cancel · #fxCancel (168)

### T02 Fill the rest

Her picks stay; everyone else in that rotation is placed again.

| Code | Where |
| --- | --- |
| `fillRest` | shift.js:2516-2530 |

### T03 Board page

Rotation tabs, the spot lists, extras and learning, lunches, Shuffle again.

| Code | Where |
| --- | --- |
| `renderResult` | shift.js:2531-2613 |
| `renderBoard` | shift.js:2614-2618 |
| `nowIndex` | shift.js:2381-2385 |

Buttons and lists: crewOf(p).length ? 'Make the board' : 'Pick who works' (2535); Send or save the pictures (2542); range(x (2544); Edit times (2544); pos[2] + (count(pos[0] (2558); Fill the rest automatically (2578); Lunch for  (2593); Rotation times (2608); Shuffle again (2610)

### T04 Someone out or late

Not coming, later, leaving early, someone extra.

| Code | Where |
| --- | --- |
| `olButton` | shift.js:1374-1379 |
| `openOl` | shift.js:1117 |
| `closeOl` | shift.js:1118 |
| `renderOl` | shift.js:1121-1178 |
| `applyOl` | shift.js:1179-1194 |
| `whoList` | shift.js:1119 |
| `whoText` | shift.js:1120 |

Elements: `#ol`, `#olCancel`, `#olDone`

Buttons and lists: nameOf(id (1128); label (1135); Other time (1148); (t === now ? 'Now (1154); nameOf(x.id (1167); Someone out or late? (1375); Cancel · #olCancel (161); Done · #olDone (161)

### T05 Spot closed or rush

A spot closed, or one more for a while, for one day.

| Code | Where |
| --- | --- |
| `scButton` | shift.js:1365-1370 |
| `openSc` | shift.js:1311 |
| `closeSc` | shift.js:1312 |
| `renderSc` | shift.js:1313-1350 |
| `applySc` | shift.js:1351-1364 |
| `seatNote` | shift.js:1371-1373 |
| `seatText` | shift.js:1254-1258 |
| `dayRange` | shift.js:1252 |
| `nowHalf` | shift.js:1253 |

Elements: `#sc`, `#scCancel`, `#scDone`

Buttons and lists: pos[1] (1319); label (1326); All day (1336); (started && t === first ? 'Now (1337); The end (1339); clock(t (1340); Spot closed or rush? (1366); Cancel · #scCancel (175); Done · #scDone (175)

### T06 Rotation times

Edit times: every rotation's start and end, Split, Remove.

| Code | Where |
| --- | --- |
| `openRt` | shift.js:1264-1269 |
| `closeRt` | shift.js:1270 |
| `renderRt` | shift.js:1274-1301 |
| `applyRt` | shift.js:1302-1310 |

Elements: `#rt`, `#rtCancel`, `#rtDone`

Buttons and lists: label (1278); Split (1293); Remove (1294); Cancel · #rtCancel (182); Done · #rtDone (182)

### T07 Change card and Undo

After a change: who moved, Show all, Undo, OK, Send the new pictures.

| Code | Where |
| --- | --- |
| `changeCard` | shift.js:1196-1218 |
| `diffBoards` | shift.js:904-941 |
| `undoChange` | shift.js:980-985 |

Buttons and lists: Show all  (1204); Undo (1208); OK (1208); Send the new pictures (1211)

### T08 Coverage box

Spots open part of the day, with Move suggestions.

| Code | Where |
| --- | --- |
| `coverageBox` | shift.js:1380-1405 |
| `gapText` | shift.js:1101 |
| `gapsFor` | shift.js:1102 |
| `coverFor` | shift.js:1106-1113 |

Buttons and lists: (icon) (1391); Move  (1396)

### T09 Check a time

A time that overlaps nobody (6 PM for 6 AM), with a one-tap fix.

| Code | Where |
| --- | --- |
| `oddTimes` | shift.js:1221-1231 |
| `oddBox` | shift.js:1232-1246 |

Buttons and lists: Make it  (1239)

### T10 Time picker

From/To, the start and end bar, Favorites, Quick picks, her shift lead shifts (Edit).

| Code | Where |
| --- | --- |
| `timeButton` | shift.js:1929-1934 |
| `closePicker` | shift.js:1935 |
| `useTime` | shift.js:1936-1942 |
| `starTime` | shift.js:1943-1948 |
| `usualTimes` | shift.js:1950-1958 |
| `renderPicker` | shift.js:1959-2013 |
| `dayBar` | shift.js:2018-2037 |
| `leadSection` | shift.js:2039-2063 |
| `usualButton` | shift.js:2065-2069 |
| `usualNote` | shift.js:2070 |
| `span` | shift.js:1919 |
| `sameTime` | shift.js:1920 |
| `okPick` | shift.js:1921 |
| `leadTimes` | shift.js:1925 |
| `maxLen` | shift.js:1926 |
| `keepLen` | shift.js:1928 |

Elements: `#tp`, `#tpCancel`, `#tpDone`

Buttons and lists: span(s (1930); From (1963); To (1971); fav ? '★ Favorite' : '☆ Add to favorites' (1982); span(t[0] (1987); on ? '★' : '☆' (1990); tp.clear.label (2002); tp.edit ? 'Done' : 'Edit' (2041); \u2715 (2047); has ? span(cur[0] (2053); Back to the usual shifts (2058); Cancel · #tpCancel (188); Done · #tpDone (188)

### T11 Tomorrow page (who works)

Day chips, who is working, Everyone, times, Safe/Training, who leads, Clear this day.

| Code | Where |
| --- | --- |
| `renderSetup` | shift.js:2373-2378 |
| `renderDays` | shift.js:2281-2286 |
| `renderWorking` | shift.js:2287-2311 |
| `renderTimes` | shift.js:2340-2356 |
| `renderMode` | shift.js:2357-2372 |
| `leadLine` | shift.js:2328-2339 |
| `dayUsed` | shift.js:2314 |
| `clearBtn` | shift.js:2315-2326 |
| `changed` | shift.js:2071 |

Elements: `#make`

Buttons and lists: Copy a past day (2282); Copy a past day (2289); Add your people (2291); nameOf(x.id (2297); Everyone (2299); Pick levels (2304); Clear this day (2316); label (2360); Make the board · #make (61)

### T12 Copy a past day

Start a day from an earlier one, edit, Save.

| Code | Where |
| --- | --- |
| `openCopy` | shift.js:3334-3337 |
| `renderCopy` | shift.js:3338-3388 |
| `saveCopy` | shift.js:3389-3400 |
| `copyFrom` | shift.js:3329-3333 |
| `pastDays` | shift.js:3328 |
| `crewOn` | shift.js:3327 |
| `addDays` | shift.js:3325 |
| `dayName` | shift.js:3326 |

Buttons and lists: (icon) (3348); nameOf(x.id (3366); Save:  (3382); Cancel (3384)

### T13 Pictures and Send to the crew

Whole-day board and Who goes where pictures, Save, share sheet.

| Code | Where |
| --- | --- |
| `showPictures` | shift.js:1824-1844 |
| `canvasFor` | shift.js:1530-1539 |
| `font` | shift.js:1540 |
| `wrap` | shift.js:1541-1547 |
| `shortNames` | shift.js:1549-1559 |
| `boardColumn` | shift.js:1562-1635 |
| `drawBoard` | shift.js:1640-1734 |
| `dayOf` | shift.js:1736-1755 |
| `drawArrivals` | shift.js:1756-1786 |
| `savePicture` | shift.js:1787-1798 |
| `sendToCrew` | shift.js:1801-1823 |

Elements: `#picsClose`

Buttons and lists: Send to the crew (1802); Fix it first (1831); Save  (1839); Done · #picsClose (141)

### T14 Team page

Add people, rename, levels per spot, usual times, Remove.

| Code | Where |
| --- | --- |
| `renderTeam` | shift.js:2713-2773 |
| `addPeople` | shift.js:3408-3417 |
| `profile` | shift.js:1453-1465 |

Elements: `#add`

Buttons and lists: Remove (2729); (icon) (2752); Add · #add (78)

### T15 After the shift

Questions about spots, score changes, history.

| Code | Where |
| --- | --- |
| `renderReview` | shift.js:2621-2657 |
| `applyReview` | shift.js:1423-1439 |
| `reviewDue` | shift.js:1440-1450 |
| `countPlan` | shift.js:1408-1422 |
| `renderHistory` | shift.js:2658-2666 |

Buttons and lists: t (2637); t (2639); Nothing (2639); range(sp (2642); All day (2642); t (2645); No (2645); Done (2646); Skip this shift (2653)

### T16 Settings page

Shift hours, name, rotations, people per spot, lunch, key spots.

| Code | Where |
| --- | --- |
| `renderSettings` | shift.js:2679-2710 |

Buttons and lists: pos[1] + ' × ' + n (2690); name (2692); Log out (2693)

### T17 Test shift

Made-up crew, never saved; Exit test.

| Code | Where |
| --- | --- |
| `startTest` | shift.js:1488-1520 |
| `endTest` | shift.js:1521-1526 |
| `mixedSkills` | shift.js:1471-1487 |

Elements: `#exitTest`, `#banner`

Buttons and lists: Exit · #exitTest (135)

### T18 Ask Luis

Speech-bubble button and sheet on every page.

| Code | Where |
| --- | --- |
| `askWhere` | shift.js:3425-3430 |
| `askButton` | shift.js:3431-3437 |
| `paintAsk` | shift.js:3439 |
| `paintSend` | shift.js:3440 |
| `renderAsks` | shift.js:3441-3448 |
| `openAsk` | shift.js:3449-3460 |
| `closeAsk` | shift.js:3461 |
| `sendAsk` | shift.js:3462-3479 |

Elements: `#ask`, `#askClose`, `#askSend`, `#askText`

Buttons and lists: Ask Luis: a fix or a question (3432); Close · #askClose (149); Send to Luis · #askSend (153)

### T19 Light Off button

Her Briturn plug card (no plug in the test copy).

| Code | Where |
| --- | --- |
| `plugCall` | shift.js:2175-2179 |
| `loadPlug` | shift.js:2180 |
| `plugOff` | shift.js:2181-2189 |
| `paintPlug` | shift.js:2190 |
| `lightCard` | shift.js:2191-2205 |
| `renderLight` | shift.js:2206-2248 |

Buttons and lists: Light settings (2194); !on ? 'Sign in' : plugBusy ? 'Turning off…' : 'Off' (2200); plugBusy ? 'Signing in…' : 'Sign in' (2216); plugBusy ? 'Turning off…' : 'Off' (2229); d.name + (d.online ? '' : ' (offline (2237); Find plugs again (2240); Sign out (2242)

### T20 Study

Brewista 101 & Scoops Test (shift-study.html) and study links.

| Code | Where |
| --- | --- |
| `renderStudy` | shift.js:2252-2273 |
| `openBrew` | shift.js:2274-2278 |

Files: `shift-study.html`

Buttons and lists: (icon) (2257)

### T21 What's new card

Once per update, Shift Board entries only (whatsnew.js).

| Code | Where |
| --- | --- |
| `window.whatsNew && !stash` | shift.js:3586 |

Files: `whatsnew.js`

### T22 Last opened (sent quietly)

Queues each visit and sends it; only Luis sees the list.

| Code | Where |
| --- | --- |
| `seen` | shift.js:3529 |
| `opensQueue` | shift.js:3530 |
| `deviceKind` | shift.js:3531-3539 |
| `visitStart` | shift.js:3540-3548 |
| `sendOpens` | shift.js:3550-3559 |

### T23 Name search (test copy only)

The magnifier chip and search field on lists of names: who works (Tomorrow), Out or late, Copy a past day, the Team page. Used by T11, T04, T12 and T14.

| Code | Where |
| --- | --- |
| `findIn` | shift-lab.js:1925-1955 |
| `nameChip` | shift-lab.js:1924 |
| `plain` | shift-lab.js:1923 |
| `const finds = {}` | shift-lab.js:1922 |

Files: `shift-lab.css (.find, .find-chip)`

## L7 Developer page (Luis only)

The owner-only page: rules, team scores, who leads, history, test day.

### D01 Developer page frame

Draft with Save/Discard, sections, Save keeps a copy, Undo.

| Code | Where |
| --- | --- |
| `newDraft` | shift.js:2780 |
| `openDev` | shift.js:2781-2786 |
| `loadOpens` | shift.js:2787-2793 |
| `loadHist` | shift.js:2794-2801 |
| `mark` | shift.js:2802 |
| `paintDevBar` | shift.js:2803-2808 |
| `devSection` | shift.js:2850-2856 |
| `redo` | shift.js:2857 |
| `renderDev` | shift.js:2858-2863 |
| `devSave` | shift.js:3278-3303 |
| `devUndo` | shift.js:3304-3320 |
| `remakeFuture` | shift.js:3272-3277 |
| `wait` | shift.js:2779 |

Elements: `#devSave`, `#devDiscard`, `#devBar`

Buttons and lists: Discard · #devDiscard (136); Save · #devSave (136)

### D02 Developer sections

Team and scores, who leads, spots, spot types, lunch, rotations, weights, review, study links, test day, last opened, history, raw data.

| Code | Where |
| --- | --- |
| `devTeam` | shift.js:2865-2880 |
| `devPerson` | shift.js:2881-2932 |
| `devSpots` | shift.js:2934-2965 |
| `devTypes` | shift.js:2967-2996 |
| `devLunch` | shift.js:2998-3007 |
| `devRot` | shift.js:3009-3015 |
| `devWeights` | shift.js:3017-3035 |
| `devReview` | shift.js:3037-3056 |
| `devRoles` | shift.js:3060-3072 |
| `devStudy` | shift.js:3073-3095 |
| `parseCrew` | shift.js:3099-3140 |
| `crewNames` | shift.js:3142-3151 |
| `devTestDay` | shift.js:3152-3197 |
| `openWhen` | shift.js:3199-3204 |
| `agoText` | shift.js:3205-3211 |
| `devOpens` | shift.js:3212-3227 |
| `devHist` | shift.js:3228-3240 |
| `devData` | shift.js:3242-3257 |
| `safetyCopies` | shift.js:3259-3269 |
| `numIn` | shift.js:2809-2815 |
| `textIn` | shift.js:2816-2821 |
| `byName` | shift.js:2832 |
| `scoreRange` | shift.js:2833 |

Buttons and lists: Add (2869); Reset scores (2918); Remove (2920); ↑ (2940); ↓ (2941); Remove (2942); + Add a spot (2957); Remove (2971); Add (2984); Back to the original numbers (3020); Back to the original numbers (3040); (pick list) (3064); Remove (3086); Add a study page (3091); Open test day (3159); Clear (3160); Add to the team (3161); Undo:  (3233)

## Full inventory of buttons and pick lists

143 in all. `--check` fails if one of these disappears.

| # | Kind | Label | Made in | Segment | Line |
| --- | --- | --- | --- | --- | --- |
| 1 | button | (icon) | `offPill` | S10 | shift.js:330 |
| 2 | chip | nameOf(id | `renderOl` | T04 | shift.js:1128 |
| 3 | button | label | `renderOl` | T04 | shift.js:1135 |
| 4 | list | Other time | `renderOl` | T04 | shift.js:1148 |
| 5 | chip | (t === now ? 'Now | `renderOl` | T04 | shift.js:1154 |
| 6 | chip | nameOf(x.id | `renderOl` | T04 | shift.js:1167 |
| 7 | button | Show all  | `changeCard` | T07 | shift.js:1204 |
| 8 | button | Undo | `changeCard` | T07 | shift.js:1208 |
| 9 | button | OK | `changeCard` | T07 | shift.js:1208 |
| 10 | button | Send the new pictures | `changeCard` | T07 | shift.js:1211 |
| 11 | button | Make it  | `oddBox` | T09 | shift.js:1239 |
| 12 | list | label | `renderRt` | T06 | shift.js:1278 |
| 13 | button | Split | `renderRt` | T06 | shift.js:1293 |
| 14 | button | Remove | `renderRt` | T06 | shift.js:1294 |
| 15 | chip | pos[1] | `renderSc` | T05 | shift.js:1319 |
| 16 | button | label | `renderSc` | T05 | shift.js:1326 |
| 17 | chip | All day | `renderSc` | T05 | shift.js:1336 |
| 18 | chip | (started && t === first ? 'Now | `renderSc` | T05 | shift.js:1337 |
| 19 | chip | The end | `renderSc` | T05 | shift.js:1339 |
| 20 | chip | clock(t | `renderSc` | T05 | shift.js:1340 |
| 21 | button | Spot closed or rush? | `scButton` | T05 | shift.js:1366 |
| 22 | button | Someone out or late? | `olButton` | T04 | shift.js:1375 |
| 23 | button | (icon) | `coverageBox` | T08 | shift.js:1391 |
| 24 | button | Move  | `coverageBox` | T08 | shift.js:1396 |
| 25 | button | Send to the crew | `sendToCrew` | T13 | shift.js:1802 |
| 26 | button | Fix it first | `showPictures` | T13 | shift.js:1831 |
| 27 | button | Save  | `showPictures` | T13 | shift.js:1839 |
| 28 | chip | text | `chip` | S04 | shift.js:1912 |
| 29 | button | text | `chip` | S04 | shift.js:1912 |
| 30 | button | span(s | `timeButton` | T10 | shift.js:1930 |
| 31 | list | From | `renderPicker` | T10 | shift.js:1963 |
| 32 | list | To | `renderPicker` | T10 | shift.js:1971 |
| 33 | button | fav ? '★ Favorite' : '☆ Add to favorites' | `renderPicker` | T10 | shift.js:1982 |
| 34 | button | span(t[0] | `renderPicker` | T10 | shift.js:1987 |
| 35 | button | on ? '★' : '☆' | `renderPicker` | T10 | shift.js:1990 |
| 36 | button | tp.clear.label | `renderPicker` | T10 | shift.js:2002 |
| 37 | button | tp.edit ? 'Done' : 'Edit' | `leadSection` | T10 | shift.js:2041 |
| 38 | button | \u2715 | `leadSection` | T10 | shift.js:2047 |
| 39 | button | has ? span(cur[0] | `leadSection` | T10 | shift.js:2053 |
| 40 | button | Back to the usual shifts | `leadSection` | T10 | shift.js:2058 |
| 41 | button | o.title + ', ' + o.sub + ', ' + o.pill | `homeCard` | S03 | shift.js:2077 |
| 42 | button | (icon) | `nowCard` | S03 | shift.js:2094 |
| 43 | button | (icon) | `tileOne` | S03 | shift.js:2120 |
| 44 | button | (icon) | `tile` | S03 | shift.js:2126 |
| 45 | button | Light settings | `lightCard` | T19 | shift.js:2194 |
| 46 | button | !on ? 'Sign in' : plugBusy ? 'Turning off…' : 'Off' | `lightCard` | T19 | shift.js:2200 |
| 47 | button | plugBusy ? 'Signing in…' : 'Sign in' | `renderLight` | T19 | shift.js:2216 |
| 48 | button | plugBusy ? 'Turning off…' : 'Off' | `renderLight` | T19 | shift.js:2229 |
| 49 | chip | d.name + (d.online ? '' : ' (offline | `renderLight` | T19 | shift.js:2237 |
| 50 | button | Find plugs again | `renderLight` | T19 | shift.js:2240 |
| 51 | button | Sign out | `renderLight` | T19 | shift.js:2242 |
| 52 | button | (icon) | `renderStudy` | T20 | shift.js:2257 |
| 53 | button | Copy a past day | `renderDays` | T11 | shift.js:2282 |
| 54 | button | Copy a past day | `renderWorking` | T11 | shift.js:2289 |
| 55 | button | Add your people | `renderWorking` | T11 | shift.js:2291 |
| 56 | chip | nameOf(x.id | `renderWorking` | T11 | shift.js:2297 |
| 57 | chip | Everyone | `renderWorking` | T11 | shift.js:2299 |
| 58 | button | Pick levels | `renderWorking` | T11 | shift.js:2304 |
| 59 | button | Clear this day | `clearBtn` | T11 | shift.js:2316 |
| 60 | button | label | `renderMode` | T11 | shift.js:2360 |
| 61 | button | OK, do it | `renderFx` | T01 | shift.js:2491 |
| 62 | button | ok ? 'Only move ' + name : 'Move ' + name + ' anyway' | `renderFx` | T01 | shift.js:2499 |
| 63 | button | crewOf(p).length ? 'Make the board' : 'Pick who works' | `renderResult` | T03 | shift.js:2535 |
| 64 | button | Send or save the pictures | `renderResult` | T03 | shift.js:2542 |
| 65 | chip | range(x | `renderResult` | T03 | shift.js:2544 |
| 66 | chip | Edit times | `renderResult` | T03 | shift.js:2544 |
| 67 | list | pos[2] + (count(pos[0] | `renderResult` | T03 | shift.js:2558 |
| 68 | button | Fill the rest automatically | `renderResult` | T03 | shift.js:2578 |
| 69 | list | Lunch for  | `renderResult` | T03 | shift.js:2593 |
| 70 | button | Rotation times | `renderResult` | T03 | shift.js:2608 |
| 71 | button | Shuffle again | `renderResult` | T03 | shift.js:2610 |
| 72 | chip | t | `renderReview` | T15 | shift.js:2637 |
| 73 | chip | t | `renderReview` | T15 | shift.js:2639 |
| 74 | chip | Nothing | `renderReview` | T15 | shift.js:2639 |
| 75 | chip | range(sp | `renderReview` | T15 | shift.js:2642 |
| 76 | chip | All day | `renderReview` | T15 | shift.js:2642 |
| 77 | chip | t | `renderReview` | T15 | shift.js:2645 |
| 78 | chip | No | `renderReview` | T15 | shift.js:2645 |
| 79 | button | Done | `renderReview` | T15 | shift.js:2646 |
| 80 | button | Skip this shift | `renderReview` | T15 | shift.js:2653 |
| 81 | button | label | `sw` | S04 | shift.js:2669 |
| 82 | list | (pick list) | `select` | S04 | shift.js:2672 |
| 83 | chip | pos[1] + ' × ' + n | `renderSettings` | T16 | shift.js:2690 |
| 84 | chip | name | `renderSettings` | T16 | shift.js:2692 |
| 85 | button | Log out | `renderSettings` | T16 | shift.js:2693 |
| 86 | button | Remove | `renderTeam` | T14 | shift.js:2729 |
| 87 | button | (icon) | `renderTeam` | T14 | shift.js:2752 |
| 88 | button | text | `mini` | S04 | shift.js:2823 |
| 89 | button | Add | `devTeam` | D02 | shift.js:2869 |
| 90 | mini | Reset scores | `devPerson` | D02 | shift.js:2918 |
| 91 | mini | Remove | `devPerson` | D02 | shift.js:2920 |
| 92 | mini | ↑ | `devSpots` | D02 | shift.js:2940 |
| 93 | mini | ↓ | `devSpots` | D02 | shift.js:2941 |
| 94 | mini | Remove | `devSpots` | D02 | shift.js:2942 |
| 95 | button | + Add a spot | `devSpots` | D02 | shift.js:2957 |
| 96 | mini | Remove | `devTypes` | D02 | shift.js:2971 |
| 97 | button | Add | `devTypes` | D02 | shift.js:2984 |
| 98 | button | Back to the original numbers | `devWeights` | D02 | shift.js:3020 |
| 99 | button | Back to the original numbers | `devReview` | D02 | shift.js:3040 |
| 100 | list | (pick list) | `devRoles` | D02 | shift.js:3064 |
| 101 | button | Remove | `devStudy` | D02 | shift.js:3086 |
| 102 | button | Add a study page | `devStudy` | D02 | shift.js:3091 |
| 103 | button | Open test day | `devTestDay` | D02 | shift.js:3159 |
| 104 | button | Clear | `devTestDay` | D02 | shift.js:3160 |
| 105 | button | Add to the team | `devTestDay` | D02 | shift.js:3161 |
| 106 | button | Undo:  | `devHist` | D02 | shift.js:3233 |
| 107 | button | (icon) | `renderCopy` | T12 | shift.js:3348 |
| 108 | chip | nameOf(x.id | `renderCopy` | T12 | shift.js:3366 |
| 109 | button | Save:  | `renderCopy` | T12 | shift.js:3382 |
| 110 | button | Cancel | `renderCopy` | T12 | shift.js:3384 |
| 111 | button | Ask Luis: a fix or a question | `askButton` | T18 | shift.js:3432 |
| 112 | button | Cancel | `(start-up)` | S02 | shift.js:3489 |
| 113 | button | Done | `(start-up)` | S02 | shift.js:3489 |
| 114 | button | Developer: data and rules | `(start-up)` | S02 | shift.js:3497 |
| 115 | page button | Open · #lgBtn | `(page html)` | S08 | shift.html:31 |
| 116 | page button | Back to HOME · #homeBack | `(page html)` | S02 | shift.html:41 |
| 117 | page button | Back · in #v-shift | `(page html)` | S02 | shift.html:50 |
| 118 | page button | Make the board · #make | `(page html)` | T11 | shift.html:61 |
| 119 | page button | Back · in #v-board | `(page html)` | S02 | shift.html:50 |
| 120 | page button | Back · in #v-team | `(page html)` | S02 | shift.html:50 |
| 121 | page button | Add · #add | `(page html)` | T14 | shift.html:78 |
| 122 | page button | Back · in #v-after | `(page html)` | S02 | shift.html:50 |
| 123 | page button | Back · in #v-study | `(page html)` | S02 | shift.html:50 |
| 124 | page button | Back · in #v-brew | `(page html)` | S02 | shift.html:50 |
| 125 | page button | Back · in #v-settings | `(page html)` | S02 | shift.html:50 |
| 126 | page button | Back · in #v-light | `(page html)` | S02 | shift.html:50 |
| 127 | page button | Back · in #v-dev | `(page html)` | S02 | shift.html:50 |
| 128 | page button | Back · in #v-copy | `(page html)` | S02 | shift.html:50 |
| 129 | page button | Exit · #exitTest | `(page html)` | T17 | shift.html:135 |
| 130 | page button | Discard · #devDiscard | `(page html)` | D01 | shift.html:136 |
| 131 | page button | Save · #devSave | `(page html)` | D01 | shift.html:136 |
| 132 | page button | Done · #picsClose | `(page html)` | T13 | shift.html:141 |
| 133 | page button | Close · #askClose | `(page html)` | T18 | shift.html:149 |
| 134 | page button | Send to Luis · #askSend | `(page html)` | T18 | shift.html:153 |
| 135 | page button | Cancel · #olCancel | `(page html)` | T04 | shift.html:161 |
| 136 | page button | Done · #olDone | `(page html)` | T04 | shift.html:161 |
| 137 | page button | Cancel · #fxCancel | `(page html)` | T01 | shift.html:168 |
| 138 | page button | Cancel · #scCancel | `(page html)` | T05 | shift.html:175 |
| 139 | page button | Done · #scDone | `(page html)` | T05 | shift.html:175 |
| 140 | page button | Cancel · #rtCancel | `(page html)` | T06 | shift.html:182 |
| 141 | page button | Done · #rtDone | `(page html)` | T06 | shift.html:182 |
| 142 | page button | Cancel · #tpCancel | `(page html)` | T10 | shift.html:188 |
| 143 | page button | Done · #tpDone | `(page html)` | T10 | shift.html:188 |
