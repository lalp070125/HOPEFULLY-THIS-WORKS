'use strict';
/*
 * Railway spend for the dashboard.
 *
 * With RAILWAY_API_TOKEN set, it asks Railway's own API for the workspace's current usage and billing period
 * (same fields the official `railway usage` command reads). Without a token, or if that call fails, it falls
 * back to an estimate priced from this server's own CPU and memory use. The estimate leaves out the volume,
 * network and anything else on the account, so it is a floor, not the bill.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const ENDPOINT = process.env.RAILWAY_API_URL || 'https://backboard.railway.com/graphql/v2';
const INCLUDED = 5; // Hobby plan: $5/month, includes $5 of usage
const RATE_MEM = 0.000231; // $ per GB-minute
const RATE_CPU = 0.000463; // $ per vCPU-minute
const REFRESH_MS = 5 * 60 * 1000;

function gql(token, query, variables) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ query, variables: variables || {} });
    const req = (ENDPOINT.startsWith('http:') ? http : https).request(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Authorization: 'Bearer ' + token },
      timeout: 15000,
    }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; if (buf.length > 1e6) req.destroy(); });
      res.on('end', () => {
        let j = null;
        try { j = JSON.parse(buf); } catch (e) { /* not JSON */ }
        if (j && j.errors && j.errors.length) return reject(new Error(String(j.errors[0].message || 'Railway API error').slice(0, 200)));
        if (!j || !j.data) return reject(new Error('Railway API answered HTTP ' + res.statusCode));
        resolve(j.data);
      });
    });
    req.on('timeout', () => req.destroy(new Error('Railway API timed out')));
    req.on('error', reject);
    req.end(body);
  });
}

class RailwayUsage {
  constructor(opts) {
    this.token = opts.token || '';
    this.workspaceId = opts.workspaceId || '';
    this.file = opts.file;
    this.api = null; // last good API answer
    this.error = null;
    this.fetchedAt = 0;
    this.busy = null;
    this.own = { since: Date.now(), memGBsec: 0, cpuSec: 0 };
    this._lastCpu = process.cpuUsage();
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (j && typeof j.since === 'number') this.own = { since: j.since, memGBsec: +j.memGBsec || 0, cpuSec: +j.cpuSec || 0 };
    } catch (e) { /* first run */ }
  }

  start() {
    this._timer = setInterval(() => this._sample(), 60 * 1000);
    this._timer.unref();
  }

  _sample() {
    const c = process.cpuUsage();
    const cpu = (c.user - this._lastCpu.user + c.system - this._lastCpu.system) / 1e6;
    this._lastCpu = c;
    this.own.cpuSec += Math.max(0, cpu);
    this.own.memGBsec += (process.memoryUsage().rss / 1073741824) * 60;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.own));
    } catch (e) { /* best effort */ }
  }

  ownCost() { return this.own.memGBsec / 60 * RATE_MEM + this.own.cpuSec / 60 * RATE_CPU; }

  async _fetch() {
    try {
      let id = this.workspaceId;
      let name = null;
      if (!id) {
        // Account tokens answer `me`; workspace tokens are refused there and answer `apiToken` instead.
        let ws = [];
        try {
          const me = await gql(this.token, 'query { me { workspaces { id name } } }');
          ws = me.me && me.me.workspaces || [];
        } catch (e1) {
          try {
            const at = await gql(this.token, 'query { apiToken { workspaces { id name } } }');
            ws = at.apiToken && at.apiToken.workspaces || [];
          } catch (e2) {
            throw new Error(e1.message + ' (workspace-token lookup also failed: ' + e2.message + ')');
          }
        }
        if (!ws.length) throw new Error('No workspace found for this token');
        id = ws[0].id; name = ws[0].name;
      }
      const d = await gql(this.token,
        'query($id: String!) { workspace(workspaceId: $id) { id name customer { currentUsage billingPeriod { start end } } } }', { id });
      const w = d.workspace, c = w && w.customer;
      if (!c || typeof c.currentUsage !== 'number') throw new Error('Railway returned no usage for this workspace');
      this.api = {
        name: w.name || name, currentUsage: c.currentUsage,
        start: c.billingPeriod && c.billingPeriod.start, end: c.billingPeriod && c.billingPeriod.end,
      };
      this.error = null;
    } catch (e) {
      this.error = e.message;
    }
    this.fetchedAt = Date.now();
  }

  snapshot() {
    if (this.token && Date.now() - this.fetchedAt > REFRESH_MS && !this.busy) {
      this.busy = this._fetch().finally(() => { this.busy = null; });
    }
    const out = { included: INCLUDED, hasToken: !!this.token, error: this.error };
    if (this.api) {
      const a = this.api;
      const s = Date.parse(a.start), e = Date.parse(a.end), now = Date.now();
      out.source = 'railway';
      out.used = a.currentUsage;
      out.periodStart = a.start || null;
      out.periodEnd = a.end || null;
      if (s && e && e > s && now > s) {
        const frac = Math.min(1, (now - s) / (e - s));
        out.daysLeft = Math.max(0, Math.ceil((e - now) / 86400000));
        // straight-line projection: what you've used so far, stretched over the whole period
        if (frac > 0.02) out.projected = a.currentUsage / frac;
      }
    } else {
      out.source = 'estimate';
      out.used = this.ownCost();
      out.since = this.own.since;
    }
    return out;
  }
}

module.exports = { RailwayUsage };
