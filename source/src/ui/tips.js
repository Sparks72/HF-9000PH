/* ==========================================================================
   HOVER TIPS – what every knob, slider, button, lamp and display area does.
   tipFor() returns { title, help }: the title line shows the control's name
   and its present value or state; the help line says what it does.
   ========================================================================== */
import { BANDS, bandOf } from '../radio/common.js';
import { METER_FNS } from './meter.js';

const KNOB_NAMES = {
  af: 'AF', rf: 'RF GAIN', sql: 'SQUELCH', pwr: 'RF POWER', mic: 'MIC GAIN', monLevel: 'MONITOR LEVEL',
  width: 'FILTER WIDTH', ifShift: 'IF SHIFT', nrLevel: 'NR LEVEL', notchFreq: 'NOTCH FREQUENCY', cwPitch: 'CW PITCH', cwSpeed: 'KEYER SPEED',
};
// where a knob works when the computer does it, not the radio
const LOCAL_TAG = { af: 'PC LOUDSPEAKERS', mic: 'PC MICROPHONE', monLevel: 'PC MONITOR', cwPitch: 'IN THE PC', cwSpeed: 'PC KEYER' };

const KNOB_HELP = {
  af: local => local ? 'Loudness of the radio\'s sound through the PC loudspeakers. Half way is the radio\'s own level; further right adds up to 30 dB for weak signals.' : 'Loudness of the radio\'s own loudspeaker or headphones.',
  rf: () => 'Receiver gain. Turn it down when very strong signals overload the receiver.',
  sql: () => 'Silences the sound until a signal is stronger than this. Fully left: always open.',
  pwr: () => 'Transmit power.',
  mic: local => local ? 'Level of the PC microphone when you transmit through the PC sound card.' : 'Microphone gain in the radio.',
  monLevel: local => local ? 'How loud you hear yourself while transmitting. The MONI button switches it on.' : 'How loud the radio lets you hear yourself while transmitting. The MONI button switches it on.',
  width: () => 'Receive filter width. Narrower cuts interference: about 500 Hz for CW, 2400–2700 Hz for SSB.',
  ifShift: () => 'Moves the receive filter up or down to get away from a signal next to the one you want.',
  nrLevel: local => local ? 'Strength of the PC\'s noise reduction and noise blanker. Switch them on with NR and NB.' : 'Strength of the radio\'s noise reduction. Switch it on with NR.',
  notchFreq: () => 'The tone the manual notch removes. Switch the notch on with M.NOTCH.',
  cwPitch: () => 'Your CW tone. The CW filter is centred on it.',
  cwSpeed: (local, A) => local ? 'Morse speed for text sent from the CW window.' : 'Speed of the radio\'s CW keyer, also used for text sent from the CW window.' + (A && A.radio.profile.caps.straight0 ? ' Turned down to 0 the key works as a straight key: hold it down for a carrier to tune with.' : ''),
};

const MODE_HELP = {
  LSB: 'Lower sideband voice – usual below 10 MHz.', USB: 'Upper sideband voice – usual on 20 m and above.',
  CW: 'Morse code.', 'CW-R': 'Morse code received from the other side – helps to get away from interference.',
  AM: 'Amplitude modulation.', FM: 'Frequency modulation.',
  DATA: 'The radio\'s data mode for sound-card modes.', 'USB-D': 'Upper sideband for data: FT8, WSPR, Winlink and other sound-card modes.',
  'LSB-D': 'Lower sideband for data.', RTTY: 'RTTY station in the PC: opens the RTTY window – decoders, macros and AFSK transmit through the radio\'s USB sound card (the radio goes to USB-D / DATA). Choose another mode to leave it.',
  CITO: 'Messages, pictures and files in short bursts of sound, in their own window. Click the middle of a signal on the band scope. Sending needs TX ENABLE. Choose another mode to leave it.',
  RADE: 'FreeDV digital voice (RADE V2, as in FreeDV 3.0), decoded and sent by this computer through the radio\'s sound card. Version and drive: SETTINGS, FreeDV.',
};

const onOff = b => b ? 'ON' : 'OFF';
const stepTxt = v => v >= 1000 ? v / 1000 + ' kHz' : v + ' Hz';
const mhz = f => (f / 1e6).toFixed(6).replace(/(\d+)\.(\d{3})(\d{3})/, '$1.$2.$3');

/** The name-and-value line for a knob or slider, used both on hover and while turning. */
export function knobLine(A, id, v) {
  const d = A.knobDef(id); if (!d) return '';
  const route = A.ctlRoute(id), name = KNOB_NAMES[id] || id.toUpperCase();
  if (route === 'none') return name + '  ·  not available on this radio';
  const val = route === 'local' && d.localTxt ? d.localTxt(v) : name + '  ' + d.fmt(v);
  return val + '  ·  ' + (route === 'local' ? (d.localTag || LOCAL_TAG[id] || 'COMPUTER DSP') : id === 'af' ? 'RADIO VOLUME' : 'IN THE RADIO');
}

export function tipFor(A, ctl, extra = {}) {
  const r = A.radio, st = r.state, s = A.settings, rn = r.profile.name, id = ctl.id;
  if (ctl.type === 'knob') {
    if (id === 'vfo') {
      const locked = st.lock || A.local.lock;
      return { title: 'MAIN DIAL  ·  ' + (locked ? 'LOCKED' : 'STEP ' + stepTxt(s.get('step'))),
        help: locked ? 'The dial is locked. Press LOCK to free it.' : 'Tunes the receiver. Drag round or up and down, or use the mouse wheel or the arrow keys. Turn fast and it speeds up. STEP sets the step.' };
    }
    if (id === 'ritKnob') {
      if (!r.supports('rit') && !r.supports('xit')) return { title: 'RIT / XIT', help: 'The ' + rn + ' has no RIT or XIT over CAT.' };
      const on = st.rit || st.xit, off = (st.ritOffset > 0 ? '+' : '') + st.ritOffset + ' Hz';
      return { title: on ? (st.xit && !st.rit ? 'XIT ' : 'RIT ') + off : 'RIT / XIT  ·  OFF',
        help: on ? 'Moves your ' + (st.xit && !st.rit ? 'transmit' : 'receive') + ' frequency by 10 Hz a click, without moving the dial.' : 'Switch on RIT (receive) or XIT (transmit) first, then this knob sets the offset in 10 Hz clicks.' };
    }
    if (id === 'multi') {
      const other = st.vfo === 'A' ? 'B' : 'A';
      return { title: 'MULTI  ·  VFO ' + other + ' ' + mhz(other === 'B' ? st.freqB : st.freqA),
        help: 'Tunes the other VFO (VFO ' + other + ') by one step a click – handy to set the transmit frequency for SPLIT.' };
    }
    const d = A.knobDef(id); if (!d) return null;
    const route = A.ctlRoute(id);
    const title = knobLine(A, id, A.knobVals[id] ?? d.get());
    const help = route === 'none' ? 'The ' + rn + ' ' + A.unsupportedReason(id) + '.' : (KNOB_HELP[id] ? KNOB_HELP[id](route === 'local', A) : '') + (route === 'local' && !['af', 'mic', 'monLevel', 'cwSpeed', 'cwPitch'].includes(id) && A.audio.source === 'none' ? ' Works once the radio\'s sound comes into the PC (AUDIO button).' : '');
    return { title, help };
  }
  if (ctl.type === 'button') return buttonTip(A, id);
  if (ctl.type === 'meter') {
    const fn = METER_FNS.find(f => f.id === s.get('meterFn'));
    return { title: 'METER  ·  ' + (fn ? fn.label : ''), help: 'Click: needle or HI-RES display with dB, dBm, peak and the last 20 seconds. The METER key changes the function (S-meter, power, SWR …).' };
  }
  if (ctl.type === 'led') return LED_TIPS[id] ? LED_TIPS[id](A) : null;
  if (ctl.type === 'tft') {
    if (extra.zone === 'scope') return { title: 'BAND SCOPE', help: 'Click a signal to tune to it: in SSB it is then heard at about 1 kHz. Mouse wheel: zoom. Shift + wheel: move sideways. Ctrl + wheel: raise or lower the noise floor.' };
    if (extra.zone === 'keypad') return { title: 'KEYPAD', help: 'Type a frequency. To change one digit instead, rest the pointer on it and use the arrow keys or the mouse wheel.' };
  }
  return null;
}

const LED_TIPS = {
  cat: A => ({ title: 'CAT LAMP  ·  ' + (A.radio.connected ? (A.radio.status === 'CONNECTED' ? 'CONNECTED' : 'NOT ANSWERING') : 'OFF'), help: 'Green: the radio is connected and answering. Amber: connected but the radio is not answering. Dark: no radio.' }),
  rxaudio: A => ({ title: 'RX AUDIO LAMP  ·  ' + onOff(A.audio.source !== 'none'), help: 'Lit when the radio\'s sound comes into the PC – needed for the band scope, the PC filters and FreeDV.' }),
  armed: A => ({ title: 'TX EN LAMP  ·  ' + onOff(A.tx.armed), help: 'Lit when transmitting is allowed (TX ENABLE).' }),
  rx: () => ({ title: 'RX LAMP', help: 'Lit while receiving.' }),
  tx: () => ({ title: 'TX LAMP', help: 'Lit while transmitting.' }),
};

function buttonTip(A, id) {
  const r = A.radio, st = r.state, s = A.settings, L = A.local, rn = r.profile.name;
  const notHere = what => ({ title: what, help: 'The ' + rn + ' ' + A.unsupportedReason(id) + '.' });
  if (id.startsWith('band:')) {
    const b = BANDS.find(x => x.id === id.slice(5)), here = bandOf(r.freq);
    if (!r.bandOk(b.id)) return { title: b.label + ' BAND', help: b.label + ' is not set up for this radio. Choose its bands in Settings → Radio.' };
    return { title: b.label + ' BAND' + (here && here.id === b.id ? '  ·  HERE' : ''), help: 'Goes to the ' + b.label + ' band where you left it. Press again for the band\'s 2nd and 3rd stored frequency (band stack).' };
  }
  if (id.startsWith('mode:')) {
    const m = id.slice(5), ok = m === 'RADE' ? r.modeOk('USB') : m === 'CITO' ? A.buttonState(id).enabled : r.modeOk(m), on = m === 'RADE' ? A.rade.active : m === 'CITO' ? A.cito.active : !A.rade.active && !A.cito.active && st.mode === m;
    return { title: m + (on ? '  ·  ON' : ''), help: ok ? MODE_HELP[m] : m + ' is not available on the ' + rn + '.' };
  }
  const route = A.ctlRoute(id), pc = route === 'local' ? ' (done in the PC)' : '';
  const tog = (name, help, isOn) => route === 'none' ? notHere(name) : { title: name + '  ·  ' + onOff(isOn) + pc, help };
  const isOn = k => route === 'radio' ? !!st[k] : !!L[k];
  switch (id) {
    case 'att': return tog('ATT  –  ATTENUATOR', 'Cuts strong signals so they do not overload the receiver.', isOn('att'));
    case 'pre': return tog('PRE  –  PREAMPLIFIER', 'Extra receive gain for weak signals on the higher bands.', isOn('pre'));
    case 'agcF': case 'agcM': case 'agcS': {
      const k = id.slice(3), nm = 'AGC ' + { F: 'FAST', M: 'MEDIUM', S: 'SLOW' }[k], on = route === 'radio' ? st.agc === k : L.agc === k;
      return tog(nm, 'Automatic gain control: evens out loud and quiet signals. Fast for CW, slow for SSB.' + (route === 'local' ? ' Press again to switch it off.' : ''), on);
    }
    case 'nb': return tog('NB  –  NOISE BLANKER', 'Removes short clicks and pulses, such as ignition noise.' + (route === 'local' ? ' Strength: NR knob.' : ''), isOn('nb'));
    case 'nr': return tog('NR  –  NOISE REDUCTION', 'Reduces steady hiss. Strength: NR knob.', isOn('nr'));
    case 'anf': return tog('A.NOTCH  –  AUTOMATIC NOTCH', 'Finds and removes steady tones (carriers) by itself.', isOn('anf'));
    case 'notch': return { title: 'M.NOTCH  –  MANUAL NOTCH  ·  ' + onOff(route === 'radio' ? st.notch : L.notch) + (route === 'radio' ? '' : ' (done in the PC)'), help: 'Removes one tone. Set the tone with the NOTCH slider.' };
    case 'vox': return tog('VOX', 'Voice-operated transmit: your voice keys the transmitter.', isOn('vox'));
    case 'bkin': return tog('BK-IN  –  BREAK-IN', 'CW: the radio transmits as soon as you key, and listens between your characters.', isOn('bkin'));
    case 'keyer': return tog('KEYER', 'Switches the radio\'s automatic CW keyer for a paddle.', isOn('keyer'));
    case 'tuner': if (A.radio.profile.caps.tuneKey) return { title: 'TUNE  –  CARRIER FOR 10 SECONDS', help: 'A steady CW carrier for adjusting the antenna. The display shows the SWR. Press again, STOP or ESC to end it. Needs TX ENABLE.' };
      return tog('TUNER', 'Switches the radio\'s antenna tuner in or out.', isOn('tuner'));
    case 'moni': return tog('MONI  –  MONITOR', 'Lets you hear yourself while transmitting. Level: MONI slider.', isOn('moni'));
    case 'mute': return { title: 'MUTE  ·  ' + onOff(L.mute), help: 'Silences the radio\'s sound in the PC loudspeakers. The radio\'s own loudspeaker is not affected.' };
    case 'lock': return { title: 'LOCK  ·  ' + onOff(st.lock || L.lock), help: 'Locks the main dial so the frequency cannot be moved by accident.' + (route === 'radio' ? ' Also locks the radio\'s own dial.' : '') };
    case 'vfoAB': return { title: 'A / B  ·  VFO ' + st.vfo, help: 'Switches between VFO A and VFO B.' };
    case 'aeqb': return r.supports(id) ? { title: 'A = B', help: 'Copies the frequency of VFO ' + st.vfo + ' to VFO ' + (st.vfo === 'A' ? 'B' : 'A') + '.' } : notHere('A = B');
    case 'swap': return r.supports(id) ? { title: 'A ↔ B', help: 'Exchanges the frequencies of VFO A and VFO B.' } : notHere('A ↔ B');
    case 'split': return r.supports(id) ? { title: 'SPLIT  ·  ' + onOff(st.split), help: 'Receive on VFO A, transmit on VFO B. Set B with A = B and the MULTI knob.' } : notHere('SPLIT');
    case 'rit': return r.supports(id) ? { title: 'RIT  ·  ' + onOff(st.rit), help: 'Receive incremental tuning: moves only your receive frequency. Set the offset with the RIT / XIT knob.' } : notHere('RIT');
    case 'xit': return r.supports(id) ? { title: 'XIT  ·  ' + onOff(st.xit), help: 'Transmit incremental tuning: moves only your transmit frequency. Set the offset with the RIT / XIT knob.' } : notHere('XIT');
    case 'step': return { title: 'STEP  ·  ' + stepTxt(s.get('step')), help: 'Chooses how far one click of the main dial moves the frequency. The S key does the same.' };
    case 'tips': return { title: 'HELP TIPS  ·  ' + (A.settings.get('helpTips') === false ? 'OFF' : 'ON'), help: 'These help tips over the knobs and buttons. Press to switch them off or on again (also in SETTINGS → Display).' };
    case 'voice': { const v = A.voice || {}; return { title: 'VOICE  ·  ' + (v.on ? 'LISTENING' : 'OFF'), help: v.on ? 'Say "Radio" and a command, for example "Radio, forty metres" or "Radio, upper sideband". "Stop" always works. If the box is hidden, press VOICE (or V) to show it again; otherwise it stops listening.' : 'Control the radio by voice through the PC microphone. Say "Radio" and a command. Recognition runs on this PC in Chrome. Key: V' }; }
    case 'clicks': return { title: 'CLICKS  ·  ' + onOff(s.get('encoderClicks')), help: 'Switches the main dial\'s click sound on or off.' };
    case 'keypad': return { title: 'FREQ  –  ENTER A FREQUENCY', help: 'Opens the keypad to type a frequency. The KEYPAD button in the display does the same.' };
    case 'mrcl': return { title: 'M.RCL  –  MEMORIES', help: 'Opens the memory list: click a memory to go to it.' };
    case 'mwr': return { title: 'M.WR  –  STORE', help: 'Stores this frequency and mode in the next free memory.' };
    case 'bstk': return { title: 'B.STACK  –  BAND STACK', help: 'Next of the three stored frequencies on this band.' };
    case 'cw': return { title: 'CW', help: 'Opens the CW window: type text and send it as Morse, with memories on F1 – F8.' };
    case 'pactor': return { title: 'WINLINK  ·  ' + (A.win.pactor && A.win.pactor.active ? 'PTC CONNECTED' : A.ardop ? 'ARDOP RUNNING' : 'OFF'), help: 'Opens the Winlink mail window: over USB with the connected radio (ARDOP), or with an SCS PTC (Pactor).' };
    case 'log': return { title: 'LOG', help: 'Opens the logbook. Ctrl + L does the same.' };
    case 'audio': return { title: 'AUDIO  ·  ' + (A.audio.source !== 'none' ? 'SOUND CONNECTED' : 'NO SOUND'), help: 'Chooses the sound card: the radio\'s sound into the PC, and the PC\'s sound to the radio for transmitting.' };
    case 'meter': { const fn = METER_FNS.find(f => f.id === s.get('meterFn')); return { title: 'METER  ·  ' + (fn ? fn.label : ''), help: 'Switches the meter to the next function: S-meter, power, SWR … On S-METER it shows the power by itself while you transmit.' }; }
    case 'scope': return { title: 'SCOPE', help: 'Band scope and waterfall settings: colours, noise floor, zoom, waterfall speed.' };
    case 'menu': return { title: 'MENU', help: 'Opens all settings.' };
    case 'full': return { title: 'SETTINGS', help: 'Opens all settings: radio, sound, display, transmit protection, Pactor.' };
    case 'txen': return { title: 'TX ENABLE  ·  ' + (A.tx.armed ? 'TRANSMIT ALLOWED' : 'TRANSMIT BLOCKED'), help: r.connected ? (A.tx.armed ? 'Press to block transmitting again.' : 'Allows transmitting. You are asked to confirm first.') : 'Connect a radio first (CONNECT).' };
    case 'stop': return { title: 'STOP  –  EMERGENCY', help: 'Back to receive at once and stops any CW being sent. The Esc key does the same.' };
    case 'cat': return { title: 'CONNECT  ·  ' + (r.connected ? rn + ' CONNECTED' : 'NO RADIO'), help: 'Choose your radio and its COM port, and connect or disconnect it.' };
    case 'power': return { title: 'POWER  ·  ' + onOff(A.powered), help: 'Switches this console on or off. The radio itself stays on.' };
    case 'ptt': {
      const hold = (s.get('pttMode') || 'toggle') === 'hold', ph = A.tx.phase;
      if (A.rade.active) return { title: 'PTT  ·  FREEDV ' + (A.rade.tx.on ? 'TRANSMITTING' : 'RECEIVING'), help: (hold ? 'Hold down to send a FreeDV over; let go to receive.' : 'Click to start a FreeDV over, click again to end it.') + (A.tx.armed ? '' : ' Press TX ENABLE first.') };
      return { title: 'PTT  ·  ' + (ph === 'rx' ? 'RECEIVE' : 'TRANSMIT'), help: (hold ? 'Hold down to transmit; let go to receive.' : 'Click to transmit, click again to receive.') + (A.tx.armed ? '' : ' Press TX ENABLE first.') + (s.get('spaceIsPtt') ? ' The space bar works too.' : '') };
    }
  }
  return null;
}
