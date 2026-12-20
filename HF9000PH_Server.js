// G4ADF HF-9000PH – tiny local web server (no extra packages needed, only Node.js).
// Chrome only lets web pages use sound cards and the microphone reliably when they come from a web address,
// not when opened as a file. This serves the HF9000*.html with the highest version number (or index.html) from this folder at
// http://localhost:3200 – on this computer only, nothing goes to the internet.
const http = require('http'), fs = require('fs'), path = require('path'), { exec } = require('child_process');
const PORT = 3200, DIR = __dirname;

// The highest version number in the file name wins (HF9000PH_V3_8_beta.html beats HF9000PH_V3_7_beta.html),
// so an older copy saved or downloaded later is never picked by mistake. Files without a version number
// (index.html, a copy of the GitHub page) count as version 0; between equal versions the newest file wins.
function versionOf(f) { const m = f.match(/V(\d+)[_.](\d+)/i); return m ? +m[1] * 1000 + +m[2] : 0; }
function newestPage() {
  const files = fs.readdirSync(DIR).filter(f => /HF9000.*\.html$/i.test(f) || /^index\.html$/i.test(f))   // index.html: a copy of the GitHub repository
    .map(f => ({ f, v: versionOf(f), t: fs.statSync(path.join(DIR, f)).mtimeMs })).sort((a, b) => b.v - a.v || b.t - a.t);
  return files.length ? files[0].f : null;
}

const server = http.createServer((req, res) => {
  if (req.url === '/__hf9000ph-server') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(DIR); }   // lets a second start see who is running
  if (req.url !== '/' && !req.url.startsWith('/?')) { res.writeHead(404); return res.end('Not found'); }
  const f = newestPage();
  if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No HF9000*.html or index.html in ' + DIR); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  fs.createReadStream(path.join(DIR, f)).pipe(res);
  console.log(new Date().toLocaleTimeString() + '  serving ' + f);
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
  console.log('Serving: ' + (newestPage() || '(no HF-9000PH file found in this folder)'));
  console.log('Keep this window open while you use the HF-9000PH. Close it to stop.');
  open();
});
