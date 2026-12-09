# qapGen

A photo tool for my visual style: it cuts out the subject and adds a long-exposure / step-print colour smear behind it, plus glow, grain and a 2700K tone. It also gives three variants per photo, a before/after view and a short animation export.

Everything runs in the browser on the device; photos are not uploaded anywhere. Subject cut-out uses the U²-Net (u2netp) model through onnxruntime-web.

I'm a colorist, not a programmer. I built this with Claude: I described the look I wanted, tested it on my own photos and asked for changes.

## Files
- `index.html` — layout and styles (UI in Russian)
- `engine.js` — image processing: cut-out mask, smear/sorting/slit/stripes effects, glow, grain
- `app.js` — library, presets, export, phone → Mac transfer

It was made as a Claude artifact and uses the artifact runtime (`window.claude.use`) for storage and phone transfer, so outside Claude those parts won't work.

Third-party files are not included here: `ort.min.js` + `ort-wasm-simd-threaded.*` (onnxruntime-web), `u2netp.b64.js` (U²-Net u2netp weights), `heic2any.min.js`, `libheif-bundle.js`, `jszip.min.js`, `qrcode.js`.
