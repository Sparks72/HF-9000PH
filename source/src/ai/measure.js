/* ==========================================================================
   What can be measured in a short clip of receiver sound: filter, steady lines
   and their spacing, occupied width, one tone at a time or several, keying,
   pulses, speech rhythm. The AI gets these as facts, because on its own it is
   quick to name a mode that only sounds alike (it called local interference
   with lines 125 Hz apart "2G ALE").   Input: mono, 8000 samples per second.
   ========================================================================== */
export const RATE = 8000;
function fft(re, im) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let l = 2; l <= n; l <<= 1) { const h = l >> 1, a = -2 * Math.PI / l, cr = Math.cos(a), ci = Math.sin(a); for (let i = 0; i < n; i += l) { let wr = 1, wi = 0; for (let k = i; k < i + h; k++) { const x = re[k + h] * wr - im[k + h] * wi, y = re[k + h] * wi + im[k + h] * wr; re[k + h] = re[k] - x; im[k + h] = im[k] - y; re[k] += x; im[k] += y; const t = wr * cr - wi * ci; wi = wr * ci + wi * cr; wr = t; } } }
}
/** power spectrum of x[o .. o+len) with a rounded window, zero-padded to n */
function power(x, o, len, n) { const re = new Float64Array(n), im = new Float64Array(n); for (let i = 0; i < len; i++) re[i] = (x[o + i] || 0) * (.5 - .5 * Math.cos(2 * Math.PI * (i + .5) / len)); fft(re, im); const p = new Float64Array(n / 2); for (let k = 0; k < n / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k]; return p; }
const med = a => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; }, dB = v => 10 * Math.log10(v + 1e-30), pow2 = v => 2 ** Math.ceil(Math.log2(v));

/** narrow lines that stand out of their neighbourhood in one long look */
function lines(x, o, len, lo, hi, need) {
  const n = pow2(len), p = power(x, o, len, n), hz = RATE / n, w = Math.round(30 / hz), out = [], step = Math.max(1, w >> 1), a = Math.max(1, Math.floor(lo / hz)), z = Math.min(p.length - 2, Math.ceil(hi / hz));
  for (let i = a; i < z; i += step) { const e = Math.min(z, i + step), m = med(p.subarray(Math.max(0, i - w), Math.min(p.length, e + w))); let k = i; for (let j = i; j < e; j++) if (p[j] > p[k]) k = j;
    const d = dB(p[k] / (m || 1e-30)); if (d > need && p[k] >= p[k - 1] && p[k] >= p[k + 1]) { const f = k * hz, q = out[out.length - 1]; if (q && f - q.f < 12) { if (d > q.d) out[out.length - 1] = { f, d }; } else out.push({ f, d }); } }
  return out;
}
/** the common spacing of a row of lines: the widest step that at least 80 % of them fit */
function comb(l) {
  if (l.length < 4) return 0; const f = l.map(q => q.f), c = new Set(); for (let i = 0; i < f.length; i++) for (let j = i + 1; j < Math.min(f.length, i + 4); j++) if (f[j] - f[i] > 15) c.add(Math.round((f[j] - f[i]) * 10) / 10);
  for (const d of [...c].sort((a, b) => b - a)) for (const s of f.slice(0, 4)) { const fit = f.filter(v => Math.abs((v - s) / d - Math.round((v - s) / d)) * d < Math.min(2.5, d * .08)); if (fit.length >= Math.max(4, .7 * f.length) && (fit[fit.length - 1] - fit[0]) / d < fit.length * 2.5) { const u = fit[0], v = fit[fit.length - 1]; return (v - u) / Math.round((v - u) / d); } }
  return 0;
}
/** follows the strongest tone in short steps; is there one tone at a time, on how many places, and how long does it stay? */
function hop(x, win, lo, hi) {
  const n = pow2(win) * 2, st = Math.max(16, win >> 2), hz = RATE / n, a = Math.max(1, Math.ceil(lo / hz)), z = Math.floor(hi / hz), F = [], D = [], r = Math.round(1.6 * RATE / win / hz);
  for (let o = 0; o + win <= x.length && F.length < 4000; o += st) { const p = power(x, o, win, n); let k = a, t = 0; for (let j = a; j <= z; j++) { t += p[j]; if (p[j] > p[k]) k = j; } let s = 0; for (let j = Math.max(a, k - r); j <= Math.min(z, k + r); j++) s += p[j]; F.push(k * hz); D.push(s / (t || 1)); }
  const dom = med(D), good = F.filter((f, i) => D[i] > Math.max(.5, dom * .85)), res = RATE / win, bw = res / 3, H = new Map(); for (const f of good) { const b = Math.round(f / bw); H.set(b, (H.get(b) || 0) + 1); }
  const h = b => (H.get(b - 1) || 0) + (H.get(b) || 0) + (H.get(b + 1) || 0), tones = []; for (const b of [...H.keys()].sort((p, q) => p - q)) { const v = h(b); if (v > .035 * good.length && v >= h(b - 1) && v > h(b + 1) && v >= h(b - 2) && v >= h(b + 2)) { const f = good.filter(q => Math.abs(q / bw - b) <= 1.5); const m = f.reduce((s, q) => s + q, 0) / f.length; if (!tones.length || m - tones[tones.length - 1].f > res * .8) tones.push({ f: m, share: v / good.length }); } }
  const on = tones.reduce((s, t) => s + t.share, 0); let runs = 0, len = 0, last = -1; F.forEach((f, i) => { if (D[i] < .5) { last = -1; return; } let b = -1; tones.forEach((t, j) => { if (Math.abs(t.f - f) < res * .6) b = j; }); if (b < 0) { last = -1; return; } len++; if (b !== last) runs++; last = b; });
  return { win: win / RATE, dom, tones, on, hold: runs ? len * st / RATE / runs : 0, share: good.length / Math.max(1, F.length) };
}

export function measure(x) {
  const S = x.length / RATE, r = { seconds: S }; let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v)); if (S < 1 || pk < 1e-6) { r.silent = true; return r; }
  // passband of the receiver: from the quiet moments of the spectrum
  const N = 1024, hz = RATE / N, T = []; for (let o = 0; o + N <= x.length; o += N >> 1) T.push(power(x, o, N, N));
  const low = new Float64Array(N / 2), mean = new Float64Array(N / 2); for (let k = 0; k < N / 2; k++) { const c = T.map(p => p[k]).sort((a, b) => a - b); low[k] = c[c.length >> 2]; mean[k] = c.reduce((a, b) => a + b, 0) / c.length; }
  const sm = low.map((v, k) => med(low.subarray(Math.max(0, k - 5), Math.min(N / 2, k + 6)))), top = [...sm].sort((a, b) => b - a)[Math.round(80 / hz)], ref = med(sm.filter(v => v > top / 300)), in_ = k => sm[k] > ref / 10; let a = 2, z = N / 2 - 1; while (a < z && !in_(a)) a++; while (z > a && !in_(z)) z--;
  r.lo = a * hz; r.hi = z * hz; const lo = Math.max(60, r.lo), hi = Math.max(lo + 100, r.hi), inside = mean.subarray(a, z + 1), floor = [...inside].sort((p, q) => p - q)[Math.floor(inside.length * .35)] || 1e-30;
  // where is something clearly above the noise?
  const reg = []; for (let k = a; k <= z; k++) { const v = (mean[k - 1] + mean[k] * 2 + (mean[k + 1] || 0)) / 4; if (v > floor * 3.2) { const q = reg[reg.length - 1]; if (q && k * hz - q.hi < 45) { q.hi = k * hz; q.p = Math.max(q.p, v); } else reg.push({ lo: k * hz, hi: k * hz, p: v }); } }
  r.regions = reg.map(q => ({ lo: q.lo - hz, hi: q.hi + hz, db: dB(q.p / floor) })).sort((p, q) => q.db - p.db).slice(0, 5);
  // steady lines over the whole clip, and whether their spacing changes on the way
  const L = lines(x, 0, x.length, lo, hi, 17), half = x.length >> 1, h1 = lines(x, 0, half, lo, hi, 12), h2 = lines(x, half, half, lo, hi, 12), near = (l, f) => l.some(q => Math.abs(q.f - f) < 3);
  const amp = f => { const n = Math.round(.25 * RATE), c = []; for (let o = 0; o + n <= x.length; o += n) { let u = 0, v = 0; for (let i = 0; i < n; i++) { const w = 2 * Math.PI * f * i / RATE; u += x[o + i] * Math.cos(w); v += x[o + i] * Math.sin(w); } c.push(Math.hypot(u, v)); } const m = c.reduce((p, q) => p + q, 0) / c.length; return Math.sqrt(c.reduce((p, q) => p + (q - m) ** 2, 0) / c.length) / m; };
  r.lines = L.filter(q => near(h1, q.f) || near(h2, q.f)).sort((p, q) => q.d - p.d).slice(0, 24).sort((p, q) => p.f - q.f); r.steady = r.lines.filter(q => near(h1, q.f) && near(h2, q.f) && amp(q.f) < .75).length;
  const n3 = Math.min(x.length, 3 * RATE), parts = []; for (let o = 0; o + n3 <= x.length; o += n3 >> 1) { const c = comb(lines(x, o, n3, lo, hi, 15)); const q = parts[parts.length - 1]; if (c && q && Math.abs(q.d - c) < Math.max(1, c * .02)) q.to = (o + n3) / RATE; else if (c) parts.push({ d: c, from: o / RATE, to: (o + n3) / RATE }); }
  r.comb = parts; r.spacing = parts.length ? parts.slice().sort((p, q) => (q.to - q.from) - (p.to - p.from))[0].d : comb(r.lines);
  // one tone at a time?
  const q0 = r.regions[0], strong = reg.filter(q => q.p > reg.reduce((m, v) => Math.max(m, v.p), 0) / 30), places = [...strong.map(q => q.lo), ...strong.map(q => q.hi), ...r.lines.map(q => q.f)], span = places.length ? [Math.max(lo, Math.min(...places) - 60), Math.min(hi, Math.max(...places) + 60)] : [lo, hi], cut = x.subarray(0, Math.min(x.length, 12 * RATE)); r.span = span;
  // in a narrow width even noise has a "strongest tone", so each look is compared with noise of the same width
  let seed = 9; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, hiss = Float32Array.from({ length: 3 * RATE }, () => rnd() + rnd() + rnd() + rnd() - 2);
  const H = [64, 128, 176, 256, 512, 1280].map(w => Object.assign(hop(cut, w, span[0], span[1]), { base: hop(hiss, w, span[0], span[1]).dom })).filter(h => h.tones.length && h.tones.length < 40), ok = H.filter(h => (h.dom - h.base) / (1 - h.base) > .42 && h.dom > .5 && h.on > .6 && h.share > .25); // a short look always finds "one tone" in a narrow signal, so a longer one that separates several tones counts more
  const best = l => l.sort((p, q) => q.on * q.dom - p.on * p.dom)[0]; r.hop = best(ok.filter(h => h.tones.length > 1)) || best(ok) || null;
  // Several lines: all at once, or one after the other? A hopping signal also leaves steady lines in a long look, because its tones come back with the
  // same phase. But then each one is there only part of the time, and its whole power is several times the power of its steady part.
  if (r.steady >= 3 && !(r.hop && r.hop.tones.length === 1)) {
    const gaps = r.lines.slice(1).map((q, i) => q.f - r.lines[i].f).filter(v => v > 40).sort((p, q) => p - q), gap = gaps[Math.floor(gaps.length * .2)] || 100;   // narrow enough to keep neighbouring lines apart
    const wl = Math.round(Math.min(.03, 2 / Math.min(250, gap)) * RATE), hw = Float64Array.from({ length: wl }, (v, i) => .5 - .5 * Math.cos(2 * Math.PI * (i + .5) / wl)), ste = wl >> 1, per = Math.floor(RATE / ste), free = f => r.lines.every(q => Math.abs(q.f - f) > 1.6 * RATE / wl / 2);
    const look = f => { const u = [], v = []; for (let o = 0; o + wl <= x.length; o += ste) { let c = 0, d = 0; for (let i = 0; i < wl; i++) { const w = 2 * Math.PI * f * (o + i) / RATE, q = x[o + i] * hw[i]; c += q * Math.cos(w); d -= q * Math.sin(w); } u.push(c); v.push(d); } let P = 0, C = 0, n = 0; for (let i = 0; i + per <= u.length; i += per) { let c = 0, d = 0, p = 0; for (let j = i; j < i + per; j++) { c += u[j]; d += v[j]; p += u[j] ** 2 + v[j] ** 2; } P += p / per; C += (c * c + d * d) / per / per; n++; } return [P / n, C / n]; };
    const B = []; for (let f = lo + 60; f < hi - 60; f += 31) if (free(f)) B.push(look(f)[0]); const hs = floor * hw.reduce((p, q) => p + q * q, 0) / 384, b0 = B.length > 3 ? B.sort((p, q) => p - q)[Math.floor(B.length * .15)] * 1.1 : hs, rho = r.lines.slice().sort((p, q) => q.d - p.d).slice(0, 8).map(q => { const [P, C] = look(q.f), sig = P - b0, coh = C - 1.5 * b0 / per; return coh > 0 && sig > .12 * b0 ? sig / coh : null; }).filter(v => v !== null);
    r.rho = rho.length >= 3 ? med(rho) : 0; r.together = r.rho > 0 && r.rho < 1.8;
    if (r.rho > 3.8 && (!r.hop || r.hop.tones.length < r.lines.length)) r.hop = { tones: r.lines.map(q => ({ f: q.f })), hold: r.hop ? r.hop.hold : 0, win: .008 }; else if (r.together) r.hop = null;
  }
  if (r.hop && r.hop.tones.length > 1) { const d = r.hop.tones.slice(1).map((t, i) => t.f - r.hop.tones[i].f); r.hop.step = med(d); r.hop.even = d.every(v => Math.abs(v / r.hop.step - Math.round(v / r.hop.step)) < .2); }
  // loudness inside the passband: on/off keying, pulses, speech rhythm
  const e = [], hopN = 40, wn = 80; { const Q = 128; for (let o = 0; o + wn <= x.length; o += hopN) { const p = power(x, o, wn, Q); let s = 0; for (let k = Math.max(1, Math.floor(span[0] / 62.5)); k <= Math.min(Q / 2 - 1, Math.ceil(span[1] / 62.5)); k++) s += p[k]; e.push(s); } }
  const fr = RATE / hopN, mE = e.reduce((p, q) => p + q, 0) / e.length, en = e.map(v => Math.min(v / mE, 8) - 1), P = power(Float64Array.from(en), 0, en.length, pow2(en.length)), ph = fr / pow2(en.length), band = (f, g) => { let s = 0; for (let k = Math.max(1, Math.round(f / ph)); k < Math.min(P.length, g / ph); k++) s += P[k]; return s / Math.max(1, (g - f) / ph); };
  let k0 = Math.round(8 / ph); for (let k = k0; k < P.length - 1; k++) if (P[k] > P[k0]) k0 = k; const around = med(P.subarray(Math.max(1, k0 - Math.round(4 / ph)), Math.min(P.length, k0 + Math.round(4 / ph)))); r.pulse = dB(P[k0] / around) > 17 ? { rate: k0 * ph, db: dB(P[k0] / around) } : null;
  const slow = []; for (let i = 0; i + 10 <= e.length; i += 10) { let s = 0; for (let j = 0; j < 10; j++) s += e[i + j]; slow.push(dB(s / 10)); } const so = slow.slice().sort((p, q) => p - q); r.swing = so[Math.floor(so.length * .95)] - so[Math.floor(so.length * .1)];
  r.syllable = band(2, 7) / (band(12, 40) + 1e-30); const wide = q0 ? r.regions.reduce((s, q) => s + q.hi - q.lo, 0) : 0; r.speech = r.swing > 5 && r.syllable > 2.2 && wide > 350 && !(r.hop && r.hop.on > .85);
  if (q0 && q0.hi - q0.lo < 160 && r.regions.length < 3) { const th = (Math.max(...so) + so[Math.floor(so.length * .1)]) / 2, b = e.map(v => dB(v) > th); let runs = [], c = 1; for (let i = 1; i < b.length; i++) if (b[i] === b[i - 1]) c++; else { if (b[i - 1] && c > 2) runs.push(c / fr); c = 1; } if (r.swing > 6 && runs.length > 4) { runs.sort((p, q) => p - q); r.keyed = { short: runs[Math.floor(runs.length * .25)], long: runs[Math.floor(runs.length * .9)], duty: b.filter(Boolean).length / b.length }; } }
  r.nothing = !r.regions.length && r.lines.length < 3 && r.swing < 5 && !r.pulse; return r;
}

const q0 = r => r.regions.length ? r.regions[0].hi - r.regions[0].lo : 0;
/** the measurements in plain words */
export function facts(r) {
  const o = [], f = v => String(Math.round(v)), s1 = v => (Math.round(v * 10) / 10).toString();
  if (r.silent) return 'The clip is silent.';
  o.push(`Clip of ${s1(r.seconds)} seconds. The receiver lets through about ${f(r.lo)} to ${f(r.hi)} Hz.`);
  if (r.nothing) { o.push('Nothing stands out: only even noise. No line, no tone, no keying, no pulses, no speech rhythm. A very faint signal could still be hidden in it.' + (r.lines.length ? ` (Only ${r.lines.length} extremely faint line${r.lines.length > 1 ? 's' : ''} at ${r.lines.map(q => f(q.f)).join(', ')} Hz.)` : '')); return o.join('\n'); }
  if (r.regions.length) o.push('Above the noise: ' + r.regions.map(q => `${f(q.lo)} to ${f(q.hi)} Hz (${f(q.hi - q.lo)} Hz wide, up to ${f(q.db)} dB)`).join('; ') + '.');
  if (r.steady >= 3 && !r.hop) { o.push(`${r.steady} or more steady lines are there all the time${r.together ? ' and AT THE SAME TIME' : ' (it is not clear whether at the same time or one after the other)'}, at ${r.lines.map(q => f(q.f)).join(', ')} Hz.`); if (r.comb.length > 1) o.push('Their spacing changes: ' + r.comb.map(c => `${s1(c.d)} Hz around second ${f(c.from)} to ${f(c.to)}`).join(', then ') + '.'); else if (r.spacing) o.push(`They are ${s1(r.spacing)} Hz apart.`); if (r.together) o.push('So this is NOT a signal that hops from tone to tone.'); }
  else if (r.steady && !(r.hop && r.hop.tones.length > 1) && !r.keyed) o.push(`Steady carrier${r.steady > 1 ? 's' : ''} at ${r.lines.filter(q => q.d > 17).slice(0, 4).map(q => f(q.f)).join(', ')} Hz.`);
  if (r.hop && r.hop.tones.length > 1 && r.hop.win > .15) o.push(`One tone at a time, on several places very close together (less than about 15 Hz apart, too close to count), staying about ${f(r.hop.hold * 1000)} ms on each.`);
  else if (r.hop && r.hop.tones.length > 1) o.push(`One tone at a time, on ${r.hop.tones.length} places: ${r.hop.tones.map(t => f(t.f)).join(', ')} Hz` + (r.hop.step ? `, about ${f(r.hop.step)} Hz apart` : '') + `. ${''}` + (r.hop.hold ? `It stays on one tone for about ${f(r.hop.hold * 1000)} ms on average (it may stay for several symbols).` : ''));
  else if (r.hop && r.hop.tones.length === 1 && !r.keyed && q0(r) > 55) o.push(`One narrow signal about ${f(q0(r))} Hz wide: several tones very close together, one at a time, or one tone whose phase is keyed.`);
  else if (r.hop && r.hop.tones.length === 1) o.push(`Only one tone, at ${f(r.hop.tones[0].f)} Hz.`);
  else if (r.steady < 3) o.push('No single tone stands out at any moment; it does not hop from tone to tone.');
  if (r.keyed) o.push(`It is switched on and off: short marks about ${f(r.keyed.short * 1000)} ms, long ones about ${f(r.keyed.long * 1000)} ms, on for ${f(r.keyed.duty * 100)} % of the time.`);
  if (r.pulse && !r.keyed) o.push(`The loudness pulses regularly, ${s1(r.pulse.rate)} times a second.`);
  o.push(r.speech ? 'The loudness rises and falls in the rhythm of syllables, as in speech or music.' : `The loudness changes by ${f(r.swing)} dB, not in the rhythm of speech.`);
  return o.join('\n');
}
