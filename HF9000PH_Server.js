// G4ADF HF-9000PH – tiny local web server (no extra packages needed, only Node.js).
// Chrome only lets web pages use sound cards and the microphone reliably when they come from a web address,
// not when opened as a file. This serves the HF9000*.html with the highest version number (or index.html) from this folder at
// http://localhost:3200 – on this computer only, nothing goes to the internet.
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

const server = http.createServer((req, res) => {
  if (req.url === '/__hf9000ph-server') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(DIR); }   // lets a second start see who is running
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
        if (r.statusCode === 200 && body === DIR) { console.log('The HF-9000PH server is already running – opening it in the browser.'); open(); setTimeout(() => process.exit(0), 1500); }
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
  console.log('Keep this window open while you use the HF-9000PH. Close it to stop.');
  open();
});
