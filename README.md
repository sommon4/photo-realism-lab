# Photo Realism Lab

A single-file web app that gives AI-generated (or very clean digital) images the imperfections of a real camera, print or film. Add many photos at once, pick a look, compare before and after, and export them all.

**Live:** https://sommon4.github.io/photo-realism-lab/

Everything runs in your browser. Photos are never uploaded anywhere.

## What it does

| Step | What it simulates |
|---|---|
| Screenshot first | Redraws the photo at full-screen size (1280 / 1920 / 2560 / 3840 px or your own screen), then every other step works on that copy |
| Upscale | Lanczos-3 resampling (1.5×–4×) with light detail sharpening. Not AI super-resolution. Output capped at 24 MP |
| Tone and colour | Contrast, saturation, warmth, green–magenta tint, highlight roll-off, lifted blacks |
| Lens distortion | Barrel / pincushion distortion and lateral chromatic aberration (colour fringing toward the corners) |
| Vignetting | cos⁴-style natural light fall-off |
| Focus softness | Gaussian lens blur |
| Motion blur | Directional camera-shake blur |
| Bloom and halation | Glow around highlights, with optional red film halation |
| Bayer sensor pattern | RGGB colour filter mosaic and bilinear demosaic, as in a real camera |
| Sensor noise | Signal-dependent shot noise + read noise by ISO, with colour noise and clump size |
| In-camera sharpening | Luma unsharp mask (the faint halo phones add) |
| Film grain | Clumped grain, strongest in midtones, mono or colour |
| Halftone | CMYK or black-ink dot screen |
| Dither | Lower bit depth with random or ordered (Bayer 8×8) dithering |
| JPEG re-save | 1–3 rounds of JPEG compression, like a photo shared a few times |

Presets: Natural camera (subtle), Phone snapshot, Low-light phone, DSLR clean light, 35 mm film, Old magazine print, Screenshot + phone look. An overall strength slider scales every effect. A random seed makes results repeatable, and each photo gets its own noise pattern.

### Before / after and the change index

- Views: Split (drag the handle), Side by side, Before, After. Hold **B** to flash the original.
- **Fit** shows a fast preview. **100%** renders full resolution, including Bayer and JPEG artefacts.
- **Change index** = (1 − SSIM) × 100 between the original and the result, with PSNR. The bands are a rough working guide, not a published standard: about 3–15 still reads as a natural photo, 15–35 is a visible style, and above 35 is a strong effect.

### File info

For each photo the app lists the metadata blocks in the file: EXIF (camera make, model, software), XMP, C2PA / JUMBF manifests, ICC profiles, and PNG text chunks such as Stable Diffusion `parameters` or ComfyUI `prompt` / `workflow`. It also flags text that names a generator.

Exports are re-encoded from pixels, so they contain none of those blocks. The browser adds only its standard JFIF header and sRGB colour profile. The scan reads file metadata only. Marks hidden inside the pixels are not detected or removed.

## Methods and sources

- Sensor noise follows the shot/read noise model of Brooks T, Mildenhall B, Xue T, Chen J, Sharlet D, Barron JT. *Unprocessing Images for Learned Raw Denoising.* CVPR 2019 ([arXiv:1811.11127](https://arxiv.org/abs/1811.11127), [code](https://github.com/timothybrooks/unprocessing)). Variance = signal × shot + read. Shot noise runs log-uniformly from 0.0001 (ISO 100) to 0.012 (ISO 6400), and log(read) = 2.18 × log(shot) + 1.20. Noise is added in linear light, on the Bayer mosaic when that step is on.
- Film grain is a fast approximation (clumped Gaussian field weighted by luminance). For a physically based grain model, see Newson A, Faraj N, Galerne B, Delon J. *Realistic Film Grain Rendering.* IPOL 2017;7:165–183 ([doi:10.5201/ipol.2017.192](https://doi.org/10.5201/ipol.2017.192)).
- Processing order follows a camera: scene/tone → lens → sensor → in-camera processing → print/film look → JPEG.

## Use

Open `index.html` in Chrome, Edge, Safari or Firefox, or use the live link. It works offline. Only the Manrope font loads from Google Fonts, and the app falls back to system fonts without it.

Settings are remembered in your browser.

## Limits

- Upscaling is classic resampling, so it does not invent new detail.
- Fit preview approximates noise and grain at screen size. Check fine texture in the 100% view.
- Very large outputs (near 24 MP) can take several seconds per photo.

## Screenshot

![Photo Realism Lab](docs/screenshot.png)

## Source layout

`index.html` is the built app. `src/` holds the parts: `pipe.js` (processing engine, runs in a Web Worker), `app.js` (interface) and `shell.html` (markup and styles). The build step pastes the two scripts into the shell.
