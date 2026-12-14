'use strict';
/*
 * Minimal remote MCP server (Streamable HTTP, JSON replies only) so Claude can read and act on this dashboard.
 * Claude's cloud calls POST /mcp with the PIN in a header. Tools are listed in TOOLS below.
 */
const PROTOCOL = '2025-06-18';

const TOOLS = [
  {
    name: 'log_conversation',
    description: 'Save a short summary of the current conversation to the user\'s dashboard (Claude Log). Use when the user asks to log, save or send this chat to the app.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short title, a few words' },
        summary: { type: 'string', description: 'What was discussed and decided, a few sentences' },
      },
      required: ['summary'],
    },
  },
  {
    name: 'report_agent',
    description: 'Tell the user\'s dashboard what this agent or session is working on, so it shows on the Projects tab. Call it when you start a task (status working), when you need the user (status waiting) and when you finish (status done). Use the same name each time so the card updates.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short, stable name for this agent or project, for example BADGE or Jarvis build' },
        task: { type: 'string', description: 'What it is doing, one short line' },
        status: { type: 'string', enum: ['working', 'waiting', 'done'], description: 'working, waiting (needs the user), or done' },
        note: { type: 'string', description: 'Optional detail, such as what it is waiting for or the result' },
      },
      required: ['name'],
    },
  },
  {
    name: 'update_usage',
    description: 'Save the user\'s Claude plan usage to the dashboard. The user usually sends a screenshot of Settings > Usage: read the session and weekly percentages and how long until each resets, then call this. Reset times are given as minutes from now.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionPct: { type: 'number', description: 'Current session used, 0 to 100' },
        weeklyPct: { type: 'number', description: 'Weekly used, 0 to 100' },
        sessionResetsInMinutes: { type: 'number', description: 'Minutes until the session resets' },
        weeklyResetsInMinutes: { type: 'number', description: 'Minutes until the weekly limit resets' },
      },
    },
  },
  {
    name: 'update_car',
    description: 'Add or update a car in the user\'s BajaMotors deal tracker (cars bought at U.S. auctions, repaired and resold in Mexico). Call it when the user tells you about a purchase, a repair cost, a stage change, a listing price or a sale. A car is matched by name, so use the same name each time (for example "2018 Honda Civic"). Amounts are in US dollars unless currency is MXN. buy, ask and sold replace the old value; addRepair and addOther add to the running total (use them for each new repair bill, transport, fees or duties).',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Car name, year make model, for example 2018 Honda Civic' },
        stage: { type: 'string', enum: ['watching', 'bought', 'repairing', 'listed', 'sold'], description: 'watching = considering it, bought, repairing, listed for sale in Mexico, sold' },
        buy: { type: 'number', description: 'What the car cost at auction or purchase' },
        addRepair: { type: 'number', description: 'A new repair or parts cost to add' },
        addOther: { type: 'number', description: 'A new transport, fee, duty or other cost to add' },
        ask: { type: 'number', description: 'Asking price when listed for sale' },
        sold: { type: 'number', description: 'Final sale price' },
        currency: { type: 'string', enum: ['USD', 'MXN'], description: 'Currency of the amounts in this call. Default USD.' },
        note: { type: 'string', description: 'Optional short note' },
      },
      required: ['name'],
    },
  },
  {
    name: 'list_cars',
    description: 'Read the user\'s BajaMotors deal tracker: every car with its stage, costs, asking and sold price, plus totals (money tied up, realized and expected profit) and the USD to MXN rate.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_tasks',
    description: 'Read the "Tasks for Claude" list the user keeps on the System page of their dashboard (things they left from their phone for you to do). Call it when the user asks to check their dashboard tasks or what is waiting for you. Open and working tasks come first.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'update_task',
    description: 'Change a task from the "Tasks for Claude" list: mark it working or done and leave a short note for the user (what you did, or what you need). Pass the id from list_tasks, or a few words from the task text. Mark done only when it is really finished.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Task id from list_tasks, or words from its text' },
        status: { type: 'string', enum: ['working', 'done', 'open'], description: 'New status' },
        note: { type: 'string', description: 'Short note the user will see under the task (max 300 chars)' },
      },
      required: ['task'],
    },
  },
  {
    name: 'get_health',
    description: 'Read the user\'s Apple Watch / Apple Health numbers synced to the dashboard: steps, active calories, exercise minutes, resting/average/last heart rate, sleep hours, workouts. Returns the last 14 days, newest first.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_weather',
    description: 'Read the weather for the user\'s location: current conditions, next 24 hours, 10-day forecast, air quality, and airport weather (METAR, TAF, flight category, density altitude) for nearby airports. Metric units; aviation winds in knots. Not for flight planning decisions.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_dashboard',
    description: 'Read the dashboard: Claude usage, lights (id, name, on/off, brightness), server health, Railway spend, today\'s lights-on time, and a Shift Board team summary without names.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'add_shift_people',
    description: 'Add people to the Shift Board team (the shift lead\'s Team page) with no levels picked, so she picks them herself; until then each spot counts as OK. Names already on the team are skipped. Saved like a Developer change, so Luis can undo it under Developer > Change history. Only when Luis asks.',
    inputSchema: {
      type: 'object',
      properties: { names: { type: 'array', items: { type: 'string' }, description: 'Full names, one per person (up to 40)' } },
      required: ['names'],
    },
  },
  {
    name: 'set_light',
    description: 'Turn a light on or off, or change its brightness (0 to 100). Get ids from get_dashboard. Confirm with the user before changing anything.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Light id from get_dashboard' },
        on: { type: 'boolean' },
        brightness: { type: 'number', description: '0 to 100' },
      },
      required: ['id'],
    },
  },
];

const text = (s, isError) => ({ content: [{ type: 'text', text: typeof s === 'string' ? s : JSON.stringify(s) }], isError: !!isError });

/* deps: { log, getLights, setLight, snapshot } */
async function handle(msg, deps) {
  const id = msg.id;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

  switch (msg.method) {
    case 'initialize':
      return ok({ protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'dashboard', version: '1.0.0' } });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call': {
      const p = msg.params || {};
      const a = p.arguments || {};
      try {
        if (p.name === 'log_conversation') {
          if (!a.summary || typeof a.summary !== 'string') return ok(text('summary is required', true));
          const item = deps.log.add({ kind: 'chat', source: 'connector', title: a.title, summary: a.summary });
          return ok(text('Saved to Claude Log: ' + item.title));
        }
        if (p.name === 'report_agent') {
          const r = deps.agents.report({ name: a.name, task: a.task, status: a.status, note: a.note });
          return ok(text('Shown on the dashboard: ' + r.name + ' is ' + r.status + '.'));
        }
        if (p.name === 'update_usage') {
          const u = deps.usage.update({ sessionPct: a.sessionPct, weeklyPct: a.weeklyPct, sessionResetsInMin: a.sessionResetsInMinutes, weeklyResetsInMin: a.weeklyResetsInMinutes });
          return ok(text('Saved. Session ' + Math.round(u.sessionPct) + '%, weekly ' + Math.round(u.weeklyPct) + '%.'));
        }
        if (p.name === 'update_car') {
          const r = deps.cars.upsert({ name: a.name, stage: a.stage, buy: a.buy, addRepair: a.addRepair, addOther: a.addOther, ask: a.ask, sold: a.sold, currency: a.currency, note: a.note });
          const c = r.car;
          return ok(text((r.created ? 'Added ' : 'Updated ') + c.name + ': ' + c.stage + ', cost so far $' + deps.cars.cost(c) + (c.soldUsd ? ', sold for $' + c.soldUsd : c.askUsd ? ', asking $' + c.askUsd : '') + '.'));
        }
        if (p.name === 'list_cars') {
          return ok(text(deps.cars.snapshot()));
        }
        if (p.name === 'list_tasks') {
          return ok(text({ tasks: deps.tasks.list().map((t) => ({ id: t.id, text: t.text, status: t.status, note: t.note, from: t.from, createdAt: new Date(t.createdAt).toISOString() })), open: deps.tasks.openCount() }));
        }
        if (p.name === 'update_task') {
          if (!a.task || typeof a.task !== 'string') return ok(text('task is required (id or words from the text)', true));
          const t = deps.tasks.update(a.task, { status: a.status, note: a.note });
          return ok(text('Task "' + t.text.slice(0, 60) + '" is now ' + t.status + '.'));
        }
        if (p.name === 'get_health') {
          return ok(text({ today: deps.health.today(), days: deps.health.list(14) }));
        }
        if (p.name === 'get_weather') {
          return ok(text(await deps.weather()));
        }
        if (p.name === 'get_dashboard') {
          const lights = await deps.getLights();
          return ok(text({ lights, openTasks: deps.tasks.openCount(), ...deps.snapshot() }));
        }
        if (p.name === 'add_shift_people') {
          if (!Array.isArray(a.names) || !a.names.length || a.names.length > 40 || a.names.some((x) => typeof x !== 'string')) return ok(text('names must be a list of 1 to 40 names', true));
          const r = deps.addShiftPeople(a.names);
          return ok(text(r, !!r.error));
        }
        if (p.name === 'set_light') {
          if (!a.id || typeof a.id !== 'string') return ok(text('id is required', true));
          const patch = {};
          if (typeof a.on === 'boolean') patch.on = a.on;
          if (typeof a.brightness === 'number') patch.brightness = a.brightness;
          if (!Object.keys(patch).length) return ok(text('Give on and/or brightness', true));
          const light = await deps.setLight(a.id, patch);
          return ok(text({ done: true, light }));
        }
        return err(-32602, 'Unknown tool');
      } catch (e) {
        return ok(text('Failed: ' + (e && e.message || 'unknown error'), true));
      }
    }
    default:
      if (id === undefined || String(msg.method || '').startsWith('notifications/')) return null; // nothing to answer
      return err(-32601, 'Method not found');
  }
}

module.exports = { handle };
