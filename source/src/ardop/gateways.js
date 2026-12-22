/* ARDOP gateway list: the CSV file (or the copied table) of winlink.org/RMSChannels, distances from the operator's locator. After DJ0CU's ARDOP program. */
import { bandOf } from '../radio/common.js';
const CALL_RE = /^[A-Z0-9]{1,3}[0-9][A-Z0-9]{0,4}(-\d{1,2})?$/i, GRID_RE = /^[A-R]{2}\d{2}([A-X]{2})?$/i;
const isCall = c => CALL_RE.test(c) && /[A-Z]/i.test(c.slice(0, -1)) && !/^\d{4,6}Z$/i.test(c);
function splitRow(line, d) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) { const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === d) { out.push(cur.trim()); cur = ''; } else cur += c; }
  out.push(cur.trim()); return out;
}
function parseKHz(t) {
  const m = /([\d.,]+)\s*(mhz|khz|hz)?/i.exec(String(t || '')); if (!m) return 0;
  let v = parseFloat(m[1].replace(/,/g, '')); const u = (m[2] || '').toLowerCase();
  if (u === 'mhz' || (!u && v < 100)) v *= 1000; else if (u === 'hz' || v > 100000) v /= 1000;
  return Math.round(v * 1000) / 1000;
}
/** rows: { call, grid, khz (the dial setting, USB), bw, hours, qth } */
export function parseArdopGateways(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').filter(l => l.trim()); if (!lines.length) return [];
  const head = lines.slice(0, 20), tabs = head.filter(l => l.includes('\t')).length, semis = head.filter(l => (l.match(/;/g) || []).length >= 4).length;
  const rows = lines.map(l => splitRow(l, tabs > head.length / 2 ? '\t' : semis > head.length / 2 ? ';' : ','));
  let col = null, start = 0; const hi = rows.findIndex(r => r.some(c => /call/i.test(c)) && r.some(c => /freq/i.test(c)));
  if (hi >= 0) { const h = rows[hi], f = re => h.findIndex(c => re.test(c)); col = { call: f(/call/i), grid: f(/grid|locator/i), freq: f(/freq/i), mode: f(/mode/i), hours: f(/hour/i), qth: f(/qth|location|city/i) }; start = hi + 1; }
  const out = [], seen = new Set();
  for (const r of rows.slice(start)) {
    let call, grid, khz, mode, hours, qth;
    if (col) { call = r[col.call]; grid = r[col.grid]; khz = parseKHz(r[col.freq]); mode = r[col.mode] || ''; hours = r[col.hours] || ''; qth = r[col.qth] || ''; }
    else { call = r.find(isCall); grid = r.find(c => GRID_RE.test(c)); khz = parseKHz(r.find(c => /khz|mhz/i.test(c) || /^\d{1,2},?\d{3}\.\d+$/.test(c))); mode = r.find(c => /ardop|vara|pactor|packet/i.test(c)) || ''; hours = r.find(c => /^\d{2}-\d{2}$/.test(c)) || ''; qth = r[r.length - 1] || ''; }
    call = String(call || '').trim().toUpperCase();
    if (!isCall(call) || !khz || (mode && !/ardop/i.test(mode))) continue;
    const bw = +(/\b(2000|1000|500|200)\b/.exec(mode) || [0, 2000])[1], key = call + '@' + khz; if (seen.has(key)) continue; seen.add(key);
    out.push({ call, grid: String(grid || '').trim().toUpperCase(), khz, bw, hours: String(hours).trim(), qth: String(qth).trim() });
  }
  return out;
}
export function gridLL(g) {
  g = String(g || '').toUpperCase(); if (!GRID_RE.test(g)) return null;
  let lon = (g.charCodeAt(0) - 65) * 20 - 180 + (+g[2]) * 2, lat = (g.charCodeAt(1) - 65) * 10 - 90 + (+g[3]);
  if (g.length >= 6) { lon += (g.charCodeAt(4) - 65) * (5 / 60) + 2.5 / 60; lat += (g.charCodeAt(5) - 65) * (2.5 / 60) + 1.25 / 60; } else { lon += 1; lat += .5; }
  return [lat, lon];
}
export function distKm(a, b) { const r = Math.PI / 180, [p, l] = a.map(x => x * r), [q, m] = b.map(x => x * r); return Math.round(6371 * Math.acos(Math.min(1, Math.sin(p) * Math.sin(q) + Math.cos(p) * Math.cos(q) * Math.cos(m - l)))); }
export function openNow(h, hr = new Date().getUTCHours()) { const m = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(h || ''); if (!m) return true; const a = +m[1], b = +m[2]; return a <= b ? hr >= a && hr <= b : hr >= a || hr <= b; }
export const bandLabel = khz => (bandOf(Math.round(khz * 1000)) || {}).label || '';
