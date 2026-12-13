(function () {
'use strict';
var $ = function (s, r) { return (r || document).querySelector(s); };
var PIPE_SRC = document.getElementById('pipe-src').textContent;
var MAX_OUT_PX = 24e6;

/* ---------------- settings schema ---------------- */
var SCHEMA = [
  { key: 'screenshot', title: 'Screenshot first', sub: 'Start from a screen-size copy', fields: [
    { k: 'size', label: 'Screen', type: 'select', options: [['1280', '1280 px wide'], ['1920', '1920 px (Full HD)'], ['2560', '2560 px (QHD)'], ['3840', '3840 px (4K)'], ['device', 'This screen']] }],
    note: 'Redraws each photo the way a full-screen screenshot would capture it, then every other step works on that copy. Resolution drops to the screen size; small photos are not enlarged.' },
  { key: 'upscale', title: 'Upscale', sub: 'Lanczos resample', fields: [
    { k: 'factor', label: 'Factor', type: 'select', options: [['1.5', '1.5×'], ['2', '2×'], ['3', '3×'], ['4', '4×']] },
    { k: 'detail', label: 'Detail', min: 0, max: 1, step: 0.05 }],
    note: 'Classic resampling plus light sharpening, not AI super-resolution. Output is capped at 24 MP.' },
  { key: 'tone', title: 'Tone and colour', sub: 'Tame the too-clean AI look', fields: [
    { k: 'contrast', label: 'Contrast', min: -0.5, max: 0.5, step: 0.01 },
    { k: 'saturation', label: 'Saturation', min: -0.6, max: 0.4, step: 0.01 },
    { k: 'warmth', label: 'Warmth', min: -1, max: 1, step: 0.05 },
    { k: 'tint', label: 'Green–magenta', min: -1, max: 1, step: 0.05 },
    { k: 'rolloff', label: 'Highlight roll-off', min: 0, max: 1, step: 0.05 },
    { k: 'lift', label: 'Lift blacks', min: 0, max: 0.1, step: 0.005 }] },
  { key: 'lens', title: 'Lens distortion', sub: 'Barrel / pincushion and colour fringing', fields: [
    { k: 'distortion', label: 'Distortion', min: -0.2, max: 0.2, step: 0.005, hint: 'Below 0 = barrel, above 0 = pincushion' },
    { k: 'ca', label: 'Colour fringe', min: 0, max: 3, step: 0.05 }] },
  { key: 'vignette', title: 'Vignetting', sub: 'Darker corners', fields: [
    { k: 'amount', label: 'Amount', min: 0, max: 0.8, step: 0.01 }] },
  { key: 'blur', title: 'Focus softness', sub: 'Slight lens blur', fields: [
    { k: 'defocus', label: 'Radius (px)', min: 0, max: 4, step: 0.05 }] },
  { key: 'motion', title: 'Motion blur', sub: 'Hand shake', fields: [
    { k: 'length', label: 'Length (px)', min: 0, max: 40, step: 0.5 },
    { k: 'angle', label: 'Angle (°)', min: 0, max: 180, step: 1 }] },
  { key: 'bloom', title: 'Bloom and halation', sub: 'Glow around bright areas', fields: [
    { k: 'amount', label: 'Amount', min: 0, max: 1, step: 0.01 },
    { k: 'threshold', label: 'Threshold', min: 0.3, max: 0.95, step: 0.01 },
    { k: 'radius', label: 'Radius (px)', min: 2, max: 60, step: 1 },
    { k: 'halation', label: 'Red halation', min: 0, max: 1, step: 0.05 }] },
  { key: 'bayer', title: 'Bayer sensor pattern', sub: 'RGGB colour filter + demosaic', fields: [],
    note: 'Passes each pixel through a camera colour filter and rebuilds colour. Sensor noise then gets real camera structure. Visible at 100%.' },
  { key: 'sensor', title: 'Sensor noise', sub: 'Shot + read noise by ISO', fields: [
    { k: 'iso', label: 'ISO', type: 'select', options: [['100', '100'], ['200', '200'], ['400', '400'], ['800', '800'], ['1600', '1600'], ['3200', '3200'], ['6400', '6400']] },
    { k: 'gain', label: 'Strength', min: 0, max: 2, step: 0.05 },
    { k: 'chroma', label: 'Colour noise', min: 0, max: 1, step: 0.05 },
    { k: 'size', label: 'Clump size', min: 0, max: 2, step: 0.05 }],
    note: 'Noise grows with brightness, as on a real sensor (model from Brooks et al., CVPR 2019).' },
  { key: 'sharpen', title: 'In-camera sharpening', sub: 'Phone-style edge halo', fields: [
    { k: 'amount', label: 'Amount', min: 0, max: 2, step: 0.05 },
    { k: 'radius', label: 'Radius (px)', min: 0.5, max: 3, step: 0.1 }] },
  { key: 'grain', title: 'Film grain', sub: 'Clumped, strongest in midtones', fields: [
    { k: 'amount', label: 'Amount', min: 0, max: 1, step: 0.01 },
    { k: 'size', label: 'Grain size', min: 1, max: 4, step: 0.1 },
    { k: 'color', label: 'Colour grain', min: 0, max: 1, step: 0.05 }] },
  { key: 'halftone', title: 'Halftone', sub: 'Printed dot screen', fields: [
    { k: 'mode', label: 'Screen', type: 'select', options: [['cmyk', 'CMYK (colour print)'], ['mono', 'Black ink only']] },
    { k: 'cell', label: 'Dot size (px)', min: 3, max: 16, step: 0.5 },
    { k: 'mix', label: 'Mix', min: 0, max: 1, step: 0.01 }] },
  { key: 'dither', title: 'Dither', sub: 'Lower bit depth with dithering', fields: [
    { k: 'levels', label: 'Levels', min: 4, max: 128, step: 1 },
    { k: 'pattern', label: 'Pattern', type: 'select', options: [['noise', 'Random'], ['ordered', 'Ordered (Bayer 8×8)']] },
    { k: 'mix', label: 'Mix', min: 0, max: 1, step: 0.01 }] },
  { key: 'jpeg', title: 'JPEG re-save', sub: 'Compression like a shared photo', fields: [
    { k: 'quality', label: 'Quality', min: 0.5, max: 0.98, step: 0.01 },
    { k: 'passes', label: 'Times saved', min: 1, max: 3, step: 1 }],
    note: 'Block artefacts show in the 100% view and in exports.' }
];

var BASE = {
  master: 1, seed: 1234,
  screenshot: { on: false, size: '1920' },
  upscale: { on: false, factor: '2', detail: 0.35 },
  tone: { on: false, contrast: 0, saturation: 0, warmth: 0, tint: 0, rolloff: 0, lift: 0 },
  lens: { on: false, distortion: 0, ca: 0 },
  vignette: { on: false, amount: 0 },
  blur: { on: false, defocus: 0 },
  motion: { on: false, length: 0, angle: 12 },
  bloom: { on: false, amount: 0, threshold: 0.75, radius: 18, halation: 0 },
  bayer: { on: false },
  sensor: { on: false, iso: '400', gain: 1, chroma: 0.4, size: 0.3 },
  sharpen: { on: false, amount: 0, radius: 1 },
  grain: { on: false, amount: 0, size: 1.5, color: 0.15 },
  halftone: { on: false, mode: 'cmyk', cell: 6, mix: 0 },
  dither: { on: false, levels: 64, pattern: 'noise', mix: 1 },
  jpeg: { on: false, quality: 0.88, passes: 1 }
};
var PRESETS = {
  natural: { label: 'Natural camera (subtle)', set: {
    tone: { on: true, contrast: 0.04, saturation: -0.06, rolloff: 0.25, lift: 0.01 },
    lens: { on: true, distortion: -0.02, ca: 0.5 }, vignette: { on: true, amount: 0.16 },
    bayer: { on: true }, sensor: { on: true, iso: '400', gain: 1, chroma: 0.35, size: 0.25 },
    sharpen: { on: true, amount: 0.3, radius: 1 }, grain: { on: true, amount: 0.06, size: 1.2, color: 0.1 },
    jpeg: { on: true, quality: 0.9, passes: 1 } } },
  phone: { label: 'Phone snapshot', set: {
    tone: { on: true, contrast: 0.08, saturation: -0.03, rolloff: 0.4, lift: 0 },
    lens: { on: true, distortion: -0.035, ca: 0.8 }, vignette: { on: true, amount: 0.2 },
    bayer: { on: true }, sensor: { on: true, iso: '800', gain: 0.9, chroma: 0.4, size: 0.5 },
    sharpen: { on: true, amount: 0.6, radius: 0.9 }, jpeg: { on: true, quality: 0.85, passes: 2 } } },
  lowlight: { label: 'Low-light phone', set: {
    tone: { on: true, contrast: -0.05, saturation: -0.12, warmth: 0.25, rolloff: 0.5, lift: 0.025 },
    lens: { on: true, distortion: -0.03, ca: 1 }, vignette: { on: true, amount: 0.3 },
    motion: { on: true, length: 3, angle: 20 }, bloom: { on: true, amount: 0.18, threshold: 0.7, radius: 22, halation: 0.1 },
    bayer: { on: true }, sensor: { on: true, iso: '3200', gain: 1, chroma: 0.7, size: 0.9 },
    sharpen: { on: true, amount: 0.55, radius: 1.1 }, jpeg: { on: true, quality: 0.8, passes: 2 } } },
  dslr: { label: 'DSLR, clean light', set: {
    tone: { on: true, contrast: 0.02, saturation: -0.04, rolloff: 0.3 },
    lens: { on: true, distortion: -0.012, ca: 0.35 }, vignette: { on: true, amount: 0.12 },
    blur: { on: true, defocus: 0.35 }, bayer: { on: true }, sensor: { on: true, iso: '200', gain: 1, chroma: 0.25, size: 0.2 },
    sharpen: { on: true, amount: 0.25, radius: 1.2 }, jpeg: { on: true, quality: 0.93, passes: 1 } } },
  film: { label: '35 mm film', set: {
    tone: { on: true, contrast: 0.12, saturation: -0.14, warmth: 0.15, tint: -0.1, rolloff: 0.6, lift: 0.03 },
    lens: { on: true, distortion: -0.015, ca: 0.3 }, vignette: { on: true, amount: 0.3 },
    blur: { on: true, defocus: 0.5 }, bloom: { on: true, amount: 0.2, threshold: 0.72, radius: 16, halation: 0.7 },
    grain: { on: true, amount: 0.32, size: 1.7, color: 0.2 }, jpeg: { on: true, quality: 0.92, passes: 1 } } },
  print: { label: 'Old magazine print', set: {
    tone: { on: true, contrast: 0.1, saturation: -0.22, warmth: 0.3, rolloff: 0.5, lift: 0.05 },
    vignette: { on: true, amount: 0.2 }, blur: { on: true, defocus: 0.6 },
    halftone: { on: true, mode: 'cmyk', cell: 5, mix: 0.35 }, grain: { on: true, amount: 0.15, size: 2, color: 0 },
    jpeg: { on: true, quality: 0.88, passes: 1 } } },
  screen: { label: 'Screenshot + phone look', set: {
    screenshot: { on: true, size: '1920' }, upscale: { on: true, factor: '2', detail: 0.35 },
    tone: { on: true, contrast: 0.05, saturation: -0.05, rolloff: 0.3, lift: 0.01 },
    lens: { on: true, distortion: -0.02, ca: 0.5 }, vignette: { on: true, amount: 0.15 },
    bayer: { on: true }, sensor: { on: true, iso: '400', gain: 1, chroma: 0.35, size: 0.3 },
    sharpen: { on: true, amount: 0.35, radius: 1 }, grain: { on: true, amount: 0.05, size: 1.2, color: 0.1 },
    jpeg: { on: true, quality: 0.88, passes: 2 } } },
  none: { label: 'Everything off', set: {} }
};
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function buildPreset(name) {
  var p = clone(BASE), s = PRESETS[name].set;
  Object.keys(s).forEach(function (k) { Object.assign(p[k], s[k]); });
  return p;
}

/* ---------------- state ---------------- */
var ST = { imgs: [], cur: -1, view: 'split', zoom: 'fit', split: 0.5, preset: 'natural', P: buildPreset('natural'), exp: { format: 'image/jpeg', quality: 0.92, suffix: '_real' } };
try {
  var saved = JSON.parse(localStorage.getItem('prl-settings') || 'null');
  if (saved && saved.P) { var merged = clone(BASE); Object.keys(merged).forEach(function (k) { if (saved.P[k] != null) { if (typeof merged[k] === 'object') Object.assign(merged[k], saved.P[k]); else merged[k] = saved.P[k]; } }); ST.P = merged; ST.preset = saved.preset || 'custom'; if (saved.exp) Object.assign(ST.exp, saved.exp); }
} catch (e) { /* storage unavailable */ }
function persist() { try { localStorage.setItem('prl-settings', JSON.stringify({ P: ST.P, preset: ST.preset, exp: ST.exp })); } catch (e) { } }

/* ---------------- worker ---------------- */
var worker = null, jobSeq = 0, pending = {}, fallbackFn = null;
try {
  worker = new Worker(URL.createObjectURL(new Blob([PIPE_SRC], { type: 'text/javascript' })));
  worker.onmessage = function (e) { var d = e.data, cb = pending[d.id]; delete pending[d.id]; if (cb) d.error ? cb.reject(new Error(d.error)) : cb.resolve(d); };
  worker.onerror = function (e) { console.warn('Worker failed, using main thread', e.message); worker = null; Object.keys(pending).forEach(function (k) { var j = pending[k]; delete pending[k]; runLocal(j.job).then(j.resolve, j.reject); }); };
} catch (e) { worker = null; }
function runLocal(job) {
  return new Promise(function (res, rej) {
    setTimeout(function () {
      try { if (!fallbackFn) fallbackFn = new Function(PIPE_SRC + '\nreturn processImage;')(); var t0 = performance.now(), r = fallbackFn(job); res({ w: r.w, h: r.h, data: r.data, ms: Math.round(performance.now() - t0) }); } catch (err) { rej(err); }
    }, 0);
  });
}
function runPipe(job) {
  job.id = ++jobSeq;
  if (!worker) return runLocal(job);
  return new Promise(function (res, rej) { pending[job.id] = { resolve: res, reject: rej, job: job }; worker.postMessage(job, [job.data.buffer]); });
}

/* ---------------- helpers ---------------- */
function hashStr(s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function imgSeed(img) { return hashStr(ST.P.seed + '|' + img.name + '|' + img.uid); }
function toast(msg) { var t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('on'); }, 2600); }
function fmtBytes(b) { if (b < 1024) return b + ' bytes'; return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB'; }
function mk(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function ctx2(c) { return c.getContext('2d', { willReadFrequently: true }); }
function drawScaled(src, w, h) { var c = mk(w, h), x = ctx2(c); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h); return c; }
function toBlob(c, type, q) { return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res(b) : rej(new Error('Encoding failed')); }, type, q); }); }
function loadBlobImage(blob) {
  if (window.createImageBitmap) return createImageBitmap(blob);
  return new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej; im.src = URL.createObjectURL(blob); });
}
function safeName(name) {
  var base = name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} ._-]+/gu, '_').replace(/_+/g, '_').trim();
  return base || 'photo';
}

/* base source: original, or "screenshot" copy at screen size */
function screenBox(size) {
  if (size === 'device') { var d = window.devicePixelRatio || 1, a = Math.round(screen.width * d), b = Math.round(screen.height * d); return [Math.max(a, b), Math.min(a, b)]; }
  var W = +size; return [W, Math.round(W * 9 / 16)];
}
function baseSource(img) {
  var P = ST.P;
  if (!P.screenshot.on) return { src: img.bmp, w: img.w, h: img.h };
  var key = 'ss' + P.screenshot.size;
  if (img.baseKey !== key) {
    var box = screenBox(P.screenshot.size), s = Math.min(1, box[0] / img.w, box[1] / img.h);
    var w = Math.max(1, Math.round(img.w * s)), h = Math.max(1, Math.round(img.h * s));
    /* screenshot = pixels as shown on screen: resample, flatten on black like a full-screen viewer, drop the file */
    var c = mk(w, h), x = ctx2(c); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(img.bmp, 0, 0, w, h);
    img.baseKey = key; img.base = { src: c, w: w, h: h };
  }
  return img.base;
}
function outDims(b) {
  var up = ST.P.upscale.on ? parseFloat(ST.P.upscale.factor) : 1;
  if (b.w * b.h * up * up > MAX_OUT_PX) up = Math.max(1, Math.sqrt(MAX_OUT_PX / (b.w * b.h)));
  return { up: up, w: Math.round(b.w * up), h: Math.round(b.h * up) };
}
function jobParams() { var p = clone(ST.P); p.sensor.iso = +p.sensor.iso; p.dither.levels = +p.dither.levels; return p; }

async function jpegPasses(c, P) {
  if (!P.jpeg.on) return c;
  var x = ctx2(c);
  for (var i = 0; i < (P.jpeg.passes | 0); i++) {
    var q = Math.max(0.3, P.jpeg.quality - i * 0.03);
    var bm = await loadBlobImage(await toBlob(c, 'image/jpeg', q));
    x.drawImage(bm, 0, 0);
    if (bm.close) bm.close();
  }
  return c;
}

/* full-resolution render, used for 100% view and export */
async function renderFull(img) {
  var b = baseSource(img), d = outDims(b);
  var data = ctx2(b.src instanceof HTMLCanvasElement ? b.src : drawScaled(b.src, b.w, b.h)).getImageData(0, 0, b.w, b.h).data;
  var r = await runPipe({ w: b.w, h: b.h, data: data, params: jobParams(), seed: imgSeed(img), upscale: d.up, scale: 1 });
  var c = mk(r.w, r.h); ctx2(c).putImageData(new ImageData(r.data, r.w, r.h), 0, 0);
  await jpegPasses(c, ST.P);
  return { canvas: c, ms: r.ms, b: b, d: d };
}

/* ---------------- metadata scan ---------------- */
var HINTS = [
  [/c2pa/i, 'C2PA Content Credentials manifest', true],
  [/compositeWithTrainedAlgorithmicMedia/, 'IPTC source type: composite with generative AI', true],
  [/(?<!composite[Ww]ith)trainedAlgorithmicMedia/, 'IPTC source type: made by generative AI', true],
  [/OpenAI|ChatGPT|DALL[·\-\s]?E/i, 'Mentions OpenAI / ChatGPT / DALL·E', true],
  [/Midjourney/i, 'Mentions Midjourney', true],
  [/ComfyUI|"class_type"\s*:/, 'ComfyUI workflow data', true],
  [/Steps: \d+, Sampler:|Stable Diffusion|sd_model/i, 'Stable Diffusion generation settings', true],
  [/Adobe Firefly|Firefly/i, 'Mentions Adobe Firefly', true],
  [/Google (?:AI|Gemini|Imagen)|Imagen \d|Gemini/i, 'Mentions Google Gemini / Imagen', true],
  [/NovelAI/i, 'Mentions NovelAI', true],
  [/black-forest-labs|FLUX\.1/i, 'Mentions FLUX', true],
  [/Made with Google AI|SynthID/i, 'Mentions SynthID / Google AI label', true]
];
function u8str(a, s, e) { var o = ''; for (var i = s; i < e && i < a.length; i++) o += String.fromCharCode(a[i]); return o; }
function readExif(a, start, len) {
  var out = {};
  try {
    var le = a[start] === 0x49, dv = new DataView(a.buffer, a.byteOffset + start, Math.min(len, a.length - start));
    var g16 = function (o) { return dv.getUint16(o, le); }, g32 = function (o) { return dv.getUint32(o, le); };
    var ifd = g32(4), cnt = g16(ifd), names = { 0x010F: 'Camera make', 0x0110: 'Camera model', 0x0131: 'Software', 0x013B: 'Artist', 0x010E: 'Description', 0x0132: 'Date' };
    for (var i = 0; i < cnt && i < 200; i++) {
      var e = ifd + 2 + i * 12, tag = g16(e), type = g16(e + 2), n = g32(e + 4);
      if (names[tag] && type === 2) { var off = n <= 4 ? e + 8 : g32(e + 8), s = ''; for (var j = 0; j < n - 1 && off + j < dv.byteLength; j++) s += String.fromCharCode(dv.getUint8(off + j)); out[names[tag]] = s.trim(); }
    }
  } catch (e) { }
  return out;
}
function scanMeta(buf) {
  var a = new Uint8Array(buf), items = [], fmt = 'Unknown', exif = {};
  if (a[0] === 0x89 && a[1] === 0x50) {
    fmt = 'PNG'; var p = 8;
    while (p + 8 <= a.length) {
      var len = (a[p] << 24 | a[p + 1] << 16 | a[p + 2] << 8 | a[p + 3]) >>> 0, type = u8str(a, p + 4, p + 8), d = p + 8;
      if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
        var z = d; while (z < d + len && a[z] !== 0) z++;
        var key = u8str(a, d, z), val = type === 'tEXt' ? u8str(a, z + 1, Math.min(d + len, z + 400)) : (type === 'zTXt' ? '(compressed)' : u8str(a, z + 1, Math.min(d + len, z + 400)).replace(/^[\x00-\x01]{2}[^\x00]*\x00[^\x00]*\x00/, ''));
        items.push({ label: 'PNG text "' + key + '"', detail: val, ai: /^(parameters|prompt|workflow)$/i.test(key) });
      } else if (type === 'eXIf') { items.push({ label: 'EXIF block', detail: '' }); exif = readExif(a, d, len); }
      else if (type === 'caBX') items.push({ label: 'C2PA manifest (caBX chunk)', detail: fmtBytes(len), ai: true });
      else if (type === 'iCCP') items.push({ label: 'ICC colour profile', detail: '' });
      if (type === 'IEND') break;
      p = d + len + 4;
    }
  } else if (a[0] === 0xFF && a[1] === 0xD8) {
    fmt = 'JPEG'; var q = 2;
    while (q + 4 <= a.length && a[q] === 0xFF) {
      var m = a[q + 1]; if (m === 0xD9 || m === 0xDA) break;
      var L = a[q + 2] << 8 | a[q + 3], s = q + 4;
      if (m === 0xE1 && u8str(a, s, s + 4) === 'Exif') { items.push({ label: 'EXIF block', detail: fmtBytes(L) }); exif = readExif(a, s + 6, L - 8); }
      else if (m === 0xE1 && u8str(a, s, s + 28).indexOf('http://ns.adobe.com/xap') === 0) items.push({ label: 'XMP metadata', detail: fmtBytes(L), xmp: u8str(a, s, s + L) });
      else if (m === 0xEB) items.push({ label: 'JUMBF box (APP11)' + (u8str(a, s, s + L).indexOf('c2pa') >= 0 ? ', C2PA' : ''), detail: fmtBytes(L), ai: u8str(a, s, s + L).indexOf('c2pa') >= 0 });
      else if (m === 0xE2 && u8str(a, s, s + 11) === 'ICC_PROFILE') items.push({ label: 'ICC colour profile', detail: '' });
      else if (m === 0xFE) items.push({ label: 'JPEG comment', detail: u8str(a, s, s + Math.min(L - 2, 300)) });
      q += 2 + L;
    }
  } else if (u8str(a, 0, 4) === 'RIFF' && u8str(a, 8, 12) === 'WEBP') {
    fmt = 'WebP'; var r = 12;
    while (r + 8 <= a.length) {
      var t = u8str(a, r, r + 4), l = a[r + 4] | a[r + 5] << 8 | a[r + 6] << 16 | a[r + 7] << 24;
      if (t === 'EXIF') { items.push({ label: 'EXIF block', detail: fmtBytes(l) }); var off = u8str(a, r + 8, r + 12) === 'Exif' ? 6 : 0; exif = readExif(a, r + 8 + off, l - off); }
      else if (t === 'XMP ') items.push({ label: 'XMP metadata', detail: fmtBytes(l) });
      else if (t === 'ICCP') items.push({ label: 'ICC colour profile', detail: '' });
      else if (t === 'C2PA') items.push({ label: 'C2PA manifest', detail: fmtBytes(l), ai: true });
      r += 8 + l + (l & 1);
    }
  }
  var text = u8str(a, 0, Math.min(a.length, 3 * 1048576)), hints = [];
  HINTS.forEach(function (h) { if (h[0].test(text)) hints.push(h[1]); });
  return { format: fmt, items: items, exif: exif, hints: hints };
}

/* ---------------- adding photos ---------------- */
var uidSeq = 0;
async function addFiles(files) {
  var added = 0;
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name)) continue;
    try {
      var buf = await f.arrayBuffer();
      var bmp = await createImageBitmap(new Blob([buf], { type: f.type }), { imageOrientation: 'from-image' });
      var tw = 96, th = Math.max(1, Math.round(96 * bmp.height / bmp.width));
      var img = { uid: ++uidSeq, name: f.name, size: f.size, bmp: bmp, w: bmp.width, h: bmp.height, meta: scanMeta(buf), thumb: drawScaled(bmp, tw, th).toDataURL('image/jpeg', 0.7), done: false };
      ST.imgs.push(img); added++;
    } catch (e) { toast('Could not open ' + f.name + '. Use JPEG, PNG or WebP.'); }
  }
  if (added) { if (ST.cur < 0) ST.cur = 0; renderList(); select(ST.cur < 0 ? 0 : ST.cur, true); toast(added + (added > 1 ? ' photos added' : ' photo added')); }
}
function renderList() {
  var L = $('#list'); L.innerHTML = '';
  ST.imgs.forEach(function (img, i) {
    var d = document.createElement('div'); d.className = 'item' + (i === ST.cur ? ' sel' : ''); d.setAttribute('role', 'option'); d.setAttribute('aria-selected', i === ST.cur); d.tabIndex = 0;
    var flags = '<span class="flag">' + img.meta.format + '</span>';
    if (img.meta.hints.length || img.meta.items.some(function (x) { return x.ai; })) flags += '<span class="flag ai">AI labels</span>';
    else if (img.meta.items.length) flags += '<span class="flag">Metadata</span>';
    if (img.done) flags += '<span class="flag done">Exported</span>';
    d.innerHTML = '<img alt="" src="' + img.thumb + '"><div class="meta"><div class="nm"></div><div class="sub">' + img.w + ' × ' + img.h + ', ' + fmtBytes(img.size) + '</div><div class="flags">' + flags + '</div></div><button class="x" aria-label="Remove photo" title="Remove">×</button>';
    d.querySelector('.nm').textContent = img.name;
    d.addEventListener('click', function (e) { if (e.target.classList.contains('x')) { remove(i); return; } select(i); });
    d.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(i); } if (e.key === 'Delete') remove(i); });
    L.appendChild(d);
  });
  $('#qfoot').textContent = ST.imgs.length ? ST.imgs.length + (ST.imgs.length > 1 ? ' photos. Settings apply to all of them.' : ' photo.') : 'No photos yet.';
  $('#btnAll').disabled = !ST.imgs.length; $('#btnOne').disabled = ST.cur < 0;
}
function remove(i) {
  var img = ST.imgs[i]; if (img.bmp.close) img.bmp.close();
  ST.imgs.splice(i, 1);
  if (ST.cur >= ST.imgs.length) ST.cur = ST.imgs.length - 1;
  renderList();
  if (ST.cur >= 0) select(ST.cur, true); else { $('#stage').hidden = true; $('#empty').hidden = false; $('#meta').textContent = 'Select a photo to see what metadata it carries.'; setIndex(null); $('#status').textContent = ''; }
}
function select(i, force) {
  if (i === ST.cur && !force) return;
  ST.cur = i; renderList(); renderMeta(); schedule(0);
}
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function renderMeta() {
  var img = ST.imgs[ST.cur]; if (!img) return;
  var m = img.meta, h = '<dl class="kv"><dt>File</dt><dd>' + esc(img.name) + '</dd><dt>Format</dt><dd>' + m.format + ', ' + img.w + ' × ' + img.h + '</dd>';
  Object.keys(m.exif).forEach(function (k) { h += '<dt>' + esc(k) + '</dt><dd>' + esc(m.exif[k]) + '</dd>'; });
  h += '</dl><div class="found" style="margin-top:8px">';
  if (!m.items.length && !m.hints.length) h += '<div>No metadata blocks found in this file.</div>';
  m.items.forEach(function (it) { h += '<div class="' + (it.ai ? 'ai' : '') + '"><b>' + esc(it.label) + '</b>' + (it.detail ? '<code>' + esc(it.detail) + '</code>' : '') + '</div>'; });
  m.hints.forEach(function (t) { h += '<div class="ai">' + esc(t) + '</div>'; });
  h += '</div><p class="note">Exports are rebuilt from pixels, so they carry none of the blocks above (no EXIF, XMP, C2PA or PNG text). This scan reads file metadata only. Marks hidden inside the pixels are not detected or removed.</p>';
  $('#meta').innerHTML = h;
}

/* ---------------- preview ---------------- */
var renderToken = 0, schedT = null;
function schedule(ms) { clearTimeout(schedT); schedT = setTimeout(render, ms == null ? 180 : ms); }
async function render() {
  var img = ST.imgs[ST.cur]; if (!img) return;
  var tok = ++renderToken, P = ST.P, b = baseSource(img), d = outDims(b);
  $('#empty').hidden = true; $('#stage').hidden = false;
  var wrap = $('#stagewrap'), dpr = window.devicePixelRatio || 1;
  var maxPx = Math.min(1800, Math.max(700, Math.max(wrap.clientWidth, wrap.clientHeight) * dpr));
  var S = ST.zoom === 'full' ? 1 : Math.min(1, maxPx / Math.max(d.w, d.h));
  $('#status').textContent = 'Rendering…';
  var cvB = $('#cvBefore'), cvA = $('#cvAfter'), res, beforeCanvas, t0 = performance.now();
  try {
    if (S >= 0.999) {
      var full = await renderFull(img); if (tok !== renderToken) return;
      res = full.canvas; beforeCanvas = drawScaled(b.src, d.w, d.h);
    } else {
      var pw = Math.max(1, Math.round(d.w * S)), ph = Math.max(1, Math.round(d.h * S));
      beforeCanvas = drawScaled(b.src, pw, ph);
      var data = ctx2(beforeCanvas).getImageData(0, 0, pw, ph).data.slice();
      var r = await runPipe({ w: pw, h: ph, data: data, params: jobParams(), seed: imgSeed(img), upscale: 1, scale: S });
      if (tok !== renderToken) return;
      res = mk(r.w, r.h); ctx2(res).putImageData(new ImageData(r.data, r.w, r.h), 0, 0);
    }
  } catch (e) { console.error(e); $('#status').textContent = 'Render failed: ' + e.message; return; }
  if (tok !== renderToken) return;
  cvB.width = res.width; cvB.height = res.height; ctx2(cvB).drawImage(beforeCanvas, 0, 0, res.width, res.height);
  cvA.width = res.width; cvA.height = res.height; ctx2(cvA).drawImage(res, 0, 0);
  layoutStage(res.width, res.height, S);
  var ms = Math.round(performance.now() - t0);
  $('#status').textContent = (S < 0.999 ? 'Preview ' : '100% ') + d.w + ' × ' + d.h + ' px, ' + ms + ' ms' + (P.jpeg.on && S < 0.999 ? '. JPEG shows at 100%' : '');
  setIndex(changeIndex(cvB, cvA));
}
function layoutStage(w, h, S) {
  var wrap = $('#stagewrap'), stage = $('#stage'), cvB = $('#cvBefore'), cvA = $('#cvAfter');
  wrap.classList.toggle('full', ST.zoom === 'full');
  stage.className = 'stage mode-' + ST.view;
  var dpr = window.devicePixelRatio || 1, cw, ch;
  if (ST.zoom === 'full') { cw = w / dpr; ch = h / dpr; }
  else {
    var availW = wrap.clientWidth - 24, availH = wrap.clientHeight - 24;
    if (ST.view === 'side') availW = (availW - 10) / 2;
    var k = Math.min(availW / w, availH / h); cw = w * k; ch = h * k;
  }
  [cvB, cvA].forEach(function (c) { c.style.width = cw + 'px'; c.style.height = ch + 'px'; });
  applySplit();
  if (ST.zoom === 'full' && ST.centerNext) { ST.centerNext = false; wrap.scrollLeft = Math.max(0, cw * ST.split - wrap.clientWidth / 2); wrap.scrollTop = Math.max(0, ch / 2 - wrap.clientHeight / 2); }
}
function applySplit() {
  var p = ST.split * 100;
  $('#cvAfter').style.clipPath = ST.view === 'split' ? 'inset(0 0 0 ' + p + '%)' : 'none';
  var hd = $('#handle'); hd.style.left = p + '%'; hd.setAttribute('aria-valuenow', Math.round(p));
}
function lumaSmall(c, W, H) {
  var t = drawScaled(c, W, H), d = ctx2(t).getImageData(0, 0, W, H).data, y = new Float32Array(W * H);
  for (var i = 0; i < W * H; i++) y[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return y;
}
function changeIndex(a, b) {
  var k = Math.min(1, 768 / Math.max(a.width, a.height)), W = Math.max(8, Math.round(a.width * k)), H = Math.max(8, Math.round(a.height * k));
  var x = lumaSmall(a, W, H), y = lumaSmall(b, W, H), C1 = 6.5025, C2 = 58.5225, sum = 0, cnt = 0, mse = 0;
  for (var by = 0; by + 8 <= H; by += 8) for (var bx = 0; bx + 8 <= W; bx += 8) {
    var mx = 0, my = 0, i, j, o;
    for (j = 0; j < 8; j++) for (i = 0; i < 8; i++) { o = (by + j) * W + bx + i; mx += x[o]; my += y[o]; }
    mx /= 64; my /= 64; var vx = 0, vy = 0, cv = 0;
    for (j = 0; j < 8; j++) for (i = 0; i < 8; i++) { o = (by + j) * W + bx + i; var dx = x[o] - mx, dy = y[o] - my; vx += dx * dx; vy += dy * dy; cv += dx * dy; }
    vx /= 63; vy /= 63; cv /= 63;
    sum += ((2 * mx * my + C1) * (2 * cv + C2)) / ((mx * mx + my * my + C1) * (vx + vy + C2)); cnt++;
  }
  for (var q = 0; q < x.length; q++) { var e = x[q] - y[q]; mse += e * e; }
  mse /= x.length;
  return { idx: Math.max(0, (1 - sum / cnt) * 100), psnr: mse > 0 ? 10 * Math.log10(65025 / mse) : Infinity };
}
function setIndex(r) {
  if (!r) { $('#idxNum').textContent = '–'; $('#idxLbl').textContent = ''; $('#idxPin').style.left = '0'; return; }
  var v = r.idx, lbl = v < 3 ? 'Barely changed' : v < 15 ? 'Light, natural range' : v < 35 ? 'Moderate, visible style' : v < 60 ? 'Strong' : 'Heavy';
  $('#idxNum').textContent = v.toFixed(1);
  $('#idxLbl').textContent = lbl + (isFinite(r.psnr) ? ' (PSNR ' + r.psnr.toFixed(1) + ' dB)' : '');
  $('#idxPin').style.left = Math.min(100, v / 60 * 100) + '%';
}

/* ---------------- controls ---------------- */
function fmtVal(f, v) { if (f.step >= 1) return String(Math.round(v)); var dp = f.step < 0.01 ? 3 : 2; return (+v).toFixed(dp).replace(/\.?0+$/, '') || '0'; }
function rowRange(id, f, val, onInput) {
  var r = document.createElement('div'); r.className = 'row';
  r.innerHTML = '<label for="' + id + '"></label><input type="range" id="' + id + '"><output for="' + id + '"></output>';
  r.querySelector('label').textContent = f.label; if (f.hint) r.querySelector('label').title = f.hint;
  var inp = r.querySelector('input'), out = r.querySelector('output');
  inp.min = f.min; inp.max = f.max; inp.step = f.step; inp.value = val; out.textContent = fmtVal(f, val);
  inp.addEventListener('input', function () { out.textContent = fmtVal(f, +inp.value); onInput(+inp.value); });
  return r;
}
function rowSelect(id, f, val, onChange) {
  var r = document.createElement('div'); r.className = 'row';
  r.innerHTML = '<label for="' + id + '"></label><select id="' + id + '"></select>';
  r.querySelector('label').textContent = f.label;
  var s = r.querySelector('select');
  f.options.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; s.appendChild(op); });
  s.value = val; s.addEventListener('change', function () { onChange(s.value); });
  return r;
}
function changed() { ST.preset = 'custom'; var ps = $('#preset'); if (ps) ps.value = 'custom'; persist(); schedule(); }
function buildControls() {
  var C = $('#ctrls'); C.innerHTML = '';
  var top = document.createElement('div'); top.className = 'blk';
  top.innerHTML = '<h2>Look</h2>';
  var presetRow = rowSelect('preset', { label: 'Preset', options: Object.keys(PRESETS).map(function (k) { return [k, PRESETS[k].label]; }).concat([['custom', 'Custom']]) }, ST.preset, function (v) {
    if (v === 'custom') return; var seed = ST.P.seed, master = ST.P.master; ST.P = buildPreset(v); ST.P.seed = seed; ST.P.master = master; ST.preset = v; persist(); buildControls(); schedule(0);
  });
  top.appendChild(presetRow);
  top.appendChild(rowRange('master', { label: 'Overall strength', min: 0, max: 1.5, step: 0.05 }, ST.P.master, function (v) { ST.P.master = v; persist(); schedule(); }));
  var sd = document.createElement('div'); sd.className = 'row';
  sd.innerHTML = '<label for="seed">Random seed</label><div class="inline" style="grid-column:2/4"><input type="number" id="seed" min="0" step="1"><button class="btn" id="reroll" type="button" style="white-space:nowrap">New seed</button></div>';
  top.appendChild(sd);
  var tp = document.createElement('p'); tp.className = 'note'; tp.textContent = 'Each photo gets its own noise pattern from this seed. Same seed, same result.'; top.appendChild(tp);
  C.appendChild(top);
  var seedIn = $('#seed', top); seedIn.value = ST.P.seed;
  seedIn.addEventListener('change', function () { ST.P.seed = Math.max(0, parseInt(seedIn.value, 10) || 0); persist(); schedule(0); });
  $('#reroll', top).addEventListener('click', function () { ST.P.seed = Math.floor(Math.random() * 1e6); seedIn.value = ST.P.seed; persist(); schedule(0); });

  SCHEMA.forEach(function (sec) {
    var st = ST.P[sec.key], det = document.createElement('details'); det.className = 'fx' + (st.on ? '' : ' off');
    var sum = document.createElement('summary');
    sum.innerHTML = '<label class="sw" title="Turn on or off"><input type="checkbox" aria-label="' + esc(sec.title) + '"><span></span></label><span class="t"></span>';
    sum.querySelector('.t').innerHTML = esc(sec.title) + '<small>' + esc(sec.sub || '') + '</small>';
    var cb = sum.querySelector('input'); cb.checked = !!st.on;
    cb.addEventListener('click', function (e) { e.stopPropagation(); });
    cb.addEventListener('change', function () { st.on = cb.checked; det.classList.toggle('off', !st.on); if (sec.key === 'screenshot') ST.imgs.forEach(function (im) { im.baseKey = null; }); changed(); });
    det.appendChild(sum);
    var body = document.createElement('div'); body.className = 'body';
    sec.fields.forEach(function (f) {
      var id = sec.key + '_' + f.k;
      if (f.type === 'select') body.appendChild(rowSelect(id, f, String(st[f.k]), function (v) { st[f.k] = v; if (sec.key === 'screenshot') ST.imgs.forEach(function (im) { im.baseKey = null; }); if (!st.on) { st.on = true; cb.checked = true; det.classList.remove('off'); } changed(); }));
      else body.appendChild(rowRange(id, f, st[f.k], function (v) { st[f.k] = v; if (!st.on) { st.on = true; cb.checked = true; det.classList.remove('off'); } changed(); }));
    });
    if (sec.note) { var nt = document.createElement('p'); nt.className = 'note'; nt.textContent = sec.note; body.appendChild(nt); }
    det.appendChild(body);
    C.appendChild(det);
  });

  var ex = document.createElement('div'); ex.className = 'blk';
  ex.innerHTML = '<h2>Export</h2>';
  ex.appendChild(rowSelect('expFmt', { label: 'Format', options: [['image/jpeg', 'JPEG'], ['image/png', 'PNG'], ['image/webp', 'WebP']] }, ST.exp.format, function (v) { ST.exp.format = v; persist(); }));
  ex.appendChild(rowRange('expQ', { label: 'Quality', min: 0.6, max: 1, step: 0.01 }, ST.exp.quality, function (v) { ST.exp.quality = v; persist(); }));
  var sf = document.createElement('div'); sf.className = 'row'; sf.innerHTML = '<label for="expSuf">Name ending</label><input type="text" id="expSuf" style="grid-column:2/4;padding:5px 7px;border:1px solid var(--line2);border-radius:6px">';
  ex.appendChild(sf);
  var bt = document.createElement('div'); bt.className = 'btns';
  bt.innerHTML = '<button class="btn" id="btnOne" type="button">Download this photo</button><button class="btn pri" id="btnAll" type="button">Download all (.zip)</button>';
  ex.appendChild(bt);
  var pg = document.createElement('div'); pg.className = 'prog'; pg.id = 'prog'; pg.innerHTML = '<i></i>'; ex.appendChild(pg);
  var en = document.createElement('p'); en.className = 'note'; en.textContent = 'Exports render at full resolution, so they take longer than the preview.'; ex.appendChild(en);
  C.appendChild(ex);
  var suf = $('#expSuf', ex); suf.value = ST.exp.suffix;
  suf.addEventListener('change', function () { ST.exp.suffix = suf.value.replace(/[^\p{L}\p{N} ._-]+/gu, ''); suf.value = ST.exp.suffix; persist(); });
  $('#btnOne', ex).addEventListener('click', exportOne);
  $('#btnAll', ex).addEventListener('click', exportAll);
  $('#btnAll', ex).disabled = !ST.imgs.length; $('#btnOne', ex).disabled = ST.cur < 0;
}

/* ---------------- export ---------------- */
var EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
async function encodeOne(img) {
  var r = await renderFull(img);
  var blob = await toBlob(r.canvas, ST.exp.format, ST.exp.format === 'image/png' ? undefined : ST.exp.quality);
  img.done = true;
  return { blob: blob, name: safeName(img.name) + ST.exp.suffix + EXT[ST.exp.format] };
}
function saveBlob(blob, name) {
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
function busy(on, frac) { var p = $('#prog'); p.style.display = on ? 'block' : 'none'; p.firstChild.style.width = Math.round((frac || 0) * 100) + '%'; $('#btnAll').disabled = on || !ST.imgs.length; $('#btnOne').disabled = on || ST.cur < 0; }
async function exportOne() {
  var img = ST.imgs[ST.cur]; if (!img) return;
  busy(true, 0.3); $('#status').textContent = 'Exporting ' + img.name + '…';
  try { var r = await encodeOne(img); saveBlob(r.blob, r.name); toast('Saved ' + r.name + ' (' + fmtBytes(r.blob.size) + ')'); }
  catch (e) { toast('Export failed: ' + e.message); }
  busy(false); renderList(); $('#status').textContent = '';
}
async function exportAll() {
  if (!ST.imgs.length) return;
  var files = [], used = {};
  busy(true, 0);
  for (var i = 0; i < ST.imgs.length; i++) {
    $('#status').textContent = 'Exporting ' + (i + 1) + ' of ' + ST.imgs.length + '…';
    try {
      var r = await encodeOne(ST.imgs[i]), nm = r.name, k = 2;
      while (used[nm]) nm = r.name.replace(/(\.[^.]+)$/, '-' + (k++) + '$1');
      used[nm] = 1; files.push({ name: nm, data: new Uint8Array(await r.blob.arrayBuffer()) });
    } catch (e) { toast('Skipped ' + ST.imgs[i].name + ': ' + e.message); }
    busy(true, (i + 1) / ST.imgs.length);
  }
  if (files.length) { var z = makeZip(files); saveBlob(z, 'realism-export-' + new Date().toISOString().slice(0, 10) + '.zip'); toast('Saved ' + files.length + ' photos in one ZIP (' + fmtBytes(z.size) + ')'); }
  busy(false); renderList(); $('#status').textContent = '';
}
/* minimal ZIP writer (stored, no compression: images are already compressed) */
var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(d) { var c = 0xFFFFFFFF; for (var i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function makeZip(files) {
  var enc = new TextEncoder(), parts = [], central = [], off = 0, now = new Date();
  var dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF, dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  files.forEach(function (f) {
    var nm = enc.encode(f.name), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true);
    h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    parts.push(h.buffer, nm, f.data);
    var c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true);
    c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    central.push(c.buffer, nm);
    off += 30 + nm.length + f.data.length;
  });
  var csize = central.reduce(function (s, b) { return s + (b.byteLength); }, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob(parts.concat(central, [e.buffer]), { type: 'application/zip' });
}

/* ---------------- wiring ---------------- */
buildControls();
var drop = $('#drop'), fileIn = $('#file');
drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } });
fileIn.addEventListener('change', function () { var fs = Array.prototype.slice.call(fileIn.files); fileIn.value = ''; addFiles(fs); });
['dragenter', 'dragover'].forEach(function (t) { document.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
['dragleave', 'drop'].forEach(function (t) { document.addEventListener(t, function (e) { e.preventDefault(); if (t === 'drop' || e.target === document.documentElement) drop.classList.remove('over'); }); });
document.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) addFiles(Array.prototype.slice.call(e.dataTransfer.files)); });
document.addEventListener('paste', function (e) { var fs = []; Array.prototype.forEach.call((e.clipboardData || {}).items || [], function (it) { if (it.kind === 'file') fs.push(it.getAsFile()); }); if (fs.length) addFiles(fs); });

$('#viewSeg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; ST.view = b.dataset.v; this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); var c = $('#cvAfter'); if (c.width) layoutStage(c.width, c.height); });
$('#zoomSeg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; ST.zoom = b.dataset.z; ST.centerNext = true; this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); schedule(0); });

var stage = $('#stage'), dragging = false;
function splitFromEvent(e) { var r = $('#cvBefore').getBoundingClientRect(); ST.split = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); applySplit(); }
stage.addEventListener('pointerdown', function (e) { if (ST.view !== 'split') return; dragging = true; stage.setPointerCapture(e.pointerId); splitFromEvent(e); });
stage.addEventListener('pointermove', function (e) { if (dragging) splitFromEvent(e); });
stage.addEventListener('pointerup', function () { dragging = false; });
$('#handle').addEventListener('keydown', function (e) { var d = e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : 0; if (d) { e.preventDefault(); ST.split = Math.min(1, Math.max(0, ST.split + d)); applySplit(); } });
var prevView = null;
document.addEventListener('keydown', function (e) {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (e.key === 'b' && !e.repeat && ST.cur >= 0) { prevView = ST.view; $('#stage').className = 'stage mode-before'; }
});
document.addEventListener('keyup', function (e) { if (e.key === 'b' && prevView) { $('#stage').className = 'stage mode-' + prevView; prevView = null; } });
var rsT; window.addEventListener('resize', function () { clearTimeout(rsT); rsT = setTimeout(function () { var c = $('#cvAfter'); if (c.width) layoutStage(c.width, c.height); }, 120); });

window.PRL = { ST: ST, addFiles: addFiles, scanMeta: scanMeta, render: render, renderFull: renderFull, makeZip: makeZip, changeIndex: changeIndex };
})();
