// The flat-panel version: the same main program and engine, with the front panel, scope and meter modules of src/flat.
import { build } from 'esbuild'; import path from 'path'; import fs from 'fs'; import { fileURLToPath } from 'url';
const H = path.dirname(fileURLToPath(import.meta.url)), F = n => path.join(H, 'src', 'flat', n);
const swap = { './ui/panel.js': 'panel.js', './ui/tft.js': 'tft.js', './ui/meter.js': 'meter.js', './version.js': 'version.js', '../version.js': 'version.js' };
await build({ entryPoints: [path.join(H, 'src', 'main.js')], bundle: true, format: 'iife', loader: { '.json': 'json' }, target: 'es2020', legalComments: 'inline', outfile: path.join(H, 'dist', 'app_flat.js'),
  plugins: [{ name: 'flat-face', setup(b) { b.onResolve({ filter: /^text:/ }, a => ({ path: a.path.slice(5), namespace: 'text' })); b.onLoad({ filter: /.*/, namespace: 'text' }, a => ({ contents: fs.readFileSync(path.join(H, 'src', 'ai', a.path), 'utf8').replace(/^export /gm, ''), loader: 'text' }));
    b.onResolve({ filter: /\.js$/ }, a => { const s = swap[a.path]; if (!s || a.importer.includes(path.sep + 'flat' + path.sep)) return; if (a.path.startsWith('./') && !a.importer.endsWith(path.join('src', 'main.js'))) return; return { path: F(s) }; }); } }] });
