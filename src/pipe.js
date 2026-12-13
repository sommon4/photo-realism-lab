'use strict';
/* Photo Realism Lab — processing engine. Runs in a Web Worker (or on the main thread as a fallback).
   Input: RGBA pixels + params. Output: RGBA pixels.
   Order follows a camera: scene/tone -> lens -> sensor -> in-camera processing -> print/film look. */

var LIN_N = 4096, TOLIN = new Float32Array(LIN_N + 2), TOSRGB = new Float32Array(LIN_N + 2);
(function () {
  for (var i = 0; i <= LIN_N + 1; i++) {
    var c = Math.min(1, i / LIN_N);
    TOLIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    TOSRGB[i] = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }
})();
function lut(T, v) { if (v <= 0) return 0; if (v >= 1) return 1; var f = v * LIN_N, i = f | 0; return T[i] + (T[i + 1] - T[i]) * (f - i); }

function mulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/* Approximate unit Gaussian (Irwin–Hall, 4 uniforms): fast and smooth enough for image noise. */
function gaussField(n, rnd) {
  var a = new Float32Array(n);
  for (var i = 0; i < n; i++) a[i] = (rnd() + rnd() + rnd() + rnd() - 2) * 1.7320508;
  return a;
}
function normalizeStd(a) {
  var n = a.length, s = 0, s2 = 0, i;
  for (i = 0; i < n; i++) { s += a[i]; s2 += a[i] * a[i]; }
  var m = s / n, sd = Math.sqrt(Math.max(1e-12, s2 / n - m * m)), k = 1 / sd;
  for (i = 0; i < n; i++) a[i] = (a[i] - m) * k;
}
function clampi(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/* ---------- blur ---------- */
function boxH(src, dst, w, h, r) {
  var inv = 1 / (2 * r + 1);
  for (var y = 0; y < h; y++) {
    var o = y * w, acc = 0, k;
    for (k = -r; k <= r; k++) acc += src[o + clampi(k, 0, w - 1)];
    for (var x = 0; x < w; x++) {
      dst[o + x] = acc * inv;
      var xa = x + r + 1; if (xa > w - 1) xa = w - 1;
      var xs = x - r; if (xs < 0) xs = 0;
      acc += src[o + xa] - src[o + xs];
    }
  }
}
function boxV(src, dst, w, h, r) {
  var inv = 1 / (2 * r + 1);
  for (var x = 0; x < w; x++) {
    var acc = 0, k;
    for (k = -r; k <= r; k++) acc += src[clampi(k, 0, h - 1) * w + x];
    for (var y = 0; y < h; y++) {
      dst[y * w + x] = acc * inv;
      var ya = y + r + 1; if (ya > h - 1) ya = h - 1;
      var ys = y - r; if (ys < 0) ys = 0;
      acc += src[ya * w + x] - src[ys * w + x];
    }
  }
}
function tap3(ch, tmp, w, h, a) {
  var b = 1 - 2 * a, x, y, o;
  for (y = 0; y < h; y++) { o = y * w; for (x = 0; x < w; x++) tmp[o + x] = ch[o + (x > 0 ? x - 1 : 0)] * a + ch[o + x] * b + ch[o + (x < w - 1 ? x + 1 : x)] * a; }
  for (y = 0; y < h; y++) { o = y * w; var up = (y > 0 ? y - 1 : 0) * w, dn = (y < h - 1 ? y + 1 : y) * w; for (x = 0; x < w; x++) ch[o + x] = tmp[up + x] * a + tmp[o + x] * b + tmp[dn + x] * a; }
}
function gaussBlur(ch, w, h, sigma, tmp) {
  if (!(sigma > 0.25)) return;
  tmp = tmp || new Float32Array(w * h);
  if (sigma <= 0.9) { tap3(ch, tmp, w, h, sigma * sigma / 2); return; }
  var n = 3, wIdeal = Math.sqrt((12 * sigma * sigma / n) + 1), wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  var wu = wl + 2, m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  for (var i = 0; i < n; i++) { var r = ((i < m ? wl : wu) - 1) / 2; if (r < 1) continue; boxH(ch, tmp, w, h, r); boxV(tmp, ch, w, h, r); }
}

/* ---------- resampling ---------- */
function lanczosWeights(sn, dn) {
  var a = 3, taps = 6, idx = new Int32Array(dn * taps), wt = new Float32Array(dn * taps), ratio = sn / dn;
  for (var d = 0; d < dn; d++) {
    var c = (d + 0.5) * ratio - 0.5, base = Math.floor(c) - 2, sum = 0;
    for (var t = 0; t < taps; t++) {
      var s = base + t, x = c - s, wv;
      if (x === 0) wv = 1; else if (Math.abs(x) >= a) wv = 0; else { var px = Math.PI * x; wv = a * Math.sin(px) * Math.sin(px / a) / (px * px); }
      idx[d * taps + t] = clampi(s, 0, sn - 1); wt[d * taps + t] = wv; sum += wv;
    }
    for (t = 0; t < taps; t++) wt[d * taps + t] /= sum;
  }
  return { idx: idx, wt: wt };
}
function lanczosResize(ch, sw, sh, dw, dh) {
  var H = lanczosWeights(sw, dw), V = lanczosWeights(sh, dh), tmp = new Float32Array(dw * sh), out = new Float32Array(dw * dh), x, y, t, acc;
  for (y = 0; y < sh; y++) { var so = y * sw, to = y * dw; for (x = 0; x < dw; x++) { acc = 0; for (t = 0; t < 6; t++) acc += ch[so + H.idx[x * 6 + t]] * H.wt[x * 6 + t]; tmp[to + x] = acc; } }
  for (y = 0; y < dh; y++) { for (x = 0; x < dw; x++) { acc = 0; for (t = 0; t < 6; t++) acc += tmp[V.idx[y * 6 + t] * dw + x] * V.wt[y * 6 + t]; out[y * dw + x] = acc; } }
  return out;
}
function bilin(ch, w, h, x, y) {
  if (x < 0) x = 0; else if (x > w - 1) x = w - 1;
  if (y < 0) y = 0; else if (y > h - 1) y = h - 1;
  var x0 = x | 0, y0 = y | 0, x1 = x0 < w - 1 ? x0 + 1 : x0, y1 = y0 < h - 1 ? y0 + 1 : y0, fx = x - x0, fy = y - y0;
  var a = ch[y0 * w + x0], b = ch[y0 * w + x1], c = ch[y1 * w + x0], d = ch[y1 * w + x1];
  return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
}
function downsample(ch, w, h, f) {
  var dw = Math.max(1, Math.floor(w / f)), dh = Math.max(1, Math.floor(h / f)), out = new Float32Array(dw * dh), inv = 1 / (f * f);
  for (var y = 0; y < dh; y++) for (var x = 0; x < dw; x++) {
    var acc = 0; for (var j = 0; j < f; j++) for (var i = 0; i < f; i++) acc += ch[(y * f + j) * w + x * f + i];
    out[y * dw + x] = acc * inv;
  }
  return { a: out, w: dw, h: dh };
}
/* Low-res Gaussian field upsampled to full size: correlated "clumps" (grain, colour blotches). */
function clumpField(w, h, size, rnd) {
  if (size <= 1.05) { return gaussField(w * h, rnd); }
  var gw = Math.ceil(w / size) + 2, gh = Math.ceil(h / size) + 2, g = gaussField(gw * gh, rnd), out = new Float32Array(w * h), inv = 1 / size;
  for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) out[y * w + x] = bilin(g, gw, gh, x * inv + 0.5, y * inv + 0.5);
  normalizeStd(out);
  return out;
}

/* ---------- main ---------- */
function processImage(job) {
  var p = job.params, S = job.scale || 1, full = S >= 0.999, M = p.master == null ? 1 : p.master;
  var w = job.w, h = job.h, src = job.data, n = w * h, i, x, y;
  var rnd = mulberry32(job.seed >>> 0);
  var R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  for (i = 0; i < n; i++) { R[i] = src[i * 4] / 255; G[i] = src[i * 4 + 1] / 255; B[i] = src[i * 4 + 2] / 255; }

  /* 1. Upscale (Lanczos-3) + light detail recovery */
  if (p.upscale.on && job.upscale > 1.001) {
    var dw = Math.round(w * job.upscale), dh = Math.round(h * job.upscale);
    R = lanczosResize(R, w, h, dw, dh); G = lanczosResize(G, w, h, dw, dh); B = lanczosResize(B, w, h, dw, dh);
    w = dw; h = dh; n = w * h;
    var det = p.upscale.detail * M;
    if (det > 0) unsharpLuma(R, G, B, w, h, 1.0 * job.upscale * 0.6, det);
  }
  var tmp = new Float32Array(n);

  /* 2. Tone & colour (sRGB space) */
  if (p.tone.on) {
    var t = p.tone, ct = t.contrast * M, sat = t.saturation * M, temp = t.warmth * M, tint = t.tint * M, roll = t.rolloff * M, lift = t.lift * M;
    var kR = 1 + 0.08 * temp, kB = 1 - 0.08 * temp, kG = 1 - 0.05 * tint, knee = 1 - 0.45 * roll;
    for (i = 0; i < n; i++) {
      var r = R[i] * kR, g = G[i] * kG, b = B[i] * kB;
      var Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = Y + (r - Y) * (1 + sat); g = Y + (g - Y) * (1 + sat); b = Y + (b - Y) * (1 + sat);
      r = tone1(r, ct, knee, roll, lift); g = tone1(g, ct, knee, roll, lift); b = tone1(b, ct, knee, roll, lift);
      R[i] = r; G[i] = g; B[i] = b;
    }
  }

  /* to linear light */
  for (i = 0; i < n; i++) { R[i] = lut(TOLIN, R[i]); G[i] = lut(TOLIN, G[i]); B[i] = lut(TOLIN, B[i]); }

  /* 3. Lens: distortion + lateral chromatic aberration */
  if (p.lens.on && (Math.abs(p.lens.distortion) > 1e-4 || p.lens.ca > 1e-4)) {
    var k = p.lens.distortion * M, ca = p.lens.ca * M * 0.004; /* ca: 1.0 = 0.4% radial shift at the corners */
    var cx = (w - 1) / 2, cy = (h - 1) / 2, nr = Math.sqrt(cx * cx + cy * cy);
    var fEdge = Math.max(1, 1 + k) * (1 + ca), zoom = 1 / fEdge;
    var R2 = new Float32Array(n), G2 = new Float32Array(n), B2 = new Float32Array(n);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var dx = (x - cx) / nr, dy = (y - cy) / nr, rr = dx * dx + dy * dy, f = (1 + k * rr) * zoom, o = y * w + x;
      var fr = f * (1 + ca), fb = f * (1 - ca);
      R2[o] = bilin(R, w, h, cx + dx * nr * fr, cy + dy * nr * fr);
      G2[o] = bilin(G, w, h, cx + dx * nr * f, cy + dy * nr * f);
      B2[o] = bilin(B, w, h, cx + dx * nr * fb, cy + dy * nr * fb);
    }
    R = R2; G = G2; B = B2;
  }

  /* 4. Focus softness */
  if (p.blur.on && p.blur.defocus * M * S > 0.25) { var sg = p.blur.defocus * M * S; gaussBlur(R, w, h, sg, tmp); gaussBlur(G, w, h, sg, tmp); gaussBlur(B, w, h, sg, tmp); }

  /* 5. Motion blur (camera shake) */
  if (p.motion.on && p.motion.length * M * S >= 1) {
    var L = p.motion.length * M * S, ang = p.motion.angle * Math.PI / 180, ns = Math.max(2, Math.ceil(L) + 1);
    var sx = Math.cos(ang) * L / (ns - 1), sy = Math.sin(ang) * L / (ns - 1), ox = -sx * (ns - 1) / 2, oy = -sy * (ns - 1) / 2, invn = 1 / ns;
    var R3 = new Float32Array(n), G3 = new Float32Array(n), B3 = new Float32Array(n);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var ar = 0, ag = 0, ab = 0, px = x + ox, py = y + oy;
      for (var s = 0; s < ns; s++) { ar += bilin(R, w, h, px, py); ag += bilin(G, w, h, px, py); ab += bilin(B, w, h, px, py); px += sx; py += sy; }
      var oi = y * w + x; R3[oi] = ar * invn; G3[oi] = ag * invn; B3[oi] = ab * invn;
    }
    R = R3; G = G3; B = B3;
  }

  /* 6. Bloom / halation around highlights */
  if (p.bloom.on && p.bloom.amount * M > 0.001) {
    var thr = p.bloom.threshold, amt = p.bloom.amount * M, hal = p.bloom.halation;
    var tintR = 1, tintG = 1 - 0.6 * hal, tintB = 1 - 0.85 * hal, f4 = Math.max(1, Math.min(8, Math.round(4 * S)));
    var chans = [R, G, B], tints = [tintR, tintG, tintB];
    for (var c = 0; c < 3; c++) {
      var ch = chans[c], br = new Float32Array(n);
      for (i = 0; i < n; i++) { var Yl = 0.2126 * R[i] + 0.7152 * G[i] + 0.0722 * B[i]; br[i] = Yl > thr ? ch[i] * (Yl - thr) / Math.max(Yl, 1e-4) : 0; }
      var ds = downsample(br, w, h, f4); gaussBlur(ds.a, ds.w, ds.h, p.bloom.radius * S / f4);
      var kk = amt * tints[c] * 2.2, inv4 = 1 / f4;
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) ch[y * w + x] += kk * bilin(ds.a, ds.w, ds.h, x * inv4 - 0.5 + 0.5 * inv4, y * inv4 - 0.5 + 0.5 * inv4);
    }
  }

  /* 7. Vignetting (cos^4-style natural fall-off) */
  if (p.vignette.on && p.vignette.amount * M > 0.001) {
    var va = Math.min(0.95, p.vignette.amount * M), aa = Math.sqrt(1 / Math.sqrt(1 - va) - 1), vcx = (w - 1) / 2, vcy = (h - 1) / 2, vnr = Math.sqrt(vcx * vcx + vcy * vcy);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var vx = (x - vcx) / vnr, vy = (y - vcy) / vnr, q = 1 + (vx * vx + vy * vy) * aa * aa, fv = 1 / (q * q), vo = y * w + x;
      R[vo] *= fv; G[vo] *= fv; B[vo] *= fv;
    }
  }

  /* 8. Sensor: Bayer mosaic + shot/read noise (Brooks et al. 2019 noise model) + demosaic */
  var useBayer = p.bayer.on && S >= 0.75;
  var sens = p.sensor.on && p.sensor.gain * M > 0.001;
  var shot = 0, read = 0, gainK = 0;
  if (sens) {
    var tIso = (Math.log(p.sensor.iso) - Math.log(100)) / (Math.log(6400) - Math.log(100));
    var lshot = Math.log(1e-4) + clampi(tIso, 0, 1.2) * (Math.log(0.012) - Math.log(1e-4));
    shot = Math.exp(lshot); read = Math.exp(2.18 * lshot + 1.20);
    gainK = p.sensor.gain * M * Math.min(1, S * Math.max(1, 2 * p.sensor.size));
  }
  if (useBayer) {
    var mos = new Float32Array(n);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { var mi = y * w + x, ey = (y & 1) === 0, ex = (x & 1) === 0; mos[mi] = ey ? (ex ? R[mi] : G[mi]) : (ex ? G[mi] : B[mi]); }
    if (sens) {
      var nf = noiseField(w, h, p.sensor.size * S, rnd);
      for (i = 0; i < n; i++) { var v0 = mos[i]; mos[i] = v0 + Math.sqrt(Math.max(0, v0 * shot + read)) * nf[i] * gainK; }
    }
    demosaic(mos, R, G, B, w, h);
  } else if (sens) {
    var chroma = p.sensor.chroma, Ns = noiseField(w, h, p.sensor.size * S, rnd), Nr = noiseField(w, h, p.sensor.size * S + 1.5 * S, rnd), Nb = noiseField(w, h, p.sensor.size * S + 1.5 * S, rnd);
    var wl = Math.sqrt(1 - chroma * 0.7), wc = Math.sqrt(chroma * 0.7);
    for (i = 0; i < n; i++) {
      var sr = Math.sqrt(Math.max(0, R[i] * shot + read)) * gainK, sgg = Math.sqrt(Math.max(0, G[i] * shot + read)) * gainK, sb = Math.sqrt(Math.max(0, B[i] * shot + read)) * gainK;
      R[i] += sr * (Ns[i] * wl + Nr[i] * wc); G[i] += sgg * (Ns[i] * wl - (Nr[i] + Nb[i]) * wc * 0.5); B[i] += sb * (Ns[i] * wl + Nb[i] * wc);
    }
  }

  /* back to sRGB */
  for (i = 0; i < n; i++) { R[i] = lut(TOSRGB, R[i]); G[i] = lut(TOSRGB, G[i]); B[i] = lut(TOSRGB, B[i]); }

  /* 9. In-camera sharpening (luma unsharp mask; creates the faint halo phones add) */
  if (p.sharpen.on && p.sharpen.amount * M > 0.001) unsharpLuma(R, G, B, w, h, Math.max(0.5, p.sharpen.radius * S), p.sharpen.amount * M);

  /* 10. Film grain (luminance-weighted, clumped) */
  if (p.grain.on && p.grain.amount * M > 0.001) {
    var gsz = p.grain.size * S, gamp = p.grain.amount * M * 0.11 * Math.min(1, Math.max(gsz, S)), gcol = p.grain.color;
    var Gm = clumpField(w, h, Math.max(1, gsz), rnd), Gr = null, Gg = null, Gb = null;
    if (gcol > 0.01) { Gr = clumpField(w, h, Math.max(1, gsz), rnd); Gg = clumpField(w, h, Math.max(1, gsz), rnd); Gb = clumpField(w, h, Math.max(1, gsz), rnd); }
    var am = Math.sqrt(1 - gcol), ac = Math.sqrt(gcol);
    for (i = 0; i < n; i++) {
      var Yg = 0.2126 * R[i] + 0.7152 * G[i] + 0.0722 * B[i]; if (Yg < 0) Yg = 0; if (Yg > 1) Yg = 1;
      var wgt = gamp * (0.3 + 0.7 * 4 * Yg * (1 - Yg)), base = Gm[i] * am;
      if (Gr) { R[i] += wgt * (base + Gr[i] * ac); G[i] += wgt * (base + Gg[i] * ac); B[i] += wgt * (base + Gb[i] * ac); }
      else { var d = wgt * base; R[i] += d; G[i] += d; B[i] += d; }
    }
  }

  /* 11. Halftone print screen */
  if (p.halftone.on && p.halftone.mix * M > 0.001) halftone(R, G, B, w, h, Math.max(2, p.halftone.cell * S), p.halftone.mode, Math.min(1, p.halftone.mix * M));

  /* 12. Dither / bit-depth */
  var doDither = p.dither.on && p.dither.mix * M > 0.001;
  var BAY8 = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
  var out = new Uint8ClampedArray(n * 4), lv = Math.max(2, p.dither.levels | 0) - 1, dmix = Math.min(1, p.dither.mix * M), ordered = p.dither.pattern === 'ordered';
  for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
    var oo = y * w + x, rv = R[oo], gv = G[oo], bv = B[oo];
    if (doDither) {
      var th = ordered ? (BAY8[(y & 7) * 8 + (x & 7)] + 0.5) / 64 : rnd();
      rv += (Math.floor(clamp01(rv) * lv + th) / lv - rv) * dmix;
      gv += (Math.floor(clamp01(gv) * lv + (ordered ? th : rnd())) / lv - gv) * dmix;
      bv += (Math.floor(clamp01(bv) * lv + (ordered ? th : rnd())) / lv - bv) * dmix;
    }
    out[oo * 4] = rv * 255 + 0.5; out[oo * 4 + 1] = gv * 255 + 0.5; out[oo * 4 + 2] = bv * 255 + 0.5; out[oo * 4 + 3] = 255;
  }
  return { w: w, h: h, data: out };
}
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function tone1(v, ct, knee, roll, lift) {
  if (ct >= 0) { var c = clamp01(v), sm = c * c * (3 - 2 * c); v = v + (sm - c) * ct * 2; }
  else v = v + (0.5 - v) * (-ct);
  if (roll > 0 && v > knee) { var span = 1 - knee; v = knee + span * Math.tanh((v - knee) / span) * 1.0; }
  return lift + v * (1 - lift);
}
function noiseField(w, h, size, rnd) {
  var f = gaussField(w * h, rnd);
  if (size > 0.3) { gaussBlur(f, w, h, size); normalizeStd(f); }
  return f;
}
function unsharpLuma(R, G, B, w, h, radius, amount) {
  var n = w * h, Y = new Float32Array(n), Yb, i;
  for (i = 0; i < n; i++) Y[i] = 0.2126 * R[i] + 0.7152 * G[i] + 0.0722 * B[i];
  Yb = Float32Array.from(Y); gaussBlur(Yb, w, h, radius);
  for (i = 0; i < n; i++) { var d = (Y[i] - Yb[i]) * amount; R[i] += d; G[i] += d; B[i] += d; }
}
function demosaic(m, R, G, B, w, h) {
  function M(x, y) { if (x < 0) x = 1; else if (x > w - 1) x = w - 2 < 0 ? 0 : w - 2; if (y < 0) y = 1; else if (y > h - 1) y = h - 2 < 0 ? 0 : h - 2; return m[y * w + x]; }
  for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
    var o = y * w + x, v = m[o], ey = (y & 1) === 0, ex = (x & 1) === 0;
    var cross = (M(x - 1, y) + M(x + 1, y) + M(x, y - 1) + M(x, y + 1)) * 0.25, diag = (M(x - 1, y - 1) + M(x + 1, y - 1) + M(x - 1, y + 1) + M(x + 1, y + 1)) * 0.25;
    var hz = (M(x - 1, y) + M(x + 1, y)) * 0.5, vt = (M(x, y - 1) + M(x, y + 1)) * 0.5;
    if (ey && ex) { R[o] = v; G[o] = cross; B[o] = diag; }
    else if (!ey && !ex) { B[o] = v; G[o] = cross; R[o] = diag; }
    else if (ey) { G[o] = v; R[o] = hz; B[o] = vt; }
    else { G[o] = v; B[o] = hz; R[o] = vt; }
  }
}
function halftone(R, G, B, w, h, cell, mode, mix) {
  var n = w * h, i, x, y;
  var chans, angles;
  if (mode === 'mono') {
    var K = new Float32Array(n); for (i = 0; i < n; i++) K[i] = 1 - clamp01(0.2126 * R[i] + 0.7152 * G[i] + 0.0722 * B[i]);
    chans = [K]; angles = [45];
  } else {
    var C = new Float32Array(n), Mg = new Float32Array(n), Ye = new Float32Array(n), Kk = new Float32Array(n);
    for (i = 0; i < n; i++) { var r = clamp01(R[i]), g = clamp01(G[i]), b = clamp01(B[i]), k = 1 - Math.max(r, g, b), d = 1 - k || 1; Kk[i] = k * 0.85; C[i] = (1 - r - k) / d; Mg[i] = (1 - g - k) / d; Ye[i] = (1 - b - k) / d; }
    chans = [C, Mg, Ye, Kk]; angles = [15, 75, 0, 45];
  }
  var ink = [];
  for (var c = 0; c < chans.length; c++) {
    var src = chans[c], dst = new Float32Array(n), a = angles[c] * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var u = x * ca + y * sa, v = -x * sa + y * ca;
      var cu = (Math.floor(u / cell) + 0.5) * cell, cv = (Math.floor(v / cell) + 0.5) * cell;
      var px = cu * ca - cv * sa, py = cu * sa + cv * ca;
      var cov = clamp01(src[clampi(Math.round(py), 0, h - 1) * w + clampi(Math.round(px), 0, w - 1)]);
      var rad = cell * Math.sqrt(cov / Math.PI) * 1.05, du = u - cu, dv = v - cv, dist = Math.sqrt(du * du + dv * dv);
      dst[y * w + x] = clamp01(rad - dist + 0.5);
    }
    ink.push(dst);
  }
  for (i = 0; i < n; i++) {
    var hr, hg, hb;
    if (mode === 'mono') { hr = hg = hb = 1 - ink[0][i]; }
    else { var kk = 1 - ink[3][i]; hr = (1 - ink[0][i]) * kk; hg = (1 - ink[1][i]) * kk; hb = (1 - ink[2][i]) * kk; hr = 0.02 + hr * 0.96; hg = 0.02 + hg * 0.95; hb = 0.03 + hb * 0.92; }
    R[i] += (hr - R[i]) * mix; G[i] += (hg - G[i]) * mix; B[i] += (hb - B[i]) * mix;
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = function (e) {
    var j = e.data;
    try {
      var t0 = Date.now(), r = processImage(j);
      self.postMessage({ id: j.id, w: r.w, h: r.h, data: r.data, ms: Date.now() - t0 }, [r.data.buffer]);
    } catch (err) { self.postMessage({ id: j.id, error: String(err && err.message || err) }); }
  };
}
