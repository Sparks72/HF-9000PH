/* ==========================================================================
   The two noise cancellers of Radio Room, for I/Q mode. They work on the whole 48 kHz band, before the receive filter.
   - regular noise ("LED noise"): LED lamps, dimmers and switch-mode supplies make lines at equal spacing. The lines are found by themselves and removed
     one by one. Looking for them takes some milliseconds, so that is done in a worker; the sound thread only copies the lines and subtracts them.
   - pulses (electric fences, ignition, static): cut out and filled by prediction from both sides.
   ========================================================================== */
const COMB_SEARCH = `
class ComplexFFT {
constructor(size) {
    this.size = size;
    this.rev = new Uint32Array(size);
    this.sin = new Float32Array(size / 2);
    this.cos = new Float32Array(size / 2);
    
    // Precompute tables
    for (let i = 0; i < size; i++) {
        let j = i, k = 0, n = size >> 1;
        while (n > 0) {
            if (j & 1) k += n;
            j >>= 1; n >>= 1;
        }
        this.rev[i] = k;
    }
    
    for (let i = 0; i < size / 2; i++) {
        const angle = -2 * Math.PI * i / size;
        this.cos[i] = Math.cos(angle);
        this.sin[i] = Math.sin(angle);
    }
}

// Input: real[] and imag[] arrays of 'size' length
// Output: overwrites real/imag with FFT results
transform(real, imag) {
    const n = this.size;
    
    // Bit-reverse permutation
    for (let i = 0; i < n; i++) {
        if (i < this.rev[i]) {
            [real[i], real[this.rev[i]]] = [real[this.rev[i]], real[i]];
            [imag[i], imag[this.rev[i]]] = [imag[this.rev[i]], imag[i]];
        }
    }
    
    // Cooley-Tukey
    let step = 1;
    while (step < n) {
        const jump = step << 1;
        let wStep = n / jump;
        for (let i = 0; i < step; i++) {
            const wIndex = i * wStep;
            const wRe = this.cos[wIndex]; // Using precomputed trig
            const wIm = this.sin[wIndex];
            
            for (let j = i; j < n; j += jump) {
                const k = j + step;
                const tRe = wRe * real[k] - wIm * imag[k];
                const tIm = wRe * imag[k] + wIm * real[k];
                
                real[k] = real[j] - tRe;
                imag[k] = imag[j] - tIm;
                real[j] += tRe;
                imag[j] += tIm;
            }
        }
        step = jump;
    }
}
}
class CombSearch {
    constructor(fs) { this.fs = fs; this.M = 16384; this.fft = new ComplexFFT(this.M); this.hr = this.hi = null;
        this.win = new Float64Array(this.M); for (let n = 0; n < this.M; n++) this.win[n] = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / this.M); }
    search() {
        const { M, fs, win, hr, hi } = this, bin = fs / M;
        const re = new Float32Array(M), im = new Float32Array(M);
        for (let n = 0; n < M; n++) { re[n] = hr[n] * win[n]; im[n] = hi[n] * win[n]; }
        this.fft.transform(re, im);
        const db = new Float32Array(M);                              // -fs/2 .. +fs/2
        for (let n = 0; n < M; n++) { const k = (n + M / 2) % M; db[n] = 10 * Math.log10(re[k] * re[k] + im[k] * im[k] + 1e-30); }
        // height above the local noise level (median of about 750 Hz around)
        const up = new Float32Array(M), B = 32, nb = M / B, med = new Float32Array(nb);
        for (let b = 0; b < nb; b++) { const a = Math.max(0, Math.min(M - 256, b * B + B / 2 - 128)); med[b] = db.slice(a, a + 256).sort()[128]; }
        for (let n = 0; n < M; n++) up[n] = db[n] - med[n >> 5];
        // peaks only: local maxima at least 9 dB up, all counted alike
        const pk = [], mark = new Uint8Array(M), edge = Math.ceil(300 / bin);
        for (let n = edge; n < M - edge; n++) if (up[n] > 9 && up[n] >= up[n - 1] && up[n] > up[n + 1] && up[n] >= up[n - 2] && up[n] >= up[n + 2] && up[n] >= up[n - 4] && up[n] >= up[n + 4]) {
            const d = db[n - 1] - 2 * db[n] + db[n + 1];
            pk.push({ f: (n - M / 2 + (d ? 0.5 * (db[n - 1] - db[n + 1]) / d : 0)) * bin, db: db[n] }); mark[n] = 1;
        }
        if (pk.length < 6 || pk.length > 900) return null;
        // commonest distance between peaks
        const lo = Math.round(300 / bin), top = Math.round(7000 / bin), hist = new Float32Array(top + 4);
        for (let a = 0; a < pk.length; a++) for (let b = a + 1; b < pk.length; b++) {
            const d = Math.round((pk[b].f - pk[a].f) / bin); if (d > top + 1) break; hist[d]++;
        }
        const tries = [];
        for (let d = lo; d <= top; d++) { const v = hist[d - 1] + hist[d] + hist[d + 1]; tries.push([v, d * bin]); }
        tries.sort((a, b) => b[0] - a[0]);
        let best = null; const done = [], from = pk.length > 60 ? pk.slice().sort((a, b) => b.db - a.db).slice(0, 60) : pk;
        for (const [, g] of tries) {
            if (done.some(x => Math.abs(x - g) < 2.5 * bin)) continue;
            done.push(g); if (done.length > 12) break;
            for (const p of from) {
                const r = this.fitComb(pk, g, p.f, bin);
                if (r && (!best || r.score > best.score)) best = r;
            }
        }
        return best;
    }
    // grow a comb outwards from one peak, refining spacing and offset by least squares
    fitComb(pk, f0, off, bin) {
        const half = this.fs / 2 - 300, near = f => { let a = 0, b = pk.length - 1; while (a < b) { const m = (a + b) >> 1; if (pk[m].f < f) a = m + 1; else b = m; } return a && f - pk[a - 1].f < pk[a].f - f ? pk[a - 1] : pk[a]; };
        let hit = [];
        for (const reach of [2, 4, 8, 16, 200]) {
            hit = []; let s = 0, sk = 0, skk = 0, sf = 0, skf = 0;
            for (let k = -reach; k <= reach; k++) {
                const f = off + k * f0; if (f < -half || f > half) continue;
                const p = near(f); if (Math.abs(p.f - f) > 1.6 * bin) continue;
                hit.push({ k, db: p.db }); s++; sk += k; skk += k * k; sf += p.f; skf += k * p.f;
            }
            if (hit.length < 3) return null;
            const q = s * skk - sk * sk; f0 = (s * skf - sk * sf) / q; off = (sf - f0 * sk) / s;
        }
        const kmin = Math.ceil((-half - off) / f0), kmax = Math.floor((half - off) / f0), all = kmax - kmin + 1;
        const share = hit.length / all, chance = Math.min(1, pk.length * 3.2 * bin / this.fs);
        // far more lines in place than chance would give (probability below about 1 in 10^11)
        if (hit.length < 7 || share < 0.7) return null;
        const odds = hit.length * Math.log10(share / chance) + (share < 1 ? (all - hit.length) * Math.log10((1 - share) / (1 - chance)) : 0);
        if (odds < 11) return null;
        return { f0, off, hit, score: hit.length * share };
    }
}
`;
export const COMB_WORKER = COMB_SEARCH + `
let s = null; onmessage = e => { const p = e.data.port; p.onmessage = m => { const d = m.data; if (!s || s.fs !== d.fs) s = new CombSearch(d.fs); s.hr = d.re; s.hi = d.im; p.postMessage({ r: s.search() }); }; };
`;
export const IQCLEAN_WORKLET = `
class ImpulseBlanker {
    constructor(block) {
        this.N = block; this.H = 256; this.D = 512; this.P = 32;
        const L = this.L = this.H + block + this.D;
        this.re = new Float64Array(L); this.im = new Float64Array(L);
        this.er = new Float32Array(L); this.srt = new Float32Array(L >> 2);
        this.cr = new Float64Array(L); this.ci = new Float64Array(L);
        this.ar = new Float64Array(this.P + 1); this.ai = new Float64Array(this.P + 1);
        this.ref = 0; this.duty = 0; this.blocks = 0;
        this.pulses = 0;            // pulses removed in the last block
        this.suspended = false;     // too much would be blanked: that is not pulse noise
    }
    median(src, from, step) {
        const s = this.srt; let n = 0;
        for (let i = from; i < this.L && n < s.length; i += step) s[n++] = src[i];
        const v = s.subarray(0, n).sort();
        return v[n >> 1];
    }
    // Prediction-error filter from the block itself, pulses limited first.
    fit() {
        const { L, P, re, im, cr, ci, er, ar, ai } = this;
        for (let i = 0; i < L; i++) er[i] = Math.hypot(re[i], im[i]);
        const lim = 3 * this.median(er, 0, 4) + 1e-12;
        for (let i = 0; i < L; i++) { const g = er[i] > lim ? lim / er[i] : 1; cr[i] = re[i] * g; ci[i] = im[i] * g; }
        const rr = new Float64Array(P + 1), ri = new Float64Array(P + 1);
        for (let k = 0; k <= P; k++) {
            let a = 0, b = 0;
            for (let i = k; i < L; i++) { a += cr[i] * cr[i - k] + ci[i] * ci[i - k]; b += ci[i] * cr[i - k] - cr[i] * ci[i - k]; }
            rr[k] = a; ri[k] = b;
        }
        ar.fill(0); ai.fill(0); ar[0] = 1;
        let e = rr[0] * 1.00001 + 1e-20;
        const tr = new Float64Array(P + 1), ti = new Float64Array(P + 1);
        for (let m = 1; m <= P; m++) {
            let xr = rr[m], xi = ri[m];
            for (let j = 1; j < m; j++) { xr += ar[j] * rr[m - j] - ai[j] * ri[m - j]; xi += ar[j] * ri[m - j] + ai[j] * rr[m - j]; }
            const kr = -xr / e, ki = -xi / e;
            for (let j = 1; j < m; j++) { tr[j] = ar[j] + kr * ar[m - j] + ki * ai[m - j]; ti[j] = ai[j] + ki * ar[m - j] - kr * ai[m - j]; }
            for (let j = 1; j < m; j++) { ar[j] = tr[j]; ai[j] = ti[j]; }
            ar[m] = kr; ai[m] = ki;
            e *= 1 - (kr * kr + ki * ki);
            if (!(e > 0)) { e = 1e-20; break; }
        }
    }
    fill(a, b) {                       // replace samples a..b-1
        const { re, im, ar, ai, P, L } = this, n = b - a;
        const fr = new Float64Array(n), fi = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
        for (let k = 0; k < n; k++) {  // forwards: x[n] = -sum a[j] x[n-j]
            let x = 0, y = 0;
            for (let j = 1; j <= P; j++) {
                const q = k - j, u = q >= 0 ? fr[q] : re[a + q], v = q >= 0 ? fi[q] : im[a + q];
                x -= ar[j] * u - ai[j] * v; y -= ar[j] * v + ai[j] * u;
            }
            fr[k] = x; fi[k] = y;
        }
        const back = b + P <= L;
        if (back) for (let k = n - 1; k >= 0; k--) {   // backwards: conjugate coefficients
            let x = 0, y = 0;
            for (let j = 1; j <= P; j++) {
                const q = k + j, u = q < n ? br[q] : re[a + q], v = q < n ? bi[q] : im[a + q];
                x -= ar[j] * u + ai[j] * v; y -= ar[j] * v - ai[j] * u;
            }
            br[k] = x; bi[k] = y;
        }
        for (let k = 0; k < n; k++) {
            const w = back ? 0.5 + 0.5 * Math.cos(Math.PI * (k + 1) / (n + 1)) : 1;
            re[a + k] = fr[k] * w + br[k] * (1 - w); im[a + k] = fi[k] * w + bi[k] * (1 - w);
        }
    }
    // In place: i[], q[] come back cleaned, 512 samples late. k = threshold.
    process(i, q, k) {
        const { N, H, D, P, L, re, im, er, ar, ai } = this;
        re.copyWithin(0, N); im.copyWithin(0, N);
        for (let n = 0; n < N; n++) { re[L - N + n] = i[n]; im[L - N + n] = q[n]; }
        this.pulses = 0;
        if (++this.blocks > 1) {
            this.fit();
            const from = H - 32;
            for (let n = from; n < L; n++) {
                let x = re[n], y = im[n];
                for (let j = 1; j <= P; j++) { x += ar[j] * re[n - j] - ai[j] * im[n - j]; y += ar[j] * im[n - j] + ai[j] * re[n - j]; }
                er[n] = Math.hypot(x, y);
            }
            const med = this.median(er, from, 4);
            this.ref = !this.ref || med < this.ref ? med : this.ref + (med - this.ref) * 0.2;
            const hi = k * this.ref, lo = Math.max(2.2, k * 0.5) * this.ref;
            const PRE = 10, POST = 24, HOLD = 48, MAX = D - P - 8;
            const gaps = []; let lost = 0;
            for (let n = H; n < L; n++) {
                if (!(er[n] > hi)) continue;
                const a = Math.max(P, n - PRE);
                if (a >= H + N) break;                   // starts in the look-ahead: next round
                let last = n;                            // the pulse lasts until it has been quiet for 1 ms
                for (let m = n + 1; m < L && m - last <= HOLD && m - a < MAX; m++) if (er[m] > lo) last = m;
                const b = Math.min(L, last + POST, a + MAX);
                gaps.push([a, b]); lost += b - a; n = b;
            }
            this.duty += (Math.min(1, lost / N) - this.duty) * 0.05;      // about 1 second
            this.suspended = this.duty > 0.3;
            if (!this.suspended) { for (const [a, b] of gaps) this.fill(a, b); this.pulses = gaps.length; }
        }
        for (let n = 0; n < N; n++) { i[n] = re[H + n]; q[n] = im[H + n]; }
    }
   }
class CombCanceller {
    constructor(fs) { this.fs = fs; this.M = 16384; this.hr = new Float32Array(this.M); this.hi = new Float32Array(this.M); this.at = 0; this.fed = 0; this.have = 0;
        this.lines = []; this.f0 = 0; this.off = 0; this.miss = 0; this.cand = 0; this.seen = 0; this.odd = 0; this.searches = 0; this.mu = 2 * Math.PI * 8 / fs; this.run = null; this.cnt = 0; this.sum = 0; this.lim = 0; }
    setLines(r) {
        const fsBin = this.fs / this.M;
        const keep = [];
        // already following this comb: keep the finer running values, only refresh the list of lines
        if (this.lines.length && this.f0) {
            const sh = Math.round((this.off - r.off) / r.f0), far = Math.max(...r.hit.map(h => Math.abs((this.off + (h.k - sh) * this.f0) - (r.off + h.k * r.f0))));
            if (far < 1.5 * fsBin) { r = { f0: this.f0, off: this.off, hit: r.hit.map(h => ({ k: h.k - sh, db: h.db })), score: r.score }; }
        }
        const lv = r.hit.map(h => h.db), old = new Map(this.lines.map(l => [Math.round((l.f - r.off) / r.f0), l]));
        r.hit.forEach((h, i) => {
            const nb = []; for (let j = i - 4; j <= i + 4; j++) if (j !== i && j >= 0 && j < lv.length) nb.push(lv[j]);
            nb.sort((a, b) => a - b);
            if (h.db > nb[nb.length >> 1] + 15) return;                // a station, not the comb
            const l = old.get(h.k) || { zr: 0, zi: 0, c: 1, s: 0 };
            l.k = h.k; l.f = r.off + h.k * r.f0; keep.push(l);
        });
        this.lines = keep; this.f0 = r.f0; this.off = r.off;
    }
    result(r) {
        this.searches++;
        if (r) {   // seen three times in a row (about 2 s) before anything is cancelled
            this.seen = this.cand && Math.abs(this.cand - r.f0) < 2 ? this.seen + 1 : 1; this.cand = r.f0; this.miss = 0;
            if (this.seen >= 3) { this.finish(); this.setLines(r); } else if (this.lines.length && ++this.odd >= 3) { this.run = null; this.lines = []; }
            if (this.seen >= 3) this.odd = 0;
        } else if (++this.miss >= 4) { this.run = null; this.lines = []; this.cand = this.f0 = this.seen = 0; }
    }
    begin() {
        const L = this.lines, n = L.length, fs = this.fs, a = () => new Float64Array(n), q = this.run = { n, C: a(), S: a(), dc: a(), ds: a(), zr: a(), zi: a() };
        for (let j = 0; j < n; j++) { const w = 2 * Math.PI * L[j].f / fs, g = 1 / Math.hypot(L[j].c, L[j].s); q.C[j] = L[j].c * g; q.S[j] = L[j].s * g; q.dc[j] = Math.cos(w); q.ds[j] = Math.sin(w); q.zr[j] = L[j].zr; q.zi[j] = L[j].zi; }
        this.cnt = 0;
    }
    /* how far the copies turned since begin() = frequency error; one spacing and offset for all lines */
    finish() {
        const q = this.run, L = this.lines, N = this.cnt, fs = this.fs; this.run = null; if (!q || !N || q.n !== L.length) return;
        const cap = 1.5 * Array.from(q.zr, (v, j) => Math.hypot(v, q.zi[j])).sort((a, b) => a - b)[q.n >> 1]; let s = 0, sk = 0, skk = 0, sf = 0, skf = 0;
        for (let j = 0; j < q.n; j++) { const l = L[j], zr = q.zr[j], zi = q.zi[j], p = Math.atan2(zi * l.zr - zr * l.zi, zr * l.zr + zi * l.zi), w = Math.min(cap, Math.hypot(zr, zi));
            if (l.zr || l.zi) { const e = p * fs / (2 * Math.PI * N); s += w; sk += w * l.k; skk += w * l.k * l.k; sf += w * e; skf += w * l.k * e; } l.zr = zr; l.zi = zi; l.c = q.C[j]; l.s = q.S[j]; }
        const d = s * skk - sk * sk; if (d > 0 && N > 1500) { const b = (s * skf - sk * sf) / d, a = (sf - b * sk) / s; this.f0 += .3 * b; this.off += .3 * a; for (const l of L) l.f = this.off + l.k * this.f0; }
    }
    /* in place, n samples; ask(re, im) hands the last 16384 samples to the search */
    process(x, y, n, ask) {
        const M = this.M; for (let i = 0; i < n; i++) { this.hr[this.at] = x[i]; this.hi[this.at] = y[i]; this.at = this.at + 1 & M - 1; }
        this.have = Math.min(M, this.have + n); this.fed += n;
        if (this.have === M && this.fed >= 2 * M) { this.fed = 0; const re = new Float32Array(M), im = new Float32Array(M); re.set(this.hr.subarray(this.at)); re.set(this.hr.subarray(0, this.at), M - this.at); im.set(this.hi.subarray(this.at)); im.set(this.hi.subarray(0, this.at), M - this.at); ask(re, im); }
        for (let i = 0; i < n; i += 4) this.sum += Math.abs(x[i]) + Math.abs(y[i]); this.sumN = (this.sumN || 0) + n / 4;
        if (this.sumN >= 512) { this.lim = 6 * this.sum / this.sumN + 1e-12; this.sum = this.sumN = 0; }   // strong clicks must not shake the copies
        if (!this.lines.length || !this.lim) return; if (!this.run) this.begin();
        const { n: m, C, S, dc, ds, zr, zi } = this.run, mu = this.mu, lim = this.lim;
        for (let i = 0; i < n; i++) {
            let a = x[i], b = y[i]; for (let j = 0; j < m; j++) { a -= zr[j] * C[j] - zi[j] * S[j]; b -= zr[j] * S[j] + zi[j] * C[j]; } x[i] = a; y[i] = b;
            const v = Math.abs(a) + Math.abs(b), g = v > lim ? mu * lim / v : mu; a *= g; b *= g;
            for (let j = 0; j < m; j++) { const c = C[j], s = S[j]; zr[j] += a * c + b * s; zi[j] += b * c - a * s; C[j] = c * dc[j] - s * ds[j]; S[j] = c * ds[j] + s * dc[j]; }
        }
        this.cnt += n; if (this.cnt >= 2048) this.finish();
    }
}
class IqClean extends AudioWorkletProcessor {
    constructor(opt) {
        super(); this.p = Object.assign({ led: false, nb: 0 }, (opt && opt.processorOptions) || {}); this.B = 1024; this.bi = new Float32Array(this.B); this.bq = new Float32Array(this.B); this.oi = new Float32Array(this.B); this.oq = new Float32Array(this.B); this.k = 0; this.x = new Float32Array(128); this.y = new Float32Array(128); this.t = 0;
        this.port.onmessage = e => { if (e.data.port) { this.w = e.data.port; this.w.onmessage = m => { if (this.comb) this.comb.result(m.data.r); }; } else Object.assign(this.p, e.data); };
    }
    process(inputs, outputs) {
        const i = inputs[0], o = outputs[0]; if (!o || !o[0]) return true; const n = o[0].length, x = this.x, y = this.y; if (!i || !i[0]) { o[0].fill(0); if (o[1]) o[1].fill(0); return true; }
        x.set(i[0]); y.set(i[1] || i[0]);
        if (this.p.led) { if (!this.comb) this.comb = new CombCanceller(sampleRate); this.comb.process(x, y, n, (re, im) => { if (this.w) this.w.postMessage({ re, im, fs: sampleRate }, [re.buffer, im.buffer]); }); } else this.comb = null;
        if (this.p.nb) {
            if (!this.blank) { this.blank = new ImpulseBlanker(this.B); this.k = 0; this.oi.fill(0); this.oq.fill(0); }
            for (let s = 0; s < n; s++) { const k = this.k; this.bi[k] = x[s]; this.bq[k] = y[s]; x[s] = this.oi[k]; y[s] = this.oq[k]; if (++this.k === this.B) { this.k = 0; this.blank.process(this.bi, this.bq, this.p.nb); this.pulses = (this.pulses || 0) + this.blank.pulses; this.oi.set(this.bi); this.oq.set(this.bq); } }
        } else this.blank = null;
        o[0].set(x); if (o[1]) o[1].set(y);
        if ((this.t += n) >= 24000) { this.t = 0; this.port.postMessage({ lines: this.comb ? this.comb.lines.length : 0, f0: this.comb ? this.comb.f0 : 0, pulses: this.pulses || 0 }); this.pulses = 0; }
        return true;
    }
}
registerProcessor('hf-iqclean', IqClean);
`;
