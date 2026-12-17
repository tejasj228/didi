# Atelier Capsule

Personal wardrobe, outfit planner and interactive fitting room built with Next.js 14, React 18, Ant Design 5 and Three.js. The scanner runs in a browser worker. No account or API key is needed.

## Run locally

```sh
npm ci
npm run dev
```

Open [Atelier Capsule](http://localhost:3000). Use one consistent origin. A different hostname, port, browser profile or deployment has a separate IndexedDB wardrobe.

For a production run, stop the development server before building in the same checkout.

```sh
npm test
npm run build
npm start
```

The Next.js frontend and the optional [health](http://localhost:3000/api/health) and styling endpoints deploy together on Vercel. The app computes recommendations locally. The optional POST /api/style endpoint accepts garment metadata. Photos, fabric images and wear history belong in IndexedDB. Clearing browser site data can remove them.

## Using the scanner

- Select one or several images. The first scan downloads local model files and the inference runtime. The 3D viewer loads on demand.
- Review the suggested items. In a multi-item photo each detected piece gets its own row. **Add missed piece** lets you drag a box around another item before committing the upload.
- Type a custom garment name or select a subtype. Set a hem, sleeve length or bag position. Click the fabric swatch to sample pixels from the photo, adjust RGB channels or enter a hex code.
- **Edit tags** opens second color, pattern, formality, warmth, occasions and styling notes. Warmth, formality, occasions and styling notes are suggestions based on the item, not measurements. A missing second color indicates that no distinct accent was confidently identified.
- **Preview 3D** works for a single garment with neutral layers. The outfit viewer has separate torso, hem and shoe cameras. Drag to rotate, scroll or pinch to zoom.
- Existing pieces keep their saved data. Missing suggestions are filled in memory and saved with the next wardrobe change. **Rescan locally** reprocesses the saved thumbnail and retains fields edited in this version. Older records lack edit history, so review before saving. Import the original again for higher resolution or to separate items from an old crop.

## How it works

The [vision worker](workers/vision.worker.js) combines a clothing parser, CLIP text similarity, a small fitted product classifier and foreground isolation. It weighs visible pixels with a quantized histogram and clusters tones in OKLab. The display name is a broad shade family. The renderer uses the measured RGB. The [editor](lib/editor.js) tracks explicit overrides independently of generated suggestions.

The [3D studio](components/Fitting3D.jsx) uses a posed, locally hosted mesh and parametric garment surfaces. It retains a JPEG thumbnail up to 480 px and, where available, a masked fabric panel up to 1,024 px. It can reproduce a visible print on suitable shirt fronts. Checks, stripes, shoes, hardware, drape, hidden sides and poorly resolved details are approximations. A single image cannot determine body measurements, exact fabric properties or a garment's unseen surfaces.

## Verification

```sh
npm test
npm run smoke
```

For the browser smoke test, run a production server separately. It uses Playwright and Microsoft Edge, defaults to port 3000 and accepts APP_URL. Optional photo fixtures go under models/ and stay out of the repository.

See [Model and dataset notes](MODELS.md) for reproducible training inputs, evaluation scope and known limitations.
