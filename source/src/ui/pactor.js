/* ==========================================================================
   PACTOR · WINLINK window. Two tabs: the Pactor terminal (call, connect,
   robust / long-path connect, disconnect, keyboard QSO, PTC commands) and
   Winlink mail (gateways that tune the radio over CAT, Check mail, inbox,
   outbox, sent, new message with attachments). Large, simple controls.
   ========================================================================== */
import { PtcStation, MailStore, PACTOR_CH, isCallish } from '../ptc/station.js';
import { ArdopStation } from '../ardop/ardop.js';
import { parseArdopGateways, gridLL, distKm, openNow, bandLabel } from '../ardop/gateways.js';
import { STARTER, STARTER_AT } from '../ardop/starter.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtSize = n => n < 1024 ? n + ' bytes' : (n / 1024).toFixed(1) + ' kB';
const fmtWhen = iso => { try { const d = new Date(iso); return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; } catch (e) { return ''; } };

/** "DL0ABC 14108.5 Hamburg" or "DL0ABC 14.1085 MHz" → { call, hz, note }; the frequency is the dial setting */
export function parseGateways(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim(); if (!t || t.startsWith('#')) continue;
    const m = /^([A-Z0-9\-\/]+)[\s,;]+([\d.,]+)\s*(MHz|kHz)?[\s,;]*(.*)$/i.exec(t); if (!m) continue;
    let f = parseFloat(m[2].replace(',', '.')); if (!isFinite(f)) continue;
    const unit = (m[3] || '').toLowerCase(), hz = unit === 'mhz' || (!unit && f < 1000) ? Math.round(f * 1e6) : Math.round(f * 1e3);
    if (isCallish(m[1])) out.push({ call: m[1].toUpperCase(), hz, note: m[4].trim() });
  }
  return out;
}

export class PactorUI {
  constructor(win, app) {
    this.win = win; this.app = app; this.tab = 'mail'; this.lines = []; this.folder = 'in'; this.sel = null; this.files = [];
    this.st = null;                      // the PTC station exists only while the PTC is connected
    app.mail = app.mail || new MailStore();
    this.ar = null;                      // the ARDOP modem exists only while it is used
  }
  get active() { return !!(this.st && this.st.connected); }
  $(id) { return document.getElementById(id); }
  isOpen() { return this.win.isOpen('pactor'); }

  /* ---------- PTC on / off ---------- */
  async connectPtc(port) {
    if (this.active) return this.radioViaPtc();
    const st = this.st = new PtcStation(this.app);
    st.addEventListener('text', e => this.addLine(e.detail.text, e.detail.cls));
    st.addEventListener('link', () => this.refreshBar());
    st.addEventListener('state', () => this.refreshBar());
    st.addEventListener('mail', () => { if (this.tab === 'mail') this.showList(); this.refreshBar(); });
    try {
      const ok = await st.open(port);
      if (!ok) { this.st = null; } else { const i = st.ser.port.getInfo(); this.app.settings.set('ptcPort', { vid: i.usbVendorId, pid: i.usbProductId }); await this.radioViaPtc(); }
    } catch (e) { this.addLine('PTC: ' + e.message, 'err'); this.app.toast('PTC: ' + e.message, 'danger', 7000); this.st = null; }
    this.app.pactorChanged(); this.refreshBar();
  }
  /** the radio is wired to the modem's control socket: its CAT runs through the PTC */
  async radioViaPtc() {
    const r = this.app.radio; if ((this.app.settings.get('ptc') || {}).trx !== 'ptc') return;
    if (r.connected) return this.addLine('The radio is already connected with its own cable – the way through the modem is not used', 'sys');
    try { await r.connect(this.st.radioPort()); const ok = r.status === 'CONNECTED'; this.addLine(ok ? r.profile.name + ' connected through the modem' : 'No answer from the ' + r.profile.name + ' through the modem. Check the radio, the speed and the level under CONNECT.', ok ? 'ok' : 'err'); }
    catch (e) { this.addLine('Radio through the modem: ' + e.message, 'err'); }
  }
  /** Release PTC: PTCClose, terminal mode, port closed, the station dropped – nothing of Pactor left running */
  async releasePtc() {
    const st = this.st; if (!st || this.releasing) return; const r = this.app.radio; this.releasing = true;
    if (r.serial.port && r.serial.port.viaPtc) { if (r.connected) await r.disconnect(); r.serial.port = null; }
    await st.close(); this.st = null; this.releasing = false;
    this.addLine('PTC released', 'sys');
    this.app.pactorChanged(); this.refreshBar();
  }

  /* ---------- ARDOP: Winlink with the connected radio alone, over its USB sound card ---------- */
  get via() { return this.app.settings.get('wlVia') || 'ardop'; }
  get ardopOn() { return !!(this.ar && this.ar.running); }
  async startArdop() {
    if (this.ardopOn) return this.ar; if (this.arStarting) return this.arStarting;
    const st = this.ar = new ArdopStation(this.app, this.testSound);
    st.addEventListener('text', e => this.addLine(e.detail.text, e.detail.cls));
    for (const n of ['link', 'state']) st.addEventListener(n, () => this.refreshBar());
    st.addEventListener('info', () => this.ardopInfo());
    st.addEventListener('mail', () => { if (this.tab === 'mail') this.showList(); this.refreshBar(); });
    this.arStarting = st.open().then(() => st, e => { this.ar = null; throw e; }).finally(() => { this.arStarting = null; this.refreshBar(); });
    return this.arStarting;
  }
  async stopArdop() { const st = this.ar; if (!st) return; this.ar = null; await st.close(); this.addLine('ARDOP off', 'sys'); this.refreshBar(); }
  gwList() {
    const g = this.app.settings.get('ardopGw'); if (g && g.rows && g.rows.length) return g;
    return this._starter || (this._starter = { rows: parseArdopGateways(STARTER), at: STARTER_AT, starter: true });
  }
  gwChosen() { const c = this.app.settings.get('ardopSel'); return c && this.gwList().rows.find(g => g.call === c.call && g.khz === c.khz) || null; }
  /** the radio to the gateway's dial frequency, upper sideband */
  async tuneTo(g) {
    const r = this.app.radio; if (!r.connected) return false; const hz = Math.round(g.khz * 1000);
    r.setFreq(hz); const m = /^q/.test(r.profileId) ? 'USB' : ['USB-D', 'DATA', 'USB'].find(x => r.modeOk(x)); if (m) r.setMode(m); this.app.audio.applyFilters();
    this.addLine('Radio on ' + g.khz.toFixed(3) + ' kHz ' + m + ' for ' + g.call, 'sys'); return true;
  }
  async checkMailArdop() {
    const A = this.app, g = this.gwChosen(), op = A.settings.get('operator') || {}, cfg = A.settings.get('ptc') || {};
    if (!A.radio.connected) return A.toast('Connect the radio first – press CONNECT', 'warn');
    if (!A.settings.callConfirmed) return this.win.ownCall(() => this.checkMailArdop());
    if (!g) { this.tab = 'gw'; this.render(); return A.toast('Choose a gateway: click one in the list', 'info', 5000); }
    if (!A.tx.armed) return this.win.confirmArm(() => this.checkMailArdop());
    if (!cfg.password && !this.noPwOk) return this.askNoPassword();
    this.noPwOk = false;
    try {
      const st = await this.startArdop(); if (st.link.state !== 'free') return A.toast('ARDOP is already busy with ' + st.link.call, 'warn');
      A.settings.set('ardop', Object.assign({}, st.cfg, { bw: g.bw })); await this.tuneTo(g); await new Promise(r => setTimeout(r, 900));
      await st.connect(g.call, { kind: 'cms', done: r => { if (r && r.received) { this.folder = 'in'; this.sel = null; } if (this.tab === 'mail' && this.isOpen() && !this.$('wn_body')) this.renderMail(); } });
    } catch (e) { this.addLine(e.message, 'err'); A.toast(e.message, 'warn', 7000); }
    this.refreshBar();
  }
  askNoPassword() {
    this.win.frame('wlpw', 'WINLINK PASSWORD', `<p>No Winlink password is set in this program.</p><p>If you already have a Winlink account, enter its password first. Only if this is your very first connection: go on without it, and Winlink sends you a password.</p>
      <div class="row"><button class="big go" id="wlpw_set">Enter my password</button><button class="big" id="wlpw_new">First connection – go on</button></div>`, 'dlg');
    this.$('wlpw_set').onclick = () => { this.win.close('wlpw'); this.win.open('settings', 'ptc'); };
    this.$('wlpw_new').onclick = () => { this.win.close('wlpw'); this.noPwOk = true; this.checkMailArdop(); };
  }
  ardopInfo() {
    const e = this.$('ar_info'); if (!e || !this.ar) return; const i = this.ar.info, rx = this.app.tx.phase === 'rx';
    const t = (rx ? 'RECEIVE' : 'TRANSMIT') + ' · sound ' + (i.level > .9 ? 'too loud' : i.level < .003 ? 'none – check the sound card' : i.level < .02 ? 'very low' : 'good') + (i.busy ? ' · channel busy' : '') + (i.heard ? ' · heard ' + i.heard : '') + (i.sent ? ' · sent ' + i.sent : '');
    if (e.textContent !== t) e.textContent = t;
  }

  /* ---------- the window ---------- */
  open(tab) {
    if (tab) this.tab = tab;
    this.win.frame('pactor', 'WINLINK · PACTOR · ARDOP', `
      <div class="ptbar"><span class="led" id="pt_led"></span><b id="pt_stat"></b>
        <span class="sp"></span><button class="big" id="pt_port"></button><button class="big" id="pt_set" title="Winlink password, ARDOP bandwidth and drive, PTC speed and gateways">Winlink settings</button>
        <button id="pt_digi" title="The usual dial frequencies for the digital modes">Digital frequencies</button></div>
      <div class="ptlink" id="pt_link"></div>
      <div class="tabs" id="pt_tabs"><button data-t="mail" id="pt_mailtab">Winlink mail</button><button data-t="gw">ARDOP gateways</button><button data-t="term">Pactor terminal</button></div>
      <div id="pt_body"></div>`, 'big ptwin');
    this.$('pt_port').onclick = () => {
      if (!this.useArdop) return this.active ? this.releasePtc() : this.connectPtc();
      return this.ardopOn ? this.stopArdop() : this.startArdop().catch(e => { this.addLine(e.message, 'err'); this.app.toast(e.message, 'warn', 7000); });
    };
    this.$('pt_set').onclick = () => this.win.open('settings', 'ptc');
    this.$('pt_digi').onclick = () => this.win.open('digi');
    this.$('pt_tabs').querySelectorAll('button').forEach(b => b.onclick = () => { this.tab = b.dataset.t; this.render(); });
    this.render(); this.refreshBar();
  }
  render() {
    this.$('pt_tabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === this.tab));
    if (this.tab === 'term') this.renderTerm(); else if (this.tab === 'gw') this.renderGw(); else this.renderMail();
    this.refreshBar();
  }
  /** which modem the top of the window shows: the terminal belongs to the PTC, the gateway list to ARDOP, mail to the chosen way */
  get useArdop() { return this.tab === 'gw' || (this.tab === 'mail' && this.via === 'ardop'); }
  refreshBar() {
    if (!this.isOpen()) return;
    if (this.useArdop) return this.refreshArdop();
    const st = this.st, on = this.active, p = st && st.pac;
    this.$('pt_led').className = 'led ' + (on ? (st.statusCls || 'green') : '');
    this.$('pt_stat').textContent = st ? st.status : 'PTC not connected';
    const pb = this.$('pt_port'); pb.textContent = on ? 'Release PTC' : 'Connect PTC'; pb.classList.toggle('go', !on);
    const ln = this.$('pt_link');
    if (!on) ln.innerHTML = '<span class="dim">Connect the PTC (its own USB / COM port) to work Pactor. The radio stays on its CAT port.</span>';
    else if (p.state === 'conn') ln.innerHTML = `<span class="lamp on"></span>Connected to <b>${esc(p.call)}</b>` + (p.wl ? ' · <b>Winlink session</b>' : '') + (st.progress ? ` · ${esc(st.progress.text)} ${Math.round((st.progress.frac || 0) * 100)}%` : '');
    else if (p.state === 'setup') ln.innerHTML = `<span class="lamp amber"></span>Calling <b>${esc(p.call)}</b>…`;
    else ln.innerHTML = '<span class="lamp"></span>Pactor channel free';
    for (const id of ['pt_c', 'pt_cr', 'pt_cl', 'wl_go']) { const b = this.$(id); if (b) b.disabled = !on || p.state !== 'free'; }
    const d = this.$('pt_d'); if (d) d.disabled = !on || p.state === 'free';
    this.app.mail.all('in').then(a => { const n = a.filter(m => !m.read).length, t = this.$('pt_mailtab'); if (t) t.textContent = 'Winlink mail' + (n ? ` (${n} new)` : ''); }).catch(() => { });
  }

  refreshArdop() {
    const st = this.ar, on = this.ardopOn, l = st && st.link, busy = !!(l && l.state !== 'free');
    this.$('pt_led').className = 'led ' + (st ? st.statusCls : ''); this.$('pt_stat').textContent = st ? st.status : 'ARDOP off';
    const pb = this.$('pt_port'); pb.textContent = on ? 'Stop ARDOP' : 'Start ARDOP'; pb.classList.toggle('go', !on); pb.disabled = !!this.arStarting;
    const g = this.gwChosen(), ln = this.$('pt_link');
    ln.innerHTML = !on ? '<span class="dim">ARDOP uses the connected radio alone: its USB sound card and CAT. Choose a gateway and press Check mail.</span>'
      : l.state === 'conn' ? `<span class="lamp on"></span>Connected to <b>${esc(l.call)}</b>` + (st.progress ? ` · ${esc(st.progress.text)} ${Math.round((st.progress.frac || 0) * 100)}%` : l.wl ? ' · <b>Winlink session</b>' : '')
      : l.state === 'setup' ? `<span class="lamp amber"></span>Calling <b>${esc(l.call)}</b>…` : '<span class="lamp"></span>Ready';
    const go = this.$('wl_go'); if (go) go.disabled = busy || !!this.arStarting || !this.app.radio.connected;
    const sb = this.$('wl_stop'); if (sb) sb.disabled = !busy;
    const c = this.$('wl_gwtxt'); if (c) c.textContent = g ? `${g.call} · ${g.khz.toFixed(3)} kHz · ${g.bw} Hz` : 'none chosen';
    this.newMailTab(); this.ardopInfo();
  }
  newMailTab() { this.app.mail.all('in').then(a => { const n = a.filter(m => !m.read).length, t = this.$('pt_mailtab'); if (t) t.textContent = 'Winlink mail' + (n ? ` (${n} new)` : ''); }).catch(() => { }); }
  /* ---------- ARDOP gateway list ---------- */
  renderGw() {
    const s = this.app.settings, L = this.gwList(), me = gridLL((s.get('operator') || {}).locator), f = this.gwBand || 'all', days = Math.max(0, Math.floor((Date.now() - Date.parse(L.at)) / 864e5));
    const rows = L.rows.map(g => { const ll = gridLL(g.grid); return Object.assign({ km: me && ll ? distKm(me, ll) : null, band: bandLabel(g.khz) }, g); });
    const bands = ['80m', '60m', '40m', '30m', '20m', '17m', '15m', '10m'].filter(b => rows.some(g => g.band === b)), sel = this.gwChosen();
    const list = rows.filter(g => (f === 'all' || g.band === f) && (!this.gwOpen || openNow(g.hours))).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9) || a.khz - b.khz);
    this.$('pt_body').innerHTML = `<div class="row"><div class="tabs" id="gw_b" style="margin:0">${['all', ...bands].map(b => `<button data-b="${b}" class="${b === f ? 'on' : ''}">${b === 'all' ? 'All bands' : b}</button>`).join('')}</div>
        <label class="chk"><input type="checkbox" id="gw_open" ${this.gwOpen ? 'checked' : ''}> Open now</label></div>
      <p class="note">${L.starter ? '<b>This is only a small starting list from 13 December 2026.</b> ' : rows.length + ' ARDOP channels, loaded ' + (days ? days + ' day' + (days > 1 ? 's' : '') + ' ago. ' : 'today. ')}Click a gateway: the radio goes to its dial frequency. ${me ? 'The nearest come first.' : 'Enter your locator under Settings → Radio & operator to see distances.'}</p>
      <div class="gwlist">${list.slice(0, 300).map(g => `<button data-c="${esc(g.call)}" data-k="${g.khz}" class="${sel && sel.call === g.call && sel.khz === g.khz ? 'on' : ''}"><b>${esc(g.call)}</b><span>${g.khz.toFixed(3)} kHz</span><span>${g.band}</span><span>${g.bw} Hz</span><span>${g.km == null ? '' : g.km + ' km'}</span><span>${esc(g.hours)}${g.hours ? ' UTC' : ''}</span><i>${esc(g.qth)}</i></button>`).join('') || '<p class="dim">No gateway matches.</p>'}</div>
      <div class="row"><label class="big filebtn">Load a list (CSV file)<input type="file" id="gw_file" accept=".csv,.txt" hidden></label><button class="big" id="gw_clip">Paste a copied list</button><button class="big go" id="gw_mail">To the mail</button></div>
      <p class="note">The current list: winlink.org → RMS Channels, choose ARDOP, then save the CSV file or copy the table.</p>`;
    this.$('gw_b').querySelectorAll('button').forEach(b => b.onclick = () => { this.gwBand = b.dataset.b; this.renderGw(); });
    this.$('gw_open').onchange = () => { this.gwOpen = this.$('gw_open').checked; this.renderGw(); };
    this.$('pt_body').querySelectorAll('.gwlist button').forEach(b => b.onclick = () => {
      if (this.ar && this.ar.link.state !== 'free') return this.app.toast('ARDOP is connected – not changing the frequency', 'warn');
      const g = L.rows.find(x => x.call === b.dataset.c && x.khz === +b.dataset.k); s.set('ardopSel', { call: g.call, khz: g.khz }); s.set('wlVia', 'ardop'); this.tuneTo(g);
      this.$('pt_body').querySelectorAll('.gwlist button').forEach(x => x.classList.toggle('on', x === b)); this.app.toast(g.call + ' chosen' + (this.app.radio.connected ? ' – the radio is on ' + g.khz.toFixed(3) + ' kHz' : ''), 'info');
    });
    const take = (t, how) => { const r = parseArdopGateways(t); if (!r.length) return this.app.toast('No ARDOP gateways found in that ' + how, 'warn', 6000); s.set('ardopGw', { rows: r, at: new Date().toISOString() }); this.gwBand = 'all'; this.renderGw(); this.app.toast(r.length + ' ARDOP channels loaded', 'info'); };
    this.$('gw_file').onchange = async () => { const x = this.$('gw_file').files[0]; if (x) take(await x.text(), 'file'); };
    this.$('gw_clip').onclick = async () => { try { take(await navigator.clipboard.readText(), 'copied text'); } catch (e) { this.app.toast('Chrome did not allow reading the clipboard – save the list as a CSV file instead', 'warn', 6000); } };
    this.$('gw_mail').onclick = () => { this.tab = 'mail'; this.render(); };
  }

  /* ---------- terminal ---------- */
  addLine(text, cls = 'rx') {
    const t = String(text).replace(/\r\n?/g, '\n');
    if (cls === 'rx' && this.lines.length && this.lines[this.lines.length - 1].cls === 'rx' && !this.lines[this.lines.length - 1].done) {
      const L = this.lines[this.lines.length - 1]; L.text += t;      // received text runs on until a line ends
    } else this.lines.push({ cls, text: t, ts: new Date().toISOString().slice(11, 16) });
    if (this.lines.length > 1500) this.lines.splice(0, this.lines.length - 1500);
    if (cls !== 'rx' && this.lines.length > 1) this.lines[this.lines.length - 2].done = true;
    const p = this.$('pt_paper'); if (p) this.paint(p);
    this.paintLog();
  }
  paintLog() { const p = this.$('wl_log'); if (p) { p.innerHTML = this.lines.slice(-60).map(l => `<div class="pl ${l.cls}"><span>${l.ts}</span>${esc(l.text)}</div>`).join(''); p.scrollTop = p.scrollHeight; } }
  paint(p) {
    p.innerHTML = this.lines.map(l => `<div class="pl ${l.cls}"><span>${l.ts}</span>${esc(l.text)}</div>`).join('');
    p.scrollTop = p.scrollHeight;
  }
  renderTerm() {
    const c = this.app.settings.get('ptc') || {};
    this.$('pt_body').innerHTML = `
      <div class="row ptcall"><label class="big">Call <input id="pt_call" spellcheck="false" autocomplete="off" value="${esc(c.lastCall || '')}"></label>
        <button class="big go" id="pt_c">Connect</button><button class="big" id="pt_cr" title="C %call – robust connect">Robust</button>
        <button class="big" id="pt_cl" title="C !call – long path">Long path</button><button class="big stop" id="pt_d" title="D; press again for DD (at once)">Disconnect</button></div>
      <div class="paper" id="pt_paper"></div>
      <div class="row ptin"><textarea id="pt_in" rows="2" placeholder="Type here. Enter sends. A line starting with : goes to the PTC as a command (e.g. :VERSION)"></textarea>
        <button class="big go" id="pt_send">Send</button></div>`;
    this.paint(this.$('pt_paper'));
    const go = kind => async () => {
      const call = this.$('pt_call').value.trim().toUpperCase();
      if (!isCallish(call)) { this.app.toast('Enter the callsign to call', 'warn'); this.$('pt_call').focus(); return; }
      this.app.settings.set('ptc', Object.assign({}, this.app.settings.get('ptc') || {}, { lastCall: call }));
      try { await this.st.connect(call, kind); } catch (e) { this.addLine(e.message, 'err'); }
    };
    this.$('pt_c').onclick = go(''); this.$('pt_cr').onclick = go('%'); this.$('pt_cl').onclick = go('!');
    this.$('pt_d').onclick = () => this.st && this.st.disconnect();
    const send = async () => {
      const ta = this.$('pt_in'), t = ta.value; if (!t.trim()) return; ta.value = '';
      if (!this.active) { this.addLine('Connect the PTC first', 'err'); return; }
      if (t.startsWith(':')) { this.addLine(t, 'tx'); try { await this.st.ptcCommand(t.slice(1)); } catch (e) { this.addLine(e.message, 'err'); } return; }
      if (this.st.pac.state !== 'conn') { this.addLine('Not connected – the text was not sent', 'err'); return; }
      this.st.sendText(t + '\r'); this.addLine(t, 'tx');
    };
    this.$('pt_send').onclick = send;
    this.$('pt_in').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    this.refreshBar();
  }

  /* ---------- Winlink mail ---------- */
  gateways() { return parseGateways((this.app.settings.get('ptc') || {}).gateways); }
  renderMail() {
    const gws = this.gateways(), last = (this.app.settings.get('ptc') || {}).lastGw;
    const ar = this.via === 'ardop';
    this.$('pt_body').innerHTML = `
      <div class="row wlvia"><span>Send and receive with</span><button data-v="ardop" class="big ${ar ? 'on' : ''}">This radio, over USB (ARDOP)</button><button data-v="ptc" class="big ${ar ? '' : 'on'}">SCS PTC (Pactor)</button></div>
      <div class="row wlbar">${ar ? `<span>Gateway <b id="wl_gwtxt"></b></span><button class="big" id="wl_pick">Choose gateway</button>
        <button class="big go" id="wl_go" title="Tunes the radio to the gateway, connects in ARDOP and exchanges mail">Check mail</button><button class="big stop" id="wl_stop" title="Ends the connection at once">Stop</button>`
      : `<label class="big">Gateway <select id="wl_gw">${gws.length ? gws.map((g, i) => `<option value="${i}" ${g.call === last ? 'selected' : ''}>${esc(g.call)} · ${(g.hz / 1e6).toFixed(4)} MHz${g.note ? ' · ' + esc(g.note) : ''}</option>`).join('') : '<option value="">– add gateways under Winlink settings –</option>'}</select></label>
        <label><input type="checkbox" id="wl_rob"> Robust connect</label>
        <button class="big go" id="wl_go" title="Tunes the radio to the gateway, connects in Pactor and exchanges mail">Check mail</button>`}
        <button class="big" id="wl_new">New message</button></div>
      ${ar ? '<div class="dim" id="ar_info"></div>' : ''}<div class="paper wllog" id="wl_log"></div>
      <div class="mailgrid"><div class="folders" id="wl_f">${[['in', 'Inbox'], ['out', 'Outbox'], ['sent', 'Sent']].map(([k, l]) => `<button data-f="${k}" class="${k === this.folder ? 'on' : ''}">${l}<i id="wl_n_${k}"></i></button>`).join('')}</div>
        <div class="mlist" id="wl_list"></div><div class="mview" id="wl_view"><p class="dim">Choose a message.</p></div></div>`;
    this.$('wl_f').querySelectorAll('button').forEach(b => b.onclick = () => { this.folder = b.dataset.f; this.sel = null; this.renderMail(); });
    this.$('wl_new').onclick = () => this.compose();
    this.$('wl_go').onclick = () => ar ? this.checkMailArdop() : this.checkMail();
    this.$('pt_body').querySelectorAll('.wlvia button').forEach(b => b.onclick = () => { this.app.settings.set('wlVia', b.dataset.v); this.render(); });
    if (ar) { this.$('wl_pick').onclick = () => { this.tab = 'gw'; this.render(); }; this.$('wl_stop').onclick = () => this.ar && this.ar.abort(); }
    this.paintLog();
    this.showList(); this.refreshBar();
  }
  async checkMail() {
    const gws = this.gateways(), g = gws[+this.$('wl_gw').value];
    if (!g) { this.app.toast('Add a gateway under Winlink settings first', 'warn'); return; }
    if (!this.app.settings.callConfirmed) return this.win.ownCall(() => this.checkMail());
    if (!this.active) { this.app.toast('Connect the PTC first', 'warn'); return; }
    const cfg = this.app.settings.get('ptc') || {};
    if (!cfg.password && !confirm('No Winlink password is set.\n\nThat is right for your very first connection: Winlink then creates your account and sends your password to your inbox. Enter it under Winlink settings afterwards.\n\nConnect now?')) return;
    this.app.settings.set('ptc', Object.assign({}, cfg, { lastGw: g.call }));
    const r = this.app.radio;
    if (r.connected) {      // the radio to the gateway's dial frequency, in SSB for the PTC's audio
      r.setFreq(g.hz);
      const m = /^q/.test(r.profileId) ? 'USB' : r.modeOk && r.modeOk('USB-D') ? 'USB-D' : r.modeOk && r.modeOk('DATA') ? 'DATA' : 'USB';
      r.setMode(m); await new Promise(res => setTimeout(res, 700));
      this.addLine('Radio on ' + (g.hz / 1e6).toFixed(4) + ' MHz ' + m + ' for ' + g.call, 'sys');
    } else this.addLine('No radio connected over CAT: tune the radio to ' + (g.hz / 1e6).toFixed(4) + ' MHz yourself', 'warn');
    try { await this.st.connect(g.call, this.$('wl_rob').checked ? '%' : '', { kind: 'cms', done: () => { if (this.tab === 'mail') this.showList(); } }); }
    catch (e) { this.addLine(e.message, 'err'); this.app.toast(e.message, 'warn'); }
  }
  async showList() {
    const el = this.$('wl_list'); if (!el) return;
    const all = await this.app.mail.all();
    for (const k of ['in', 'out', 'sent']) { const n = all.filter(m => m.folder === k && (k !== 'in' || !m.read)).length, e = this.$('wl_n_' + k); if (e) e.textContent = n ? ' ' + n : ''; }
    const list = all.filter(m => m.folder === this.folder);
    el.innerHTML = list.length ? list.map(m => `<button data-mid="${esc(m.mid)}" class="${m.mid === this.sel ? 'on' : ''} ${m.folder === 'in' && !m.read ? 'new' : ''}">
      <b>${esc(this.folder === 'in' ? m.from : (m.to || []).join(', '))}</b><span>${esc(m.subject)}</span><i>${fmtWhen(m.date)}${(m.files || []).length ? ' · 📎' : ''}</i></button>`).join('')
      : `<p class="dim">${{ in: 'No messages yet. Check mail to fetch them.', out: 'Nothing waiting to go.', sent: 'Nothing sent yet.' }[this.folder]}</p>`;
    el.querySelectorAll('button').forEach(b => b.onclick = () => this.showMsg(b.dataset.mid));
  }
  async showMsg(mid) {
    const m = await this.app.mail.get(mid); if (!m) return;
    this.sel = mid;
    if (m.folder === 'in' && !m.read) { m.read = true; await this.app.mail.put(m); this.refreshBar(); }
    this.$('wl_view').innerHTML = `<div class="mhead"><div><span>From</span><b>${esc(m.from)}</b></div><div><span>To</span>${esc((m.to || []).join(', '))}</div>
      ${(m.cc || []).length ? `<div><span>Cc</span>${esc(m.cc.join(', '))}</div>` : ''}<div><span>Subject</span><b>${esc(m.subject)}</b></div><div><span>Date</span>${fmtWhen(m.date)}</div></div>
      <pre class="mbody">${esc(m.body)}</pre>
      ${(m.files || []).length ? `<div class="row">${m.files.map((f, i) => `<button data-i="${i}" class="att">📎 ${esc(f.name)} (${fmtSize(f.data.length)})</button>`).join('')}</div>` : ''}
      <div class="row">${m.folder === 'in' ? '<button class="big" id="wl_re">Reply</button>' : ''}<button class="big stop" id="wl_del">Delete</button></div>`;
    this.$('wl_view').querySelectorAll('button.att').forEach(b => b.onclick = () => { const f = m.files[+b.dataset.i], u = URL.createObjectURL(new Blob([f.data])), a = document.createElement('a'); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); });
    const re = this.$('wl_re'); if (re) re.onclick = () => this.compose({ to: m.from, subject: /^re:/i.test(m.subject) ? m.subject : 'Re: ' + m.subject, body: '\n\n--- ' + m.from + ' wrote:\n' + m.body.split('\n').map(l => '> ' + l).join('\n') });
    this.$('wl_del').onclick = async () => { if (!confirm('Delete this message?')) return; await this.app.mail.del(mid); this.sel = null; this.$('wl_view').innerHTML = ''; this.showList(); };
    this.showList();
  }
  compose(pre = {}) {
    this.files = [];
    this.$('wl_view').innerHTML = `<h3>New message</h3>
      <label class="fld">To <input id="wn_to" value="${esc(pre.to || '')}" placeholder="callsigns or e-mail addresses, separated by commas"></label>
      <label class="fld">Cc <input id="wn_cc"></label>
      <label class="fld">Subject <input id="wn_subj" value="${esc(pre.subject || '')}"></label>
      <textarea id="wn_body" rows="10">${esc(pre.body || '')}</textarea>
      <div class="row"><label class="big filebtn">📎 Attach files<input type="file" id="wn_att" multiple hidden></label><span id="wn_files" class="dim"></span></div>
      <div class="row"><button class="big go" id="wn_save">Put in the outbox</button><button class="big" id="wn_cancel">Cancel</button></div>`;
    this.$('wn_att').onchange = async () => { for (const f of this.$('wn_att').files) this.files.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }); this.$('wn_files').textContent = this.files.map(f => f.name + ' (' + fmtSize(f.data.length) + ')').join(', '); };
    this.$('wn_cancel').onclick = () => { this.$('wl_view').innerHTML = ''; };
    this.$('wn_save').onclick = async () => {
      const from = ((this.app.settings.get('operator') || {}).call || '').toUpperCase();
      if (!this.app.settings.callConfirmed) return this.win.ownCall(() => this.$('wn_save') && this.$('wn_save').click());
      const split = s => s.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
      const to = split(this.$('wn_to').value), cc = split(this.$('wn_cc').value), subject = this.$('wn_subj').value.trim();
      if (!to.length) { this.app.toast('Who is the message for?', 'warn'); return; }
      if (!subject) { this.app.toast('Please give the message a subject', 'warn'); return; }
      const bad = [...to, ...cc].find(a => !a.includes('@') && !isCallish(a));
      if (bad) { this.app.toast(bad + ' is neither a callsign nor an e-mail address', 'warn'); return; }
      const rec = await this.app.mail.compose({ from, to, cc, subject, body: this.$('wn_body').value, files: this.files });
      this.app.toast('In the outbox (' + fmtSize(rec.csize) + ' to send). Check mail sends it.', 'info', 6000);
      this.folder = 'out'; this.renderMail();
    };
    this.$('wn_to').focus();
  }
}
