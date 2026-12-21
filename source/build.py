"""Builds HF9000PH.html: bundles the modules with esbuild and embeds three.js and the fonts."""
import base64, os, subprocess
H = os.path.dirname(os.path.abspath(__file__))
subprocess.run([os.path.join(H, 'node_modules', '.bin', 'esbuild'), os.path.join(H, 'src', 'main.js'), '--bundle', '--format=iife', '--loader:.json=json',
                '--target=es2020', '--legal-comments=inline', '--outfile=' + os.path.join(H, 'dist', 'app.js')], check=True)
app = open(os.path.join(H, 'dist', 'app.js'), encoding='utf-8').read()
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
    css += f"@font-face {{ font-family: '{fam}'; src: url(data:{mime};base64,{b64}); font-weight: {w}; font-stretch: {stretch}; font-style: {style}; font-display: block; }}\n"
page = open(os.path.join(H, 'src', 'page.html'), encoding='utf-8').read()
# fonts must be loaded before the panel is engraved, so the app waits for document.fonts
import re as _re
VERSION = _re.search(r"VERSION = '([^']+)'", open(os.path.join(H, 'src', 'version.js'), encoding='utf-8').read()).group(1)
import datetime as _dt
try:
    from zoneinfo import ZoneInfo as _Z; _now = _dt.datetime.now(_Z('Europe/Berlin'))
except Exception: _now = _dt.datetime.now()
BUILD = _now.strftime('%Y-%m-%d %H:%M')   # every build is stamped, so two copies of one version can still be told apart
page = page.replace('/*VERSION*/', VERSION.upper() + ' &middot; BUILT ' + _now.strftime('%d.%m.%Y %H:%M'))   # the loading screen shows version and build
# near the top of the file, so the local server can read the real version without opening the whole 19 MB
page = page.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n<meta name="hf9000ph-version" content="{VERSION}" data-build="{BUILD}">', 1)
print('version', VERSION, 'build', BUILD)
page = page.replace('/*FONTS*/', css).replace('<script>/*GAME*/</script>', '<script>\n' + app + '\n</script>')
# RADE V1: the rade-tx engine modules (kept as text, started the first time RADE is chosen) and their licences
rade = ''
for sid, fn in (('rade-tx-src', 'rade_tx_module.js'), ('rade-rx-src', 'rade_rx_module.js')):
    js = open(os.path.join(H, 'src', 'rade', fn), encoding='utf-8').read(); assert '</script' not in js.lower()
    rade += f'<script type="text/plain" id="{sid}">' + js + '</script>\n'
lic = open(os.path.join(H, 'src', 'rade', 'RADE_LICENSE.txt'), encoding='utf-8').read() + '\n\n' + open(os.path.join(H, 'src', 'rade', 'THIRD_PARTY_LICENSES.md'), encoding='utf-8').read()
assert '</script' not in lic.lower()   # a script element's text is raw: nothing to escape
rade += '<script type="text/plain" id="rade-licences">RADE V1 engines: rade-tx by DJ0CU (Sparks72)\n\n' + lic + '</script>\n'
assert page.count('</body>') == 1
page = page.replace('</body>', rade + '</body>')
out = os.path.join(H, 'dist', 'HF9000PH.html'); open(out, 'w', encoding='utf-8').write(page)
print(f'{os.path.getsize(out) / 1e6:.1f} MB')
