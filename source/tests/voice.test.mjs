import { parseCommand as p, findCommand as f, readNumber, normalise, AI_LIST, aiMay } from '../src/voice/commands.js';
let pass = 0, fail = 0;
const eq = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else { fail++; console.log('FAIL', name, '\n  got ', g, '\n  want', w); } };
const C = [
  ['forty metres', { type: 'band', band: '40' }], ['40 meters', { type: 'band', band: '40' }], ['the twenty metre band', { type: 'band', band: '20' }],
  ['one sixty metres', { type: 'band', band: '160' }], ['six metres', { type: 'band', band: '6' }], ['band eighty', { type: 'band', band: '80' }],
  ['seven oh seven four', { type: 'freq', hz: 7074000 }], ['7.074', { type: 'freq', hz: 7074000 }], ['7074', { type: 'freq', hz: 7074000 }],
  ['fourteen two three zero', { type: 'freq', hz: 14230000 }], ['fourteen point two three', { type: 'freq', hz: 14230000 }],
  ['frequency 3573', { type: 'freq', hz: 3573000 }], ['go to 14.074 megahertz', { type: 'freq', hz: 14074000 }], ['14,230', { type: 'freq', hz: 14230000 }],
  ['seven thousand seventy four', { type: 'freq', hz: 7074000 }], ['ten one three six', { type: 'freq', hz: 10136000 }], ['three point five seven three', { type: 'freq', hz: 3573000 }],
  ['upper sideband', { type: 'mode', mode: 'USB' }], ['lower side band', { type: 'mode', mode: 'LSB' }], ['CW', { type: 'mode', mode: 'CW' }], ['morse', { type: 'mode', mode: 'CW' }],
  ['data', { type: 'mode', mode: 'USB-D' }], ['FT8', { type: 'mode', mode: 'USB-D' }], ['AM', { type: 'mode', mode: 'AM' }], ['FM', { type: 'mode', mode: 'FM' }], ['RADE', { type: 'mode', mode: 'RADE' }],
  ['up', { type: 'tune', steps: 1 }], ['down', { type: 'tune', steps: -1 }], ['up five hundred', { type: 'tune', hz: 500 }], ['down one k', { type: 'tune', hz: -1000 }],
  ['up two kilohertz', { type: 'tune', hz: 2000 }], ['up 2', { type: 'tune', hz: 2000 }], ['down 100 hertz', { type: 'tune', hz: -100 }],
  ['step ten', { type: 'step', hz: 10 }], ['step one k', { type: 'step', hz: 1000 }], ['step 100 hz', { type: 'step', hz: 100 }],
  ['louder', { type: 'volume', delta: .1 }], ['quieter', { type: 'volume', delta: -.1 }], ['volume fifty', { type: 'volume', set: .5 }], ['mute', { type: 'mute', on: true }], ['unmute', { type: 'mute', on: false }],
  ['noise reduction on', { type: 'switch', id: 'nr', name: 'noise reduction', on: true }], ['noise blanker off', { type: 'switch', id: 'nb', name: 'noise blanker', on: false }],
  ['attenuator', { type: 'switch', id: 'att', name: 'attenuator', on: null }], ['split on', { type: 'switch', id: 'split', name: 'split', on: true }],
  ['auto notch on', { type: 'switch', id: 'anf', name: 'automatic notch', on: true }], ['lock', { type: 'switch', id: 'lock', name: 'lock', on: true }], ['unlock', { type: 'switch', id: 'lock', name: 'lock', on: false }],
  ['filter narrow', { type: 'filter', preset: 'narrow' }], ['filter wide', { type: 'filter', preset: 'wide' }], ['filter 500', { type: 'filter', hz: 500 }],
  ['vfo b', { type: 'vfo', vfo: 'B' }], ['VFO A', { type: 'vfo', vfo: 'A' }], ['swap', { type: 'press', id: 'swap', say: 'VFOs swapped' }], ['a equals b', { type: 'press', id: 'aeqb', say: 'A copied to B' }],
  ['memory three', { type: 'memRecall', ch: 3 }], ['memory 12', { type: 'memRecall', ch: 12 }], ['store memory', { type: 'memStore' }],
  ['transmit', { type: 'tx', on: true }], ['receive', { type: 'tx', on: false }], ['stop', { type: 'stop' }],
  ['what frequency', { type: 'report' }], ["what's the frequency", { type: 'report' }], ['time', { type: 'time' }], ['undo', { type: 'undo' }], ['help', { type: 'help' }], ['stop listening', { type: 'voiceOff' }],
  ['agc fast', { type: 'agc', speed: 'fast' }],
  ...['turn down the volume', 'turn the volume down', 'volume down', 'turn it down', 'lower the volume', 'reduce the volume', "it's too loud", 'too loud', 'turn the sound down please', 'turn down the sound'].map(x => [x, { type: 'volume', delta: -.1 }]),
  ...['turn up the volume', 'turn the volume up', 'volume up', 'turn it up', 'increase the volume', 'too quiet', 'raise the volume', 'turn up the sound'].map(x => [x, { type: 'volume', delta: .1 }]),
  ['turn the volume down a bit', { type: 'volume', delta: -.05 }], ['turn it up a lot', { type: 'volume', delta: .25 }], ['set the volume to thirty', { type: 'volume', set: .3 }], ['turn the volume down to 20 percent', { type: 'volume', set: .2 }], ['volume thirty percent', { type: 'volume', set: .3 }], ['volume half', { type: 'volume', set: .5 }],
  ...['VFO B', 'V F O B', 'vfo be', 'VFO bee', 'vfo bravo', 'switch to VFO B', 'use vfo b', 'BFO B', 'go to VFO B', 'VFOB'].map(x => [x, { type: 'vfo', vfo: 'B' }]), ...['VFO A', 'vfo alpha', 'V F O eh', 'switch to VFO A', 'vfo hey'].map(x => [x, { type: 'vfo', vfo: 'A' }]), ['other vfo', { type: 'vfo', vfo: 'other' }], ['change vfo', { type: 'vfo', vfo: 'other' }],
  ['turn down vfo b', { type: 'subVolume', delta: -.1 }], ['turn VFO B up', { type: 'subVolume', delta: .1 }], ['vfo b volume fifty', { type: 'subVolume', set: .5 }], ['second receiver quieter', { type: 'subVolume', delta: -.1 }],
  ['what is that', { type: 'ask' }], ["what's that signal", { type: 'ask' }], ['ask the AI', { type: 'ask' }], ['what is that noise', { type: 'ask' }],
  ['down', { type: 'tune', steps: -1 }], ['lower side band', { type: 'mode', mode: 'LSB' }], ['turn split on', { type: 'switch', id: 'split', name: 'split', on: true }], ['copy vfo', { type: 'press', id: 'aeqb', say: 'A copied to B' }], ['sound on', { type: 'mute', on: false }], ['the band is up', null], ['what a sound', null],
  ['banana', null], ['banana split sundae', null], ['the attenuator is noisy', null], ['data mode', { type: 'mode', mode: 'USB-D' }], ['turn the noise blanker on', { type: 'switch', id: 'nb', name: 'noise blanker', on: true }], ['switch split off', { type: 'switch', id: 'split', name: 'split', on: false }], ['mode upper sideband', { type: 'mode', mode: 'USB' }], ['switch to lower sideband', { type: 'mode', mode: 'LSB' }], ['seventy', null],
];
for (const [t, w] of C) eq(t, p(t), w);
for (const [t, on] of [['spoken answers off', false], ['turn the voice confirmation off', false], ['answers on', true]]) eq(t, p(t), { type: 'speak', on }); eq('voice off stays', p('voice off'), { type: 'voiceOff' }); eq('cannot hear', f("I can't hear the radio", { armed: true }).cmd, { type: 'rxsound' }); for (const t of ['I cannot hear my radio', 'why is there no sound from my radio']) { const c = f(t, { armed: true }); eq('TALK, whole sentence: ' + t, !!c && !c.callOnly && c.forUs && c.heard === t.toLowerCase(), true); }
eq('TALK: radio sound', f('radio sound', { armed: true }).cmd, { type: 'rxsound' }); eq('TALK: listen to the radio', f('listen to the radio', { armed: true }).cmd, { type: 'rxsound' }); eq('TALK: radio 40', f('radio forty metres', { armed: true }).cmd, { type: 'band', band: '40' }); eq('sound on stays', f('radio sound on').cmd, p('sound on'));
for (const [l, x] of AI_LIST) { const c = p(x || l); eq('AI list: ' + (x || l), !!c && aiMay(c), true); }   // every phrase the AI may choose must be understood
for (const x of ['transmit', 'start transmitting', 'key up', 'send', 'vox on', 'tuner on', 'break in on', 'monitor on']) eq('AI may not: ' + x, aiMay(p(x)), false);
eq('knob', p('squelch 20'), { type: 'knob', id: 'sql', set: .2 }); eq('speed', p('key speed 18'), { type: 'knob', id: 'cwSpeed', set: 18 }); eq('open', p('open the log'), { type: 'open', id: 'log', name: 'log' }); eq('dual', p('dual receiver on'), { type: 'dual', on: true }); eq('CW stays a mode', p('cw'), { type: 'mode', mode: 'CW' });
eq('call', f('Radio forty metres'), { heard: 'forty metres', cmd: { type: 'band', band: '40' }, forUs: true });
eq('call mid', f('ok radio, upper sideband please'), { heard: 'upper sideband', cmd: { type: 'mode', mode: 'USB' }, forUs: true });
eq('no call', f('forty metres'), null);
eq('call only', f('Radio.'), { callOnly: true });
eq('armed', f('twenty metres', { armed: true }), { heard: 'twenty metres', cmd: { type: 'band', band: '20' }, forUs: true });
eq('stop no call', f('Stop!'), { heard: 'stop', cmd: { type: 'stop' } });
eq('rx during tx', f('receive', { transmitting: true }), { heard: 'receive', cmd: { type: 'tx', on: false } });
eq('num', readNumber('one two'.split(' ')).value, 12);
console.log(`voice: ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
