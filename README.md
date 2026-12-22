# G4ADF HF-9000PH — a transceiver console in your browser

**Public beta – please test it and tell me what you find.**

[![The HF-9000PH panel – click to watch the 50-second video](screenshot.jpg)](https://sparks72.github.io/HF-9000PH/video.html)

### ▶ [Open the HF-9000PH](https://sparks72.github.io/HF-9000PH/)  ·  🎬 [Watch the 50-second video](https://sparks72.github.io/HF-9000PH/video.html)

The HF-9000PH turns your PC screen into the front panel of a full-size HF transceiver
and really controls your radio over its USB (CAT) connection: frequency, mode, band,
filters, RF gain, split, RIT and more, both ways – turn the radio's knob and the
panel follows. Receive audio, the band scope and the waterfall come through the
radio's USB sound card. It is a single web page: nothing to install, and nothing is
sent anywhere – your settings, memories and logbook stay in your browser.

Designed by DJ0CU.

## What you need

- **Chrome or Edge** on a PC (tested on Windows 11). Other browsers cannot reach
  serial ports or choose sound devices.
- A radio with a USB CAT connection. Tested on the air with a **QRP Labs QMX+**.
- A graphics card that can show 3D. On a slow or older PC choose
  **Settings → Display → Graphics quality → Low**.

## Getting started

1. Open the link above. Click anywhere once so the browser allows sound.
2. Press **SETTINGS → Radio & operator** and choose your radio model; enter your
   callsign and locator.
3. Press **CONNECT** and choose your radio's port. The panel shows the radio's
   frequency and mode, and the dial tunes the radio.
4. **SETTINGS → Sound**: choose the radio's USB sound card for receive, and your PC
   loudspeakers for listening. The waterfall and scope start straight away.
5. **TX ENABLE**, then **PTT**, transmits. **STOP** (or Esc) ends any transmission
   at once.

Large, simple controls throughout: every knob also turns with the mouse wheel, every
slider moves a notch with a click in its slot, and a click on the frequency opens a
number pad.

## What has been tested, and what hasn't

| Part | Status |
|---|---|
| QMX / QMX+: CAT both ways, bands, modes, filters, RIT | tested on the air (QMX+) |
| QMX split (SP1 / SP0) | changed after a user report – not yet tried on the air |
| QMX / QMX+ I/Q mode: band scope, waterfall, receiver in the PC | tested on the air (QMX+) |
| Receive audio to the PC loudspeakers, scope, waterfall | tested on the air |
| IC-7300, FT-710, generic Icom / Yaesu / Kenwood | **written from the manuals, never tried on a real radio** |
| **RADE V1** digital voice (FreeDV's RADE) | **experimental** – decodes in tests; not yet tried on the air |
| **Pactor 1–4 and Winlink** through an SCS PTC (host mode) | **experimental** – tested against a simulated PTC and gateway only |
| **RTTY** (decoders and AFSK transmit from RTTY Station for QMX) | **new in 3.22** – tested with simulated signals and a simulated QMX; not yet on the air |
| **Voice control** ("Radio, forty metres") | **new in 3.18** – commands tested; the speech recognition itself not yet tried at a real station |

Reports from other radios are especially welcome.

## Reporting a problem

Please open an [issue on GitHub](https://github.com/Sparks72/HF-9000PH/issues) and
attach a **problem report**: **SETTINGS → Diagnostics → Save problem report**. It
holds the version, browser, graphics card, radio model, sound set-up, recent errors
and the last 400 lines of the CAT log – everything needed to find the fault, and
nothing secret (your Winlink password is never written to any file).

If the radio did something unexpected, say what you pressed just before.

## Features

- Full CAT control with a 3D front panel: main dial with steps from 1 Hz, band and
  mode buttons, filters, AGC, NB / NR / notch, RIT / XIT, split, A=B, A↔B, memories,
  band stack, and a logbook.
- Knobs for the everyday controls, each with a slider underneath for its partner
  (AF / RF gain, SQL / RF power, MIC / MONI, WIDTH / IF shift, NR / notch,
  PITCH / key speed).
- Band scope and waterfall with automatic levels (Ctrl + mouse wheel moves the noise
  floor), peak markers, click to tune.
- Frequency digits in three styles: normal, seven-segment LCD or dot matrix.
- **QMX I/Q mode**: the QMX sends I/Q and the PC is the receiver, with a ±24 kHz band
  view.
- **RADE V1** as a mode button: the panel's dial, PTT and transmit protection drive
  FreeDV's RADE digital voice (experimental).
- **PACTOR · WINLINK**: an SCS PTC on its own USB port in host mode – Pactor terminal
  (connect, robust connect, long path) and a Winlink mail client with inbox, outbox,
  attachments and a gateway list that tunes the radio (experimental).
- **RTTY** (the RTTY mode button): a complete RTTY station in its own window – the
  decoders, squelch and AFSK transmitter of [RTTY Station for QMX](https://github.com/Sparks72/RTTY-Station-for-QMX),
  listening to the HF-9000PH's receiver. Click a signal on the band scope, it is decoded;
  macros, call / name / RST, Rev, AFC, 45–300 baud, 170–850 Hz shift. Transmit goes through
  the same protection as every other mode (TX ENABLE, STOP, ESC). In I/Q mode the QMX is
  switched to normal audio for each over and back afterwards. Defaults and the macros
  are set in SETTINGS → RTTY.
- **Voice control** (VOICE button or the V key): say "Radio" and a command –
  "Radio, forty metres", "Radio, seven oh seven four", "Radio, upper sideband",
  "Radio, up five hundred", "Radio, louder", "Radio, what frequency?". "Stop" always
  works. English, recognised on your PC by Chrome 139 or newer (it fetches its English
  speech pack once), with short spoken replies. Transmitting by voice still needs
  TX ENABLE, and while transmitting only "Receive" and "Stop" are heard.
- The PC loudspeaker is muted while the radio transmits (also when keyed from the
  radio's own paddle), so you never hear the transmitter's noise on the USB audio.
- I/Q panorama (QMX / QMX+): the QMX's own oscillator hump in the middle of its band
  (12 kHz below the dial) is hidden, and the tuned frequency can be kept in the centre
  (SETTINGS → Spectrum).
- The display lists every mode the connected radio has, plus the modes the PC adds
  (RTTY, RADE) – the current one lit; one click on a mode changes to it.
- Light on the PC: the 3D panel is drawn only when something on it changes; the display
  and the S-meter are live pictures laid over their windows.
- Help tips on every knob and button – switch them off with the TIPS button or in SETTINGS → Display.
- Click a frequency digit to make it the tuning step; click the small VFO to make it the
  main one; the 10 Hz and 1 Hz digits can be dimmed or hidden (SETTINGS → Display).
- A click outside a window closes it (like ESC); click NOT CONNECTED / CONNECTION LOST
  in the display to connect again.
- Complete backup and restore of settings, memories and logbook.

## Running it from your own PC

You can also download this repository (Code → Download ZIP) and run it locally:
double-click **Start_HF9000PH.bat** (it needs [Node.js](https://nodejs.org)). It opens
the HF-9000PH at `http://localhost:3200`, where Chrome can name your sound devices –
which it will not do for a page opened as a plain file.

If the folder holds several HF-9000PH files, the server always serves the newest
version – it reads the version and build time from inside each file, so a renamed
or re-downloaded copy cannot fool it. The black window shows which file it is serving.

**Which version am I running?** The loading screen shows the version and when it
was built (for example *VERSION 3.29 BETA · BUILT 22.12.2026 16:33*), and so does
the SETTINGS title bar. Every new build gets a new number.

## Source

The page is built from the modules in [`source/`](source) with esbuild
(`python3 build.py`); [`source/tests`](source/tests) holds the regression tests and
the simulated radios, PTC and Winlink gateway they use.

## Licence

MIT – see [LICENSE](LICENSE). Components by others (three.js, the RADE engines,
the Winlink engine after wl2k-go, the Roboto and Inter fonts) are listed with their
licences in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

73, Paul DJ0CU / G4ADF
