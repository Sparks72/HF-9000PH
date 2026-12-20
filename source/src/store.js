/* ==========================================================================
   MemoryManager and LogbookManager – IndexedDB storage, ADIF and CSV import/export,
   complete backup and restore. 500 memory channels (software memories, kept in this
   browser – they are not the radio's own memory channels).
   ========================================================================== */
import { bandOf } from './radio/common.js';
const DB = 'g4adf-hf9000', VER = 1;
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('mem')) d.createObjectStore('mem', { keyPath: 'ch' }); if (!d.objectStoreNames.contains('log')) d.createObjectStore('log', { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const tx = async (store, mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction(store, mode), s = t.objectStore(store); const out = fn(s); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); };
const all = store => tx(store, 'readonly', s => s.getAll());

export const MEMORY_COUNT = 500;
export class MemoryManager {
  list() { return all('mem'); }
  put(m) { m.ch = +m.ch; m.date = new Date().toISOString(); m.band = m.band || (bandOf(m.freq) || {}).label || ''; return tx('mem', 'readwrite', s => s.put(m)); }
  del(ch) { return tx('mem', 'readwrite', s => s.delete(+ch)); }
  async nextFree() { const used = new Set((await this.list()).map(m => m.ch)); for (let i = 1; i <= MEMORY_COUNT; i++) if (!used.has(i)) return i; return null; }
  clear() { return tx('mem', 'readwrite', s => s.clear()); }
}
export const LOG_FIELDS = ['call', 'date', 'time', 'freq', 'band', 'mode', 'rstS', 'rstR', 'name', 'qth', 'loc', 'power', 'radio', 'ant', 'comment'];
const ADIF = { call: 'CALL', date: 'QSO_DATE', time: 'TIME_ON', freq: 'FREQ', band: 'BAND', mode: 'MODE', rstS: 'RST_SENT', rstR: 'RST_RCVD', name: 'NAME', qth: 'QTH', loc: 'GRIDSQUARE', power: 'TX_PWR', radio: 'MY_RIG', ant: 'MY_ANTENNA', comment: 'COMMENT' };
const adifMode = m => ({ 'USB-D': ['SSB', 'USB'], 'LSB-D': ['SSB', 'LSB'], DATA: ['DATA', ''], USB: ['SSB', 'USB'], LSB: ['SSB', 'LSB'], 'CW-R': ['CW', ''] }[m] || [m, '']);
export class LogbookManager {
  list() { return all('log'); }
  add(q) { return tx('log', 'readwrite', s => s.add(q)); }
  update(q) { return tx('log', 'readwrite', s => s.put(q)); }
  del(id) { return tx('log', 'readwrite', s => s.delete(id)); }
  clear() { return tx('log', 'readwrite', s => s.clear()); }
  async toADIF() {
    const rows = await this.list(), f = (k, v) => v == null || v === '' ? '' : `<${k}:${String(v).length}>${v} `;
    let out = `G4ADF HF-9000PH logbook export\n<ADIF_VER:5>3.1.4 <PROGRAMID:15>G4ADF HF-9000PH <EOH>\n`;
    for (const q of rows) {
      const [mode, sub] = adifMode(q.mode), fr = q.freq ? (q.freq / 1e6).toFixed(6) : '';
      out += f('CALL', q.call) + f('QSO_DATE', (q.date || '').replace(/-/g, '')) + f('TIME_ON', (q.time || '').replace(/:/g, '').slice(0, 6)) + f('FREQ', fr) + f('BAND', (q.band || '').toUpperCase().replace('M', 'm').toLowerCase()) + f('MODE', mode) + f('SUBMODE', sub)
        + f('RST_SENT', q.rstS) + f('RST_RCVD', q.rstR) + f('NAME', q.name) + f('QTH', q.qth) + f('GRIDSQUARE', q.loc) + f('TX_PWR', q.power) + f('MY_RIG', q.radio) + f('MY_ANTENNA', q.ant) + f('COMMENT', q.comment) + '<EOR>\n';
    }
    return out;
  }
  async fromADIF(text) {
    const body = text.split(/<eoh>/i).pop(), recs = body.split(/<eor>/i); let n = 0;
    for (const r of recs) {
      const q = {}, re = /<(\w+):(\d+)(?::\w)?>/g; let m;
      while ((m = re.exec(r))) { const k = m[1].toUpperCase(), v = r.substr(re.lastIndex, +m[2]); re.lastIndex += +m[2]; for (const [f, a] of Object.entries(ADIF)) if (a === k) q[f] = v; if (k === 'SUBMODE' && v) q._sub = v; }
      if (!q.call) continue;
      if (q.date && q.date.length === 8) q.date = q.date.slice(0, 4) + '-' + q.date.slice(4, 6) + '-' + q.date.slice(6);
      if (q.time && q.time.length >= 4) q.time = q.time.slice(0, 2) + ':' + q.time.slice(2, 4) + (q.time.length >= 6 ? ':' + q.time.slice(4, 6) : '');
      if (q.freq) q.freq = Math.round(parseFloat(q.freq) * 1e6);
      if (q._sub && q.mode === 'SSB') q.mode = q._sub; delete q._sub;
      await this.add(q); n++;
    }
    return n;
  }
  async toCSV() {
    const rows = await this.list(), esc = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [LOG_FIELDS.join(','), ...rows.map(q => LOG_FIELDS.map(k => esc(q[k])).join(','))].join('\r\n');
  }
  async fromCSV(text) {
    const rows = parseCSV(text); if (!rows.length) return 0; const head = rows.shift().map(h => h.trim()); let n = 0;
    for (const r of rows) { if (!r.length || r.every(x => !x)) continue; const q = {}; head.forEach((h, i) => { if (LOG_FIELDS.includes(h)) q[h] = r[i]; }); if (q.freq) q.freq = +q.freq; if (q.call) { await this.add(q); n++; } }
    return n;
  }
}
export function parseCSV(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
/** settings safe to put in a file someone may share: the Winlink password never leaves this browser */
export function shareableSettings(settings) { const o = settings.exportAll(); if (o.ptc && 'password' in o.ptc) o.ptc = Object.assign({}, o.ptc, { password: o.ptc.password ? '(not saved)' : '' }); return o; }
export async function backupAll(settings, mem, log) { return JSON.stringify({ app: 'G4ADF HF-9000PH', version: 1, date: new Date().toISOString(), settings: shareableSettings(settings), memories: await mem.list(), log: await log.list() }, null, 1); }
export async function restoreAll(json, settings, mem, log) {
  const o = JSON.parse(json); if (!/^G4ADF HF-9000(PH)?$/.test(o.app)) throw new Error('Not an HF-9000PH backup file');
  const keep = (settings.get('ptc') || {}).password || '', ns = o.settings || {};      // a restore keeps this browser's Winlink password
  if (ns.ptc) ns.ptc = Object.assign({}, ns.ptc, { password: keep });
  settings.importAll(ns); await mem.clear(); for (const m of o.memories || []) await mem.put(m); await log.clear(); for (const q of o.log || []) { const c = Object.assign({}, q); await log.update(c); }
}
export const download = (name, text, type = 'text/plain') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); };
