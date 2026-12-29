'use strict';
/*
 * The Shift Board map's source: every layer and every segment (one tool or action), with the functions, element ids and server
 * anchors that make it up. tools/shift-map.js turns this into SHIFT-BOARD-MAP.md (with today's line numbers) and checks that
 * nothing listed here, and no button in the inventory, has gone missing. Change this file when a segment is added or renamed.
 * fns: functions in shift.js (or shift-lab.js); ids: element ids in shift.html; server: [file, text to find] pairs.
 */
module.exports = {
  layers: [
    { id: 'L1', name: 'Page and look (front end)', what: 'The HTML views, the CSS, page changes, the home screen and the small building blocks every page uses.' },
    { id: 'L2', name: 'Data model', what: 'What one saved document holds (team, settings, rules, one plan per day) and the helpers that read it.' },
    { id: 'L3', name: 'Saving and sync', what: 'Talking to the server, saving on the phone, offline, two phones at once, and reloading after an update.' },
    { id: 'L4', name: 'Server (backend)', what: 'The Node routes, the code check, the stores that write the data files, and their safety copies.' },
    { id: 'L5', name: 'Board engine (rules)', what: 'Making the board: seats, rotations, who goes where, lunches, the lead, training, coverage.' },
    { id: 'L6', name: 'Tools (her buttons and sheets)', what: 'One segment per tool she uses. A change to a tool touches its segment only.' },
    { id: 'L7', name: 'Developer page (Luis only)', what: 'The owner-only page: rules, team scores, who leads, history, test day.' },
  ],
  segments: [
    // ---------- L1 page and look
    { id: 'S01', layer: 'L1', name: 'Page shell and views', what: 'shift.html views (#v-home, #v-shift, #v-board, #v-team, #v-after, #v-settings, #v-study, #v-dev) and the sheets.', ids: ['v-home', 'v-shift', 'v-board', 'v-team', 'v-after', 'v-settings', 'v-study', 'tp', 'ol', 'sc', 'fx'], files: ['shift.html', 'shift.css'] },
    { id: 'S02', layer: 'L1', name: 'Page changes and back', what: 'iOS push/pop between pages, Back buttons, Back to HOME.', fns: ['navTo', 'showPage', 'go', 'back', 'swapTo'], ids: ['homeBack'] },
    { id: 'S03', layer: 'L1', name: 'Home screen', what: 'Greeting, the four cards, the right-now card, the three tiles.', fns: ['render', 'renderShift', 'madeFor', 'greeting', 'homeCard', 'boardDay', 'nowCard', 'tileOne', 'tile', 'fitHi', 'renderHome'] },
    { id: 'S04', layer: 'L1', name: 'Building blocks', what: 'el, chip, icons, toasts, time text helpers.', fns: ['$', 'clamp', 'pad', 'iso', 'dayFrom', 'newId', 'mulberry', 'clone', 'ss', 'when', 'el', 'chip', 'toggle', 'svg', 'icon', 'say', 'clock', 'hour', 'range', 'half', 'hrsText', 'longDate', 'shortDate', 'dayWord', 'nowMin', 'ampm', 'fromTo', 'field', 'mini', 'sure', 'setRow', 'select', 'lbl', 'sw'] },
    // ---------- L2 data
    { id: 'S05', layer: 'L2', name: 'Rules data and defaults', what: 'DEF_CONFIG (spots, seats, optional seats, weights) and DEFAULTS (settings); checked and applied.', fns: ['mergeConfig', 'applyConfig'], text: ['const DEF_CONFIG', 'const DEFAULTS'] },
    { id: 'S06', layer: 'L2', name: 'Document and day plans', what: 'norm (loads and upgrades a saved document), blank/fixPlan/plan/peek (one day), people and levels.', fns: ['norm', 'blank', 'fixPlan', 'plan', 'peek', 'modeOf', 'crewOf', 'S', 'person', 'sameName', 'nameOf', 'level', 'rating', 'notPicked', 'toPick', 'picked', 'critical', 'lunchOk', 'count', 'posOf'] },
    { id: 'S07', layer: 'L2', name: 'Shift times', what: 'Each person\'s time that day (timeFor/timeOf) and freezing times on made boards.', fns: ['timeFor', 'timeOf', 'freezeTimes', 'firstIn', 'here'] },
    // ---------- L3 saving and sync
    { id: 'S08', layer: 'L3', name: 'Server calls and saving', what: 'call, save (debounced), push, open, the phone copy (cache), sign-in.', ids: ['lgBtn'], fns: ['call', 'setAccess', 'cache', 'save', 'push', 'open', 'useDoc', 'showApp', 'showLogin', 'putBackPhoneCopy'] },
    { id: 'S09', layer: 'L3', name: 'Two phones at once', what: 'Three-way merge of the document, the day plans and the team (names are never lost).', fns: ['takeServer', 'mergeDocs', 'mergePlan', 'mergePeople'] },
    { id: 'S10', layer: 'L3', name: 'Offline and updates', what: 'Offline pill and retries, reload after a new version, the test copy switch (LAB).', fns: ['offPill', 'paintOffline', 'setOffline', 'retry', 'explainOffline', 'whenShort'], text: ['const serverVersion', 'sw.js'] },
    // ---------- L4 server
    { id: 'S11', layer: 'L4', name: 'Routes and code check', what: 'Static files, the Shift Board code (shiftGate), /api/shift and /api/shift-lab.', server: [['server.js', 'function shiftGate'], ['server.js', "'/shift-lab'"], ['server.js', "urlPath.startsWith('/api/shift-lab/')"], ['routes/shift.js', "urlPath === '/api/shift/state'"]] },
    { id: 'S12', layer: 'L4', name: 'Stores and safety copies', what: 'shift.json (and shift-lab.json for the test copy), undo history, backups.', server: [['shiftstore.js', 'class ShiftStore'], ['server.js', 'const shiftLab = new ShiftStore']] },
    { id: 'S13', layer: 'L4', name: 'Requests, opens, plug (server)', what: 'Ask Luis store, last-opened log, Briturn plug.', server: [['shiftrequests.js', 'class RequestStore'], ['shiftopens.js', 'class OpenLog'], ['routes/shift.js', "urlPath === '/api/shift/plug'"]] },
    // ---------- L5 engine
    { id: 'S14', layer: 'L5', name: 'Seats and rotations', what: 'slots (seats, optional seats, ranks), spans (rotations, her rotation times), seat changes for a day.', fns: ['slots', 'seatsAt', 'openAt', 'spans', 'onCuts'] },
    { id: 'S15', layer: 'L5', name: 'Filling one rotation', what: 'buildRound: best total fit, the lead, Training (3rd Machine and Blender rules), keeping a board after a change.', fns: ['hungarian', 'emptyRound', 'dayHistory', 'roleOf', 'leadAt', 'buildRound'] },
    { id: 'S16', layer: 'L5', name: 'The day and lunches', what: 'timeline (hand-offs as people come and go), lunch planning and team clashes, making a board.', fns: ['timeline', 'lunchWindow', 'spanOf', 'lunchHalves', 'lunchInSpan', 'planLunches', 'findClash', 'fixLunchGroups', 'spreadLunches', 'fill', 'refill', 'clashCount'] },
    { id: 'S17', layer: 'L5', name: 'Keeping a made board', what: 'keepFill/adjust/keepMade: a change moves as few people as it can.', fns: ['keepFill', 'adjust', 'keepMade', 'onSkill'] },
    { id: 'S18', layer: 'L5', name: 'Coverage and warnings', what: 'expected seats for the crew size, warnings, gaps, extras and who learns.', fns: ['expected', 'wanted', 'problems', 'gaps', 'lineup', 'extraSpots', 'cap', 'extraName'] },
    // ---------- L6 tools
    { id: 'T01', layer: 'L6', name: 'Pick someone / trade places', what: 'A spot\'s list on the Board page. Picking someone trades places: the one who had the spot takes theirs, or an open spot they can work; never dropped while a spot they can work is open. A pick that causes a problem opens the fix sheet (OK, do it / Only move).', fns: ['applyPick', 'pickFor', 'tryPick', 'issuesAt', 'whereAt', 'movesIn', 'renderFx', 'applyFx', 'closeFx'], ids: ['fx', 'fxCancel'] },
    { id: 'T02', layer: 'L6', name: 'Fill the rest', what: 'Her picks stay; everyone else in that rotation is placed again.', fns: ['fillRest'] },
    { id: 'T03', layer: 'L6', name: 'Board page', what: 'Rotation tabs, the spot lists, extras and learning, lunches, Shuffle again.', fns: ['renderResult', 'renderBoard', 'nowIndex'] },
    { id: 'T04', layer: 'L6', name: 'Someone out or late', what: 'Not coming, later, leaving early, someone extra.', fns: ['olButton', 'openOl', 'closeOl', 'renderOl', 'applyOl', 'whoList', 'whoText'], ids: ['ol', 'olCancel', 'olDone'] },
    { id: 'T05', layer: 'L6', name: 'Spot closed or rush', what: 'A spot closed, or one more for a while, for one day.', fns: ['scButton', 'openSc', 'closeSc', 'renderSc', 'applySc', 'seatNote', 'seatText', 'dayRange', 'nowHalf'], ids: ['sc', 'scCancel', 'scDone'] },
    { id: 'T06', layer: 'L6', name: 'Rotation times', what: 'Edit times: every rotation\'s start and end, Split, Remove.', fns: ['openRt', 'closeRt', 'renderRt', 'applyRt'], ids: ['rt', 'rtCancel', 'rtDone'] },
    { id: 'T07', layer: 'L6', name: 'Change card and Undo', what: 'After a change: who moved, Show all, Undo, OK, Send the new pictures.', fns: ['changeCard', 'diffBoards', 'undoChange'] },
    { id: 'T08', layer: 'L6', name: 'Coverage box', what: 'Spots open part of the day, with Move suggestions.', fns: ['coverageBox', 'gapText', 'gapsFor', 'coverFor'] },
    { id: 'T09', layer: 'L6', name: 'Check a time', what: 'A time that overlaps nobody (6 PM for 6 AM), with a one-tap fix.', fns: ['oddTimes', 'oddBox'] },
    { id: 'T10', layer: 'L6', name: 'Time picker', what: 'From/To, the start and end bar, Favorites, Quick picks, her shift lead shifts (Edit).', fns: ['timeButton', 'closePicker', 'useTime', 'starTime', 'usualTimes', 'renderPicker', 'dayBar', 'leadSection', 'usualButton', 'usualNote', 'span', 'sameTime', 'okPick', 'leadTimes', 'maxLen', 'keepLen'], ids: ['tp', 'tpCancel', 'tpDone'] },
    { id: 'T11', layer: 'L6', name: 'Tomorrow page (who works)', what: 'Day chips, who is working, Everyone, times, Safe/Training, who leads, Clear this day.', ids: ['make'], fns: ['renderSetup', 'renderDays', 'renderWorking', 'renderTimes', 'renderMode', 'leadLine', 'dayUsed', 'clearBtn', 'changed'] },
    { id: 'T12', layer: 'L6', name: 'Copy a past day', what: 'Start a day from an earlier one, edit, Save.', fns: ['openCopy', 'renderCopy', 'saveCopy', 'copyFrom', 'pastDays', 'crewOn', 'addDays', 'dayName'] },
    { id: 'T13', layer: 'L6', name: 'Pictures and Send to the crew', what: 'Whole-day board and Who goes where pictures, Save, share sheet.', ids: ['picsClose'], fns: ['showPictures', 'canvasFor', 'font', 'wrap', 'shortNames', 'boardColumn', 'drawBoard', 'dayOf', 'drawArrivals', 'savePicture', 'sendToCrew'] },
    { id: 'T14', layer: 'L6', name: 'Team page', what: 'Add people, rename, levels per spot, usual times, Remove.', fns: ['renderTeam', 'addPeople', 'profile'], ids: ['add'] },
    { id: 'T15', layer: 'L6', name: 'After the shift', what: 'Questions about spots, score changes, history.', fns: ['renderReview', 'applyReview', 'reviewDue', 'countPlan', 'renderHistory'] },
    { id: 'T16', layer: 'L6', name: 'Settings page', what: 'Shift hours, name, rotations, people per spot, lunch, key spots.', fns: ['renderSettings'] },
    { id: 'T17', layer: 'L6', name: 'Test shift', what: 'Made-up crew, never saved; Exit test.', ids: ['exitTest', 'banner'], fns: ['startTest', 'endTest', 'mixedSkills'] },
    { id: 'T18', layer: 'L6', name: 'Ask Luis', what: 'Speech-bubble button and sheet on every page.', fns: ['askWhere', 'askButton', 'paintAsk', 'paintSend', 'renderAsks', 'openAsk', 'closeAsk', 'sendAsk'], ids: ['ask', 'askClose', 'askSend', 'askText'] },
    { id: 'T19', layer: 'L6', name: 'Light Off button', what: 'Her Briturn plug card (no plug in the test copy).', fns: ['plugCall', 'loadPlug', 'plugOff', 'paintPlug', 'lightCard', 'renderLight'] },
    { id: 'T20', layer: 'L6', name: 'Study', what: 'Brewista 101 & Scoops Test (shift-study.html) and study links.', fns: ['renderStudy', 'openBrew'], files: ['shift-study.html'] },
    { id: 'T21', layer: 'L6', name: 'What\'s new card', what: 'Once per update, Shift Board entries only (whatsnew.js).', files: ['whatsnew.js'], text: ['window.whatsNew && !stash'] },
    { id: 'T22', layer: 'L6', name: 'Last opened (sent quietly)', what: 'Queues each visit and sends it; only Luis sees the list.', fns: ['seen', 'opensQueue', 'deviceKind', 'visitStart', 'sendOpens'] },
    { id: 'T23', layer: 'L6', lab: true, name: 'Name search', what: 'The magnifier chip and search field on lists of names: who works (Tomorrow), Out or late, Copy a past day, the Team page. Used by T11, T04, T12 and T14.', fns: ['findIn', 'nameChip', 'plain'], text: ['const finds = {}'], files: ['shift-lab.css (.find, .find-chip)'] },
    // ---------- L7 developer
    { id: 'D01', layer: 'L7', name: 'Developer page frame', what: 'Draft with Save/Discard, sections, Save keeps a copy, Undo.', fns: ['newDraft', 'openDev', 'loadOpens', 'loadHist', 'mark', 'paintDevBar', 'devSection', 'redo', 'renderDev', 'devSave', 'devUndo', 'remakeFuture', 'wait'], ids: ['devSave', 'devDiscard', 'devBar'] },
    { id: 'D02', layer: 'L7', name: 'Developer sections', what: 'Team and scores, who leads, spots, spot types, lunch, rotations, weights, review, study links, test day, last opened, history, raw data.', fns: ['devTeam', 'devPerson', 'devSpots', 'devTypes', 'devLunch', 'devRot', 'devWeights', 'devReview', 'devRoles', 'devStudy', 'parseCrew', 'crewNames', 'devTestDay', 'openWhen', 'agoText', 'devOpens', 'devHist', 'devData', 'safetyCopies', 'numIn', 'textIn', 'byName', 'scoreRange'] },
  ],
};
