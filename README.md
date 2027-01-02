# G4ADF HF-9000PH — a transceiver console in your browser

## 🆕 Version 4 – a completely new front panel

[![The new HF-9000PH front panel, connected to a QRP Labs QMX+ on 40 m](screenshot.jpg)](https://sparks72.github.io/HF-9000PH/)

*The new panel on the designer's PC, connected to a QRP Labs QMX+ on 40 m.*

### ▶ [Open the new HF-9000PH](https://sparks72.github.io/HF-9000PH/)  ·  🎬 [Watch the 1-minute video](https://sparks72.github.io/HF-9000PH/video.html)

**Public beta – please test it and tell me what you find.**

**What is new for you:**

- **Clean and easy to read.** Large, clear lettering, one button for one job, the value
  under every knob, and an S-meter you can read from across the shack.
- **Fast.** It opens in a moment and the dial, the scope and the waterfall run smoothly,
  also on a PC without a strong graphics card. Only the main dial is still 3D, and it is
  drawn only while it turns.
- **A main dial that stays under your hand**, however fast you spin it.
- **All modes at a glance.** The display lists every mode of your radio, plus RTTY,
  FreeDV and Cito from the PC. One click changes mode; **MODE** opens them as large buttons.
- **EXPAND** gives the scope and waterfall the full width of the panel.
- **Winlink e-mail over the radio's own USB cable (ARDOP)** – no extra modem. Choose a
  gateway, press **Check mail**. *New, and not yet tried on the air.*

  > **Please note: Winlink mail does not get through yet.** Winlink's central server accepts only
  > programs it has registered, and the HF-9000PH is not registered yet. Winlink is currently
  > holding new requests. Until then the connection to the gateway works, but the server
  > ends it with *"Unknown client types are not allowed on production servers"*. Nothing is wrong
  > with your radio, modem or password, and your mail stays in the outbox. This applies to Pactor
  > and ARDOP alike.
- **Pactor with an SCS modem: calls now really go out in Pactor** *(fixed in 4.9)*. SCS modems
  keep Pactor on host-mode channel 4 unless told otherwise; earlier versions called on another
  channel, so the modem sent packet radio. The program now sets the channel itself, and shows
  "Connected" only when the modem's own link status confirms it. *Since 4.10* it does so in every
  TERM mode of the modem, and Winlink settings can show what program and modem say to each other.
- **Elecraft K3 / K3S** *(new in 4.9)*, with DATA A for the data modes.
- **Radio control through the SCS modem** *(new in 4.9)*: the radio is wired to the modem's
  control socket and needs no cable of its own to the PC. *Since 4.10* for normal operation too,
  without Winlink: **CONNECT** → *My radio is wired to an SCS modem (PTC)*.
- **FreeDV V2: digital voice with the stations of FreeDV 3.0** *(new in 4.28)*: press **FREEDV** (the button was called RADE). See [FreeDV](#freedv) below.
  *Receives FreeDV's own test recording; not yet tried on a real radio or on the air – reports are welcome!*
- **I/Q BAND and sending** *(corrected in 4.29)*: with a QMX in I/Q BAND, FREEDV and SSB with the PC microphone sent no speech. The QMX now goes to audio for each over and back to I/Q after it.
- **Cito: messages, pictures and small files in short bursts of sound** *(new in 4.27)*: press **CITO**, next to FREEDV. See [Cito](#cito) below.
  A received text, picture or file is shown as correct only when its checksum is right. *Sent from a QMX+ on a dummy load to a small receiver beside it; not yet
  tried over a distance – reports are welcome!*
- **The radio's sound card is found again** *(new in 4.27)*: if Windows has given it a new number, FreeDV, RTTY, Winlink and Cito now find it by its
  name. Before, they stopped with "the device … is not found". **CONNECT** now has a button **DISCONNECT** (it was called "Release port").
- **SSB: one window for listening and talking** *(new in 4.25)*: press **SSB**, next to CW. See [SSB](#ssb) below.
  - **Filter width** 1.8 to 3.0 kHz, or your own low and high cut, with steep edges. The WIDTH knob, NAR, IF SHIFT and the shaded
    part of the scope follow. Before, WIDTH and NAR used a filter made for Morse in SSB too.
  - **Noise reduction, auto notch, pulse blanker and AGC** together. With a QMX / QMX+ in I/Q mode there is also a filter against
    the noise of **LED lamps, dimmers and power supplies**, and a better pulse blanker, both from
    [Radio Room](https://github.com/Sparks72/QMX-Radio-Room).
  - **Microphone on the PC**: choose it, see its level, talk. It is now connected by itself at every start; before, it stayed
    silent until *Use these devices* was pressed again.
  - *Tested with simulated radios and test tones, not yet on the air – reports are welcome!*
- **Break-in in CW** *(new in 4.23)*: with the QMX in I/Q mode you hear the band between your own
  dots and dashes. Before, your own transmitter pushed the receiver's gain down, and it needed about a
  second to come back after every dot. The relay sound (a thump at every change to receive) is
  gone in CW. The very first dot may still be heard. *Measured with the keying of a real QMX
  operator, tested with a simulated QMX – reports from the air are welcome!*
- **No more clicks, and a sidetone** *(new in 4.24)*: a user's recording showed a loud click at the start of every own dot and
  dash in 4.23. It came from this program, not from the radio, and is gone. If you miss your own Morse in the PC
  loudspeaker, switch on **SETTINGS → CW → Sidetone from the PC while I send**; it has its own volume. Both work in I/Q mode.
  The sidetone comes a little late, because the sound travels over USB first. If you send by hand, use the headphones of the radio.
- **The CW panel in its own window** *(new in 4.23)*: press **OWN WINDOW** in the panel and drag it
  to a second monitor. **BACK TO THE CONSOLE** brings it back. Chrome may ask once to allow
  pop-up windows. ESC stops the transmitter there too.
- **The S-meter shows the power while you transmit** *(new in 4.23)*, and the S-meter again on
  receive. If you have chosen another reading with **METER**, such as SWR, it stays.
- **A high-resolution meter** *(new in 4.17)*: click the meter for a display in dB and dBm, with peak and
  the last 20 seconds. **ENTER FREQ** in the display opens the number pad.
- **TALK** *(new in 4.19)*: press it (or the T key), wait for "Speak now" and say the command. The
  receiver is quiet while you speak. Commands are confirmed by voice; **SPEAK** switches that off.
- **ASK AI** *(new in 4.16, only when run from your own PC)*: "what is this signal?". See
  [ASK AI](#ask-ai) below.
- **A new CW reader** *(new in 4.15)*: press **CW** and the text appears. It follows the speed by
  itself, stays quiet on noise, and is not disturbed by a strong station a few hundred hertz
  away. Its rules for dots, dashes and gaps are those of the flow chart in N. Kyriazis, "Morse
  decoding", *Wireless World*, February 1981, as in
  [morse1981](https://github.com/Sparks72/morse1981). Earlier versions gave it the wrong sound
  in the QMX's I/Q mode. You can also try it without a radio signal: choose a microphone under
  **AUDIO** and play Morse to it. *Tested with simulated signals and with real Morse through a
  microphone up to about 37 wpm – reports from the air are welcome!* *Since 4.23* it shows the speed only of letters it has
  really read, no longer a speed made up from noise.
- **The version** always stands beside the name on the front panel *(new in 4.8)*.
- **DUAL RX** *(new in 4.7)*: hear both VFOs at once on the QMX / QMX+ – the main one in the
  left ear, the other in the right. Right-click a signal on the scope to put the second VFO
  there. Both must lie within the 48 kHz the radio sends in I/Q mode. Ears and volume:
  SETTINGS → Audio (advanced).
- **TUNE on the QMX / QMX+** *(new in 4.7)*: a CW carrier for 10 seconds at most, with SWR and
  power in the display. It needs **TX ENABLE**; TUNE, STOP or ESC ends it. It uses the radio's
  key-down command (KD), which older firmware does not have – the program then says so. The
  program's own SWR cut-off is off while you tune, so keep the radio's SWR protection on.
- **The dial always stays in the scope** *(new in 4.7)*, at every zoom in I/Q mode, with a yellow
  line and triangle; the second VFO has a magenta one. *Since 4.15*, with the centre setting off
  (SETTINGS → Spectrum), the band stands still and the triangle moves to the signal; zoom in
  once or twice for plenty of room.
- **RTTY tuning cross and scrolling text in the main display** *(new in 4.6)*: press **RTTY**
  and the two crossed ellipses of the old terminal units appear beside the frequency, with an
  arrow that says which way to turn and how far. Click the cross and the radio goes onto the
  station (up to about 150 Hz off); the decoded text runs below the waterfall. Press **RTTY**
  again, or click the text, for the window with transmitter and macros. *Tested with simulated
  signals – reports from the air are welcome!*
- **Quick tune on the QMX / QMX+** *(new in 4.4)*: in CW turn **KEY SPEED** down to 0 and the
  key works as a straight key – hold it down for a carrier to tune with. Turn the speed up
  again and the keyer is back. The radio's own key makes this carrier, so **TX ENABLE**
  does not block it.
- **No more stalling settings pages** with dictation programs and other browser
  extensions that read the page.

[![Winlink over ARDOP: choosing a gateway](winlink.jpg)](winlink.jpg)

**Used version 3 before?** Version 4 takes over your settings the first time it starts and
then keeps its own. The earlier 3D panel (3.29) is still here:
[classic 3D panel](https://sparks72.github.io/HF-9000PH/classic.html) ·
[50-second video of it](https://sparks72.github.io/HF-9000PH/video-classic.html).

## What it is

The HF-9000PH turns your PC screen into the front panel of a full-size HF transceiver
and really controls your radio over its USB (CAT) connection: frequency, mode, band,
filters, RF gain, split, RIT and more, both ways – turn the radio's knob and the
panel follows. Receive audio, the band scope and the waterfall come through the
radio's USB sound card. It is a single web page: nothing to install. Your settings,
memories, logbook and mail stay in your browser.

Designed by DJ0CU.

## What you need

- **Chrome or Edge** on a PC (tested on Windows 11). Other browsers cannot reach
  serial ports or choose sound devices.
- A radio with a USB CAT connection. Tested on the air with a **QRP Labs QMX+**.

## Getting started

1. Open the link above. Click anywhere once so the browser allows sound.
2. Press **SETTINGS → Radio & operator** and choose your radio model; enter **your own**
   callsign and locator. (Click a box to type in it.)
3. Press **CONNECT** and choose your radio's port. The panel shows the radio's
   frequency and mode, and the dial tunes the radio.
4. **SETTINGS → Sound**: choose the radio's USB sound card for receive, and your PC
   loudspeakers for listening. The waterfall and scope start straight away.
5. **TX ENABLE**, then **PTT**, transmits. The first time, it asks you to confirm your
   callsign. **STOP** (or Esc) ends any transmission
   at once.

### SSB

SSB is the mode buttons **LSB** (160, 80, 40 m) and **USB** (60 m and above 10 MHz). Press **SSB** for everything that belongs to it.

- **Microphone on the radio:** use it and its PTT as always. Nothing to set in the program.
- **Microphone on the PC:** press **MICROPHONE ON THE PC** and choose it. When the window says *Ready*, press **TX ENABLE**, then
  **PTT** to talk and again to listen. Nothing goes to the radio while you receive.
  - **QMX / QMX+:** in the radio's menu, SSB → Input must be *Auto* or *USB*. Use LSB or USB, not USB-D.
  - **Icom, Yaesu and others:** most take the sound of the PC only in the data modes: choose USB-D or LSB-D, and set the radio's
    data-mode input to USB (IC-7300: *DATA MOD = USB*).
  - Try it on a dummy load with low power first.

The QDX cannot transmit speech; it is for digital modes only.

### FreeDV

[![A FreeDV V2 over with the callsign in the display](freedv.jpg)](freedv.jpg)

*An over in V2, with the callsign in the display (simulated radio).*

FreeDV 3.0 (22 December 2026) changed its signal from RADE V1 to **RADE V2**. The two cannot hear each other. The HF-9000PH 4.28 has both; older versions have V1 only.

1. Press **FREEDV**. The program listens and plays the decoded speech on the PC loudspeakers. A QMX / QMX+ is set to take its sound from the PC; it gets its old setting
   back when you choose another mode.
2. The band buttons now go to the usual FreeDV frequencies, for example 3.622, 7.174 and 14.236 MHz. V2 is upper sideband on every band.
3. To talk: **TX ENABLE**, then **PTT**, speak into the PC microphone, **PTT** again.

- V2 must be tuned to within 30 Hz. If a station is a little beside that, the display says **TUNE UP** or **TUNE DOWN**. A click on the middle of a signal on the scope is usually exact.
- Your callsign goes out with your speech (V2), and the display shows the callsign of the other station. You can switch yours off.
- **V1** is for stations that still have FreeDV 2.x: SETTINGS → FreeDV. Below 10 MHz (not on 60 m) it is lower sideband, and the dial moves by 3 kHz.
- Start on a dummy load with low drive. The average power is about half of the peak power all the time you transmit.

Compatible with [FreeDV](https://freedv.org), not made by the FreeDV project. The engine is its free [rade_c](https://github.com/freedv/rade_c) 2.0.0, built for the browser.

### Cito

[![The Cito window: a picture has arrived](cito.jpg)](cito.jpg)

*A test picture, received out of the I/Q band (simulated radio).*

[Cito](https://github.com/Sparks72/Cito) is a way to send a message, a picture or a small file by SSB, made by DJ0CU. The other station needs the HF-9000PH 4.27
or the free [Cito page](https://sparks72.github.io/Cito/) 0.26 or later; older versions cannot read the two ONE TONE speeds.

1. Press **CITO**. The radio goes to upper sideband, or to its data mode if it has one, and the program listens. A QMX / QMX+ is set to take its sound from the PC; it gets
   its old setting back when you choose another mode.
2. To tune, click the **middle** of a Cito signal on the scope. It is 2400 Hz wide. Up to 300 Hz beside it is good enough.
3. To send, write a text or choose a picture, choose a speed, then **TX ENABLE** and **SEND**.

- Start on a dummy load. The fast speeds need a clean signal: keep **Drive to the radio** low enough that the radio shows little or no ALC.
- SEND, STOP, PTT, ESC or TX ENABLE off end a transmission at once.
- **AUTOMATIC R** lets two stations repeat missing blocks by themselves. It is off at every start. Keep to the rules for automatic transmissions in your country.
- If a picture would take longer than the transmit time limit (SETTINGS → Transmit protection), the program says so before it sends.
- Closing the window only hides it; Cito goes on listening. Another mode ends it.
- The QDX can receive Cito but not send it.

Large, simple controls throughout: every knob also turns with the mouse wheel. Click a
frequency digit to tune in that step; **ENT** opens a number pad.

## What has been tested, and what hasn't

| Part | Status |
|---|---|
| **The new version 4 front panel** | running with a QMX+ at the designer's station; every control tested with simulated radios – **new, please report anything odd** |
| **Winlink over ARDOP** (the radio's USB sound, no extra modem) | **new in 4.3, experimental** – complete mail exchanges with a simulated gateway; keying tested with a simulated QMX+, IC-7300 and FT-710; **not yet on the air**; mail waits for Winlink's registration, see above |
| QMX / QMX+: CAT both ways, bands, modes, filters, RIT | tested on the air (QMX+) |
| QMX split (SP1 / SP0) | a user reports that it seems to work |
| **CW reader** | **new in 4.15** – tested with simulated signals and real Morse through a microphone; not yet on the air – **reports welcome** |
| QMX / QMX+ I/Q mode: band scope, waterfall, receiver in the PC | tested on the air (QMX+) |
| **CW break-in** | **4.23**, used on the air by a user; its clicks were removed in **4.24** – tested with his keying and a simulated QMX+ – **reports welcome** |
| **Power on the meter, CW panel in its own window** | **new in 4.23** – tested with a simulated QMX+ – **reports welcome** |
| **SSB window**: filter, noise filters, PC microphone | **new in 4.25** – tested with simulated radios and test tones; not yet on the air – **reports welcome** |
| **Cito** | **new in 4.27** – message and picture sent from a QMX+ (dummy load) to a receiver beside it; other radios with simulated ones only; not yet over a distance – **reports welcome** |
| **Sidetone from the PC** | **new in 4.24** – tested with a simulated QMX+; not yet on the air – **reports welcome** |
| **DUAL RX and TUNE** (QMX / QMX+) | **new in 4.7** – tested with a simulated QMX only; **reports welcome** |
| Receive audio to the PC loudspeakers, scope, waterfall | tested on the air |
| IC-7300, FT-710, generic Icom / Yaesu / Kenwood | **written from the manuals, never tried on a real radio** |
| **FreeDV** digital voice, V2 and V1 | **V2 new in 4.28** – reads FreeDV 3.0's own recording and reaches the same figure in FreeDV's quality check; simulated radios only, not yet on the air – **reports welcome** |
| **Pactor 1–4 and Winlink** through an SCS PTC (host mode) | **experimental** – a user connected to a real Winlink gateway in Pactor (4.9, with the channel set by hand; automatic since 4.10); mail waits for Winlink's registration, see above – **reports welcome** |
| **Elecraft K3 / K3S** | **works on a user's K3** (frequency and DATA A over RS-232); the rest from the manual, tested with a simulated K3 |
| Radio control through the SCS modem | **new** – tested with a simulated modem only – **reports welcome** |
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

- Full CAT control from one front panel: main dial with steps from 1 Hz, band and
  mode buttons, filters, AGC, NB / NR / notch, RIT / XIT, split, A=B, A↔B, memories,
  band stack, and a logbook.
- Fourteen knobs with their values underneath: AF, RF gain, squelch, RF power, MIC, key
  speed, pitch, RIT / XIT, IF shift, width, notch, NR, monitor and MULTI (the other VFO).
- Band scope and waterfall with automatic levels (Ctrl + mouse wheel moves the noise
  floor), peak markers, click to tune.
- Frequency digits in three styles: normal, seven-segment LCD or dot matrix.
- **QMX I/Q mode**: the QMX sends I/Q and the PC is the receiver, with a ±24 kHz band
  view.
- **FREEDV** as a mode button: the panel's dial, PTT and transmit protection drive
  FreeDV's digital voice, V2 and V1 (experimental).
- **WINLINK over ARDOP**: the ardopcf modem runs in the page and uses the connected radio's
  USB sound card and CAT. Load the current gateway list from winlink.org (CSV file); a click
  tunes the radio, **Check mail** does the rest. It transmits only in a connection you have
  started, through the same protection as every other mode. ARDOP gateways only, not VARA.
  Try it on a dummy load first and set the drive under *Winlink settings* so that the radio
  shows little or no ALC.
- **WINLINK over PACTOR**: an SCS PTC on its own USB port in host mode – Pactor terminal
  (connect, robust connect, long path) and a Winlink mail client with inbox, outbox,
  attachments and a gateway list that tunes the radio (experimental).
- **RTTY** (the RTTY mode button): a complete RTTY station – tuning cross and text in the
  main display, transmitter and macros in its own window (press RTTY again) – with the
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
  radio's own paddle), so you never hear the transmitter's noise on the USB audio. In CW with I/Q only your own dots
  and dashes are muted, not the gaps between them.
- I/Q panorama (QMX / QMX+): the QMX's own oscillator hump in the middle of its band
  (12 kHz below the dial) is hidden, and the tuned frequency can be kept in the centre
  (SETTINGS → Spectrum).
- The display lists every mode the connected radio has, plus the modes the PC adds
  (RTTY, FREEDV, CITO) – the current one lit; one click on a mode changes to it.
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

**Which version am I running?** The front panel shows the version beside the name; the loading screen shows it
together with when it was built (for example *VERSION 4.29 BETA*), and so does
the SETTINGS title bar. Every new build gets a new number.

## ASK AI
This part works only when the HF-9000PH runs from your own PC (see above) and you have **your own**
Google Gemini key. On the web page it does not appear, and everything else works without it.
1. Write your key into a text file named `.env`, in the folder of `HF9000PH_Server.js`:
   `GEMINI_API_KEY=your key`
2. Start **Start_HF9000PH.bat**. The black window says *ASK AI is ready*, and the key **ASK AI**
   appears beside the dial.

Each press sends a few seconds of the received sound, a picture of it, the frequency, the mode and some
measurements to Google. With ASK AI ready, a spoken command that the program does not understand is sent
there as text, together with the settings of the radio. Nothing is sent otherwise. Google may charge for the use of your key. The key stays in the small
local server; it is never given to the page. **Never upload your `.env` file or give it to anybody.**
The answers can be wrong. The AI cannot transmit, tune the antenna or switch VOX.
## Source

The page is built from the modules in [`source/`](source) with esbuild
(`python3 build.py flat` for version 4, `python3 build.py` for the 3D panel); [`source/tests`](source/tests) holds the regression tests and
the simulated radios, PTC and Winlink gateway they use.

## Licence

MIT – see [LICENSE](LICENSE). Components by others (three.js, the FreeDV engine, the ardopcf modem,
the Winlink engine after wl2k-go, the Roboto, Inter and Fira Sans fonts) are listed with their
licences in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

73, Paul DJ0CU / G4ADF
