'use strict';
/* A short in-memory diary of what the server is doing: boot, Claude's connector calls, changes made from the
   phone, background checks. The app reads it to fill the Home terminal and the boot screen. It starts empty
   after every restart, and the boot id tells the app that a restart happened. */
const crypto = require('crypto');
const { EventEmitter } = require('events');

const MAX = 150;

class Activity extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(60);
    this.bootId = crypto.randomBytes(4).toString('hex');
    this.startedAt = Date.now();
    this.seq = 0;
    this.tok = 0;
    this.events = [];
    this.inflight = new Map();
  }

  /* kind: boot | claude | app | bg | alert | error. The same line repeated within 4 s becomes one line with a count. */
  log(kind, text, ms) {
    text = String(text == null ? '' : text).replace(/\s+/g, ' ').slice(0, 140);
    const now = Date.now();
    const last = this.events[this.events.length - 1];
    const e = { id: ++this.seq, at: now, kind, text };
    if (ms != null) e.ms = Math.round(ms);
    if (last && last.kind === kind && last.text === text && now - last.at < 4000) {
      e.n = (last.n || 1) + 1;
      e.replaces = last.id;
      this.events[this.events.length - 1] = e;
    } else {
      this.events.push(e);
      if (this.events.length > MAX) this.events.splice(0, this.events.length - MAX);
    }
    this.emit('event', e); // pushed straight to every open stream
    return e;
  }

  /* Mark something as running; call the returned function when it finishes. */
  begin(label) {
    const id = ++this.tok;
    this.inflight.set(id, { label: String(label).slice(0, 60), at: Date.now() });
    this.emit('busy');
    return () => { if (this.inflight.delete(id)) this.emit('busy'); };
  }

  busyList() {
    const now = Date.now();
    return Array.from(this.inflight.values()).map((x) => ({ label: x.label, sec: Math.round((now - x.at) / 1000) }));
  }

  snapshot(boot, after) {
    const same = boot === this.bootId && Number.isFinite(after) && after >= 0;
    const events = same ? this.events.filter((e) => e.id > after) : this.events.slice(-14);
    const now = Date.now();
    return {
      boot: { id: this.bootId, startedAt: this.startedAt },
      uptimeSec: Math.round((now - this.startedAt) / 1000),
      now,
      seq: this.seq,
      busy: this.busyList(),
      events,
    };
  }
}

module.exports = { Activity };
