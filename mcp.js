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
    description: 'Read the dashboard: Claude usage, lights (id, name, on/off, brightness), server health, Railway spend, and today\'s lights-on time.',
    inputSchema: { type: 'object', properties: {} },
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
        if (p.name === 'get_health') {
          return ok(text({ today: deps.health.today(), days: deps.health.list(14) }));
        }
        if (p.name === 'get_weather') {
          return ok(text(await deps.weather()));
        }
        if (p.name === 'get_dashboard') {
          const lights = await deps.getLights();
          return ok(text({ lights, ...deps.snapshot() }));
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
