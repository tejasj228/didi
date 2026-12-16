# Atelier Capsule

Personal wardrobe capsule organizer, outfit planner, and interactive 3D studio fitting room built with **Next.js 14 (App Router)**, **React 18**, **Ant Design 5**, **Three.js**, and **on-device CLIP ONNX** — ready to deploy as a single full-stack project on **Vercel**.

## Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

For a production build:

```bash
npm run build
npm start
```

## Deploy to Vercel

Connect this repository directly in Vercel (or run `vercel --prod`). Both the Next.js frontend and backend API routes (`/api/health`, `/api/style`) deploy together automatically with zero environment variables or API keys required.

## Architecture

- **Frontend (`app/`, `components/`):** Next.js App Router + Ant Design 5 (`@ant-design/nextjs-registry`), IndexedDB wardrobe & lookbook persistence.
- **Backend API (`app/api/`):** Serverless Next.js Route Handlers (`/api/health`, `/api/style`) sharing `lib/engine.js`.
- **On-Device Vision (`workers/vision.worker.js`, `lib/local.js`):** Runs [OpenAI CLIP](https://github.com/openai/CLIP) (`public/assets/clip.onnx` via `onnxruntime-web`) and [`@lokesh.dhakar/quantize`](https://github.com/olivierlesnicki/quantize) inside a browser Web Worker — zero API keys, zero token costs, photos stay on-device.
- **3D Studio Fitting Room (`lib/mannequin.js`, `components/Fitting3D.jsx`):** Parametric anatomical studio mannequin with continuous bifurcated trousers, bent-arm Frenet-frame sleeves, procedural woven cloth + bump maps, surface-conforming accessories, and studio IBL lighting.

## Checks

```bash
npm test
npm run build
```
