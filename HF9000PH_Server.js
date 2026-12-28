// G4ADF HF-9000PH – tiny local web server (no extra packages needed, only Node.js).
// Chrome only lets web pages use sound cards and the microphone reliably when they come from a web address,
// not when opened as a file. This serves the HF9000*.html with the highest version number (or index.html) from this folder at
// http://localhost:3200 – on this computer only, nothing goes to the internet, with one exception that you start yourself:
// if a .env file with a Google Gemini key is found, the panel gets an ASK AI key. Each press sends a few seconds of received sound, a picture
// of it and the measurements to Google. The key stays here: it is never sent to the page, never shown and never written anywhere.
const http = require('http'), fs = require('fs'), path = require('path'), { exec } = require('child_process');
const PORT = 3200, DIR = __dirname;

// The newest VERSION wins – read from inside each file (<meta name="hf9000ph-version" content="3.19 beta" data-build="…">),
// not from its name, so a renamed or re-downloaded copy ("HF9000PH_V3_18_beta (2).html") is still judged correctly.
// Same version: the later build wins. Old files without that line: the number in the file name, then the newest file.
function readHead(f) {
  try { const fd = fs.openSync(path.join(DIR, f), 'r'), b = Buffer.alloc(4096); fs.readSync(fd, b, 0, 4096, 0); fs.closeSync(fd); return b.toString('utf8'); } catch (e) { return ''; }
}
function verNum(v) { const m = String(v).match(/(\d+)[_.](\d+)/); return m ? +m[1] * 1000 + +m[2] : 0; }
function pageInfo(f) {
  const st = fs.statSync(path.join(DIR, f)), h = readHead(f).match(/name="hf9000ph-version" content="([^"]+)" data-build="([^"]*)"/);
  return h ? { f, ver: h[1], v: verNum(h[1]), build: h[2], t: st.mtimeMs } : { f, ver: null, v: verNum((f.match(/V(\d+[_.]\d+)/i) || [])[1] || ''), build: '', t: st.mtimeMs };
}
function pages() {
  return fs.readdirSync(DIR).filter(f => /HF9000.*\.html$/i.test(f) || /^index\.html$/i.test(f))   // index.html: a copy of the GitHub repository
    .map(pageInfo).sort((a, b) => b.v - a.v || (b.build > a.build ? 1 : b.build < a.build ? -1 : 0) || b.t - a.t);
}
function newestPage() { const p = pages(); return p.length ? p[0] : null; }
const label = p => p.f + (p.ver ? '  (version ' + p.ver + (p.build ? ', built ' + p.build : '') + ')' : '  (old file without a version line)');

// ---------- ASK AI
const MODELS = ['gemini-3.8-flash', 'gemini-flash-latest'], HOSTS = ['localhost:' + PORT, '127.0.0.1:' + PORT]; let key = null;
function readKey(file) {
  let t; try { const b = fs.readFileSync(file); t = b[0] === 0xFF && b[1] === 0xFE ? b.toString('utf16le') : b.toString('utf8'); } catch (e) { return null; }
  const found = []; for (const line of t.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+|set\s+)?([A-Za-z0-9_.-]+)\s*=\s*(.*?)\s*$/); if (!m) continue;
    const name = m[1], q = m[2].match(/^(["'])(.*?)\1/), v = q ? q[2] : m[2].replace(/\s+#.*$/, '');
    if (/GEMINI|GOOGLE|GENAI/i.test(name) && !/SECRET|CLIENT|MAPS|SEARCH|TRANSLATE|MODEL|URL|PROJECT/i.test(name) && /^[\w.-]{30,}$/.test(v)) found.push({ name, v, file, p: /GEMINI/i.test(name) ? 0 : 1 });
  }
  return found.sort((a, b) => a.p - b.p)[0] || null;
}
function findKey() {   // this folder, the folders above it, and their direct subfolders
  const out = []; let d = DIR; for (let i = 0; i < 4; i++) {
    out.push(path.join(d, '.env')); const up = path.dirname(d); if (up === d) break;
    if (i < 2) try { for (const e of fs.readdirSync(up, { withFileTypes: true })) if (e.isDirectory() && !/^(node_modules|\.|\$)/.test(e.name)) out.push(path.join(up, e.name, '.env')); } catch (e) { }
    d = up;
  }
  for (const f of new Set(out)) if ((key = readKey(f))) return key; return null;
}
const clean = s => String(s).split(key ? key.v : '\0').join('(key)').slice(0, 300);
async function ask(q) {
  if (!key && !findKey()) return { error: 'No Gemini key found. Copy your .env file into the folder of the HF-9000PH and ask again.' };
  const parts = [{ text: String(q.text || '').slice(0, 12000) }], b64 = v => typeof v === 'string' && /^[A-Za-z0-9+/=]+$/.test(v);
  if (b64(q.audio)) parts.push({ inline_data: { mime_type: 'audio/wav', data: q.audio } }); for (const im of (q.images || []).slice(0, 2)) if (b64(im)) parts.push({ inline_data: { mime_type: 'image/png', data: im } });
  const body = JSON.stringify({ systemInstruction: { parts: [{ text: String(q.system || '').slice(0, 12000) }] }, contents: [{ role: 'user', parts }] }); let last = 'No answer.';
  for (const model of MODELS) for (let turn = 0; turn < 2; turn++) {
    let r, j; try {
      r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key.v }, body, signal: AbortSignal.timeout(60000) }); j = await r.json().catch(() => ({}));
    } catch (e) { return { error: e.name === 'TimeoutError' ? 'Google did not answer within a minute. Please ask again.' : 'Google cannot be reached. Is the internet connection working?' }; }
    if (r.ok) { const c = (j.candidates || [])[0], text = c && c.content && (c.content.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('').trim(), u = j.usageMetadata || {};
      return text ? { text, model, tokens: u.totalTokenCount || 0 } : { error: 'Google gave no answer (' + clean(j.promptFeedback && j.promptFeedback.blockReason || c && c.finishReason || 'no reason given') + ').' }; }
    const msg = clean(j.error && j.error.message || r.statusText); last = 'Google says: ' + msg + ' (' + r.status + ')';
    if (r.status === 404) break; if (r.status >= 500 && !turn) { await new Promise(s => setTimeout(s, 2000)); continue; }
    if (r.status === 429) return { error: 'The limit of your Google account is reached for the moment. Wait a minute and ask again.' };
    if (r.status === 401 || r.status === 403 || /api key/i.test(msg)) { const n = key.name; key = null; return { error: 'Google does not accept the key ' + n + ' from your .env file.' }; }
    return { error: last };
  }
  return { error: last };
}
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
function ai(req, res) {
  if (!HOSTS.includes(req.headers.host)) { res.writeHead(403); return res.end(); }
  if (req.method === 'GET' && req.url === '/ai/status') { if (!key && typeof fetch === 'function') findKey(); return json(res, 200, { ai: key ? 1 : 0, key: key ? key.name : null }); }
  if (req.method !== 'POST' || req.url !== '/ai/ask' || !HOSTS.some(h => req.headers.origin === 'http://' + h) || !/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 403, { error: 'Only the HF-9000PH may ask.' });   // no other web page may use the key
  const got = []; let n = 0; req.on('data', d => { n += d.length; if (n < 8e6) got.push(d); });
  req.on('end', async () => {
    let q; try { q = n < 8e6 && JSON.parse(Buffer.concat(got).toString('utf8')); } catch (e) { } if (!q) return json(res, 400, { error: 'The question could not be read.' });
    const t = Date.now(), a = await ask(q); console.log(new Date().toLocaleTimeString() + '  ASK AI: ' + (a.error ? a.error : 'answer after ' + ((Date.now() - t) / 1000).toFixed(1) + ' s, ' + a.tokens + ' tokens')); json(res, 200, a);
  });
}

const server = http.createServer((req, res) => {
  if (req.url === '/__hf9000ph-server') { res.writeHead(200, { 'Content-Type': 'text/plain', 'X-HF9000PH': 'ask-ai' }); return res.end(DIR); }   // lets a second start see who is running
  if (req.url.startsWith('/ai/')) return ai(req, res);
  if (req.url !== '/' && !req.url.startsWith('/?')) { res.writeHead(404); return res.end('Not found'); }
  const p = newestPage(), f = p && p.f;
  if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No HF9000*.html or index.html in ' + DIR); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  fs.createReadStream(path.join(DIR, f)).pipe(res);
  console.log(new Date().toLocaleTimeString() + '  serving ' + label(p));
});

server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    // Something already uses port 3200: this server started earlier (fine – just open the browser), or an OLD server
    // from before (it would keep serving an old version, so it must be closed first)
    http.get('http://127.0.0.1:' + PORT + '/__hf9000ph-server', r => {
      let body = ''; r.on('data', d => body += d);
      r.on('end', () => {
        if (r.statusCode === 200 && body === DIR && r.headers['x-hf9000ph'] === 'ask-ai') { console.log('The HF-9000PH server is already running – opening it in the browser.'); open(); setTimeout(() => process.exit(0), 1500); }
        else {
          console.log('');
          console.log('  An OLDER HF-9000 server is still running in another black window (or one from another folder).');
          console.log('  It would show an old version. Close that other black window, then start this file again.');
          console.log('');
        }
      });
    }).on('error', () => console.log('Port ' + PORT + ' is used by another program. Close it, then start this file again.'));
  }
  else { console.log('Server error: ' + e.message); }
});

function open() { exec('start "" "http://localhost:' + PORT + '"'); }

server.listen(PORT, '127.0.0.1', () => {
  console.log('G4ADF HF-9000PH is running at http://localhost:' + PORT);
  const all = pages();
  console.log('Serving: ' + (all.length ? label(all[0]) : '(no HF-9000PH file found in this folder)'));
  if (all.length > 1) console.log((all.length - 1) + ' older HF-9000PH file' + (all.length > 2 ? 's' : '') + ' in this folder (not used – you may delete ' + (all.length > 2 ? 'them' : 'it') + '), e.g. ' + all.slice(1, 3).map(p => p.f).join(', ') + (all.length > 3 ? ' …' : ''));
  if (typeof fetch === 'function') findKey(); console.log(key ? 'ASK AI is ready: ' + key.name + ' found in ' + key.file : 'ASK AI is off: no .env file with a Gemini key was found (everything else works as usual).');
  console.log('Keep this window open while you use the HF-9000PH. Close it to stop.');
  open();
});
