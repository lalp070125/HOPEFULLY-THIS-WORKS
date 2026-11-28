'use strict';
/* Shared helpers for route modules. */

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req, max) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > (max || 10000)) { req.destroy(); return resolve(null); }
      chunks.push(c);
    });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}

function sendHubspaceError(res, e) {
  switch (e && e.code) {
    case 'OTP_REQUIRED':
      return sendJson(res, 409, { status: 'otp_required', hint: 'Hubspace emailed you a login code. Enter it here.' });
    case 'NOT_CONFIGURED':
      return sendJson(res, 503, { status: 'not_configured', error: 'Add HUBSPACE_USERNAME and HUBSPACE_PASSWORD in Railway Variables, then redeploy.' });
    case 'INVALID_AUTH':
      return sendJson(res, 502, { status: 'auth_failed', error: 'Hubspace rejected the login. Check HUBSPACE_USERNAME and HUBSPACE_PASSWORD in Railway.' });
    case 'NOT_FOUND':
      return sendJson(res, 404, { error: 'Light not found. Refresh and try again.' });
    case 'BAD_REQUEST':
      return sendJson(res, 400, { error: e.message });
    default:
      console.error('Hubspace error:', e && e.code, e && e.message);
      return sendJson(res, 502, { error: 'Could not reach Hubspace. Try again in a moment.' });
  }
}

module.exports = { sendJson, readJson, sendHubspaceError };
