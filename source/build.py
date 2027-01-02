"""Builds HF9000PH.html: bundles the modules with esbuild and embeds three.js and the fonts."""
import base64, os, subprocess, sys
FLAT = 'flat' in sys.argv[1:]   # python3 build.py flat → the 4.x version with the flat V2.4 front
H = os.path.dirname(os.path.abspath(__file__))
if FLAT: subprocess.run(['node', os.path.join(H, 'build_flat.mjs')], check=True)
else: subprocess.run([os.path.join(H, 'node_modules', '.bin', 'esbuild'), os.path.join(H, 'src', 'main.js'), '--bundle', '--format=iife', '--loader:.json=json',
                '--target=es2020', '--legal-comments=inline', '--outfile=' + os.path.join(H, 'dist', 'app.js')], check=True)
app = open(os.path.join(H, 'dist', 'app_flat.js' if FLAT else 'app.js'), encoding='utf-8').read()
assert '</script' not in app.lower()
FONTS = [('Roboto', '/usr/share/fonts/truetype/google-fonts/ofl/roboto/Roboto[wdth,wght].ttf', 'font/ttf', '100 900', '75% 100%', 'normal'),
         ('Inter', '/usr/share/fonts/opentype/inter/Inter-BlackItalic.otf', 'font/otf', '900', 'normal', 'italic'),
         ('Inter', '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf', 'font/otf', '600', 'normal', 'normal'),
         ('Inter Display', '/usr/share/fonts/opentype/inter/InterDisplay-Light.otf', 'font/otf', '300', 'normal', 'normal'),
         ('Inter Display', '/usr/share/fonts/opentype/inter/InterDisplay-Regular.otf', 'font/otf', '400', 'normal', 'normal')]
css = ''
for fam, path, mime, w, stretch, style in FONTS:
    if not os.path.exists(path): print('missing font', path); continue
    b64 = base64.b64encode(open(path, 'rb').read()).decode()
    css += f"new FontFace('{fam}', 'url(data:{mime};base64,{b64})', {{ weight: '{w}', stretch: '{stretch}', style: '{style}', display: 'block' }}),\n"
page = open(os.path.join(H, 'src', 'page.html'), encoding='utf-8').read()
# fonts must be loaded before the panel is engraved, so the app waits for document.fonts
import re as _re
if FLAT:
    a = '#stage canvas { display: block; width: 100%; height: 100%; touch-action: none; }'; assert a in page
    page = page.replace(a, '').replace('</style>', open(os.path.join(H, 'src', 'flat', 'style.css'), encoding='utf-8').read() + '</style>', 1)
    # own settings; the first start copies those of 3.x (callsign, radio, ports, sound cards) and takes the colours of this front
    page = page.replace('<script>/*GAME*/</script>', '''<script>
globalThis.__hfSettingsKey = 'hf9000ph-settings-v4';
try { if (!localStorage.getItem(__hfSettingsKey)) { const s = JSON.parse(localStorage.getItem('g4adf-hf9000-settings-v1') || '{}'); s.theme = 'icy'; localStorage.setItem(__hfSettingsKey, JSON.stringify(s)); } } catch (e) { }
</script>
<script>/*GAME*/</script>''', 1)
VERSION = _re.search(r"VERSION = '([^']+)'", open(os.path.join(H, 'src', *(['flat'] if FLAT else []), 'version.js'), encoding='utf-8').read()).group(1)
import datetime as _dt
try:
    from zoneinfo import ZoneInfo as _Z; _now = _dt.datetime.now(_Z('Europe/Berlin'))
except Exception: _now = _dt.datetime.now()
BUILD = _now.strftime('%Y-%m-%d %H:%M')   # every build is stamped, so two copies of one version can still be told apart
page = page.replace('/*VERSION*/', VERSION.upper() + ' &middot; BUILT ' + _now.strftime('%d.%m.%Y %H:%M'))   # the loading screen shows version and build
# near the top of the file, so the local server can read the real version without opening the whole 19 MB
page = page.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n<meta name="hf9000ph-version" content="{VERSION}" data-build="{BUILD}">', 1)
print('version', VERSION, 'build', BUILD)
# The page itself must stay small. Extensions that read pages (Dragon, translators, password managers) go through all its text for every
# text box: 19 MB of fonts, program and RADE engines made the settings stall for many seconds. So each block takes itself out of the page once read.
page = page.replace('/*FONTS*/', '').replace('</head>', '<script>document.currentScript.remove();\nfor (const f of [\n' + css + ']) { document.fonts.add(f); f.load(); }\n</script>\n</head>', 1)
page = page.replace('<script>/*GAME*/</script>', '<script>document.currentScript.remove();\n' + app + '\n</script>')
# FreeDV: the engine for RADE V2 and V1 (kept as text, started the first time FREEDV is chosen) and its licences
rade = ''
for sid, fn in (('rade2-src', 'rade/rade2_module.js'), ('ardop-src', 'ardop/ardop_module.js')):
    js = open(os.path.join(H, 'src', *fn.split('/')), encoding='utf-8').read(); assert '</script' not in js.lower()
    rade += f'<script type="text/plain" id="{sid}">' + js + '</script>\n'
if FLAT:   # the Cito page, a whole page of its own: its closing tags are masked and put back by ui/citowin.js
    ct = open(os.path.join(H, 'src', 'cito', 'cito_window.html'), encoding='utf-8').read(); assert '<@@/' not in ct
    rade += '<script type="text/plain" id="cito-src">' + ct.replace('</', '<@@/').replace('<!--', '<!- -') + '</script>\n'
lic = open(os.path.join(H, 'src', 'rade', 'RADE_LICENSE.txt'), encoding='utf-8').read() + '\n\n' + open(os.path.join(H, 'src', 'rade', 'THIRD_PARTY_LICENSES.md'), encoding='utf-8').read()
lic += '\n\nARDOP modem: ardopcf (github.com/pflarue/ardop), compiled to WebAssembly\n\n' + open(os.path.join(H, 'src', 'ardop', 'ARDOPCF_LICENSE.txt'), encoding='utf-8').read()
assert '</script' not in lic.lower()   # a script element's text is raw: nothing to escape
rade += '<script type="text/plain" id="rade-licences">FreeDV engine for the browser (RADE V2 and V1): built by DJ0CU (Sparks72) from the free programs below. Not made by the FreeDV project.\n\n' + lic + '</script>\n'
rade += "<script>globalThis.__hfText = {}; for (const i of ['rade2-src', 'ardop-src', 'cito-src', 'rade-licences']) { const e = document.getElementById(i); if (!e) continue; __hfText[i] = e.textContent; e.remove(); } document.currentScript.remove();</script>\n"
assert page.count('</body>') == 1
page = page.replace('</body>', rade + '</body>')
out = os.path.join(H, 'dist', 'HF9000PH_flat.html' if FLAT else 'HF9000PH.html'); open(out, 'w', encoding='utf-8').write(page)
print(f'{os.path.getsize(out) / 1e6:.1f} MB')
