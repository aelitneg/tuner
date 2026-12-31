# Architecture: Vite + Vanilla JS

Status: accepted
Date: 2026-08-04

## Decision

Build the tuner as a static client-side app using **Vite + vanilla JavaScript**, with the
YIN pitch detector running in an `AudioWorkletProcessor`. No UI framework. Deploy the
`dist/` output to Cloudflare Pages.

## Why

### The constraint that drives everything

`audioWorklet.addModule(url)` takes a **URL to a separately-emitted file** that evaluates in
`AudioWorkletGlobalScope` — no `window`, no `document`, no `fetch`, no timers. It cannot be
part of the main module graph. So the primary question when picking a build tool is: how
painlessly does it emit a standalone, hashed, dependency-bundled JS file and hand back a URL?

Everything else is close to a coin flip for an app whose entire UI is a note name, a cents
readout, and a needle.

### Why Vite over no build step at all

A no-build setup (plain ESM + `live-server`) is genuinely viable at this size, and the worklet
becomes trivial — it's just a file at a path. Vite wins on one thing that matters more than
usual here: **content-hashed filenames**. If a browser caches a stale `pitch-processor.js`, the
app silently produces wrong pitch readings with no error surfaced. Hashing makes that class of
bug impossible.

Secondary wins: HMR for the UI, a real dependency story, and a `dist/` folder that drops
straight into object storage.

### Why no UI framework

The UI updates from a `requestAnimationFrame` loop fed by messages from the audio thread. That
is animation-loop-shaped, not state-tree-shaped. In React you would immediately bypass the
reconciler with refs and write to the DOM/canvas directly — paying for the framework and then
routing around it. Svelte/Solid are less bad (fine-grained, no VDOM) but there isn't enough UI
to amortize the concept load, and the goal of the project is to learn DSP, not to debug a
second system.

### Rejected alternatives

| Option                   | Why not                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------- |
| No build step            | No asset hashing; stale-worklet failures are silent and look like algorithm bugs   |
| Vite + React             | Reconciler is the wrong shape for a 60fps needle; you'd bypass it with refs anyway |
| Vite + Svelte/Solid      | Better fit than React, but not enough UI to justify the added surface              |
| Astro / SvelteKit / Next | SSR, routing, and islands for a single page with no content and no server          |

## Loading the AudioWorklet processor

Use the `?worker&url` suffix. Vite bundles the file as its own chunk — resolving and inlining
its relative imports — and gives you the URL of the emitted asset.

```js
import processorUrl from './lib/pitch-processor.js?worker&url';

await ctx.audioWorklet.addModule(processorUrl);
const node = new AudioWorkletNode(ctx, 'pitch-processor');
```

```js
// vite.config.js
export default {
  worker: { format: 'es' }, // default is 'iife'
};
```

This is nominally the _Web Worker_ pipeline, but the output is exactly what's needed: a
self-contained ES chunk at a hashed URL. It works identically in dev and in build.

**Alternatives and why they're worse:**

- `import url from './pitch-processor.js?url'` — serves the raw file untransformed. Works only
  if the processor is plain JS with no imports that need resolving. Vite's docs show this form
  used with `CSS.paintWorklet.addModule()`, so it's a supported use of the mechanism, but it's
  more fragile than `?worker&url`.
- Putting the processor in `public/` — **not hashed**. Reintroduces exactly the stale-cache
  failure mode Vite was chosen to prevent. Avoid.

## HMR boundary

**The worklet cannot be hot-swapped.** Once `addModule()` runs, the processor's
`registerProcessor('pitch-processor', …)` is permanent for that `AudioContext`; re-registering
the same name throws `NotSupportedError`.

Therefore:

- **UI modules** → HMR, normal Vite behavior.
- **Processor / DSP modules** → **full page reload**. This is correct, not a workaround.

Vite full-reloads any module that nothing accepts, so the default behavior is already right.
If a loader module ever accepts HMR, add `import.meta.hot.invalidate()` to force the reload up
the chain.

## Project structure

```
tuner/
├── docs/
│   ├── architecture.md          ← this file
│   ├── detection-pipeline.md
│   ├── difference-function-complexity.md
│   ├── wasm-migration.md
│   └── yin-implementation.md
├── notes/                       ← study notes, not decisions
├── public/                      ← unhashed passthrough; icons, manifest. NOT the processor.
├── src/
│   ├── main.js                  ← entry: UI wiring, canvas drawing, rAF render loop
│   ├── style.css
│   └── lib/
│       ├── engine.js            ← getUserMedia, AudioContext, input filter, port plumbing
│       ├── pitch-processor.js   ← AudioWorkletProcessor. Worklet APIs only.
│       ├── yin.js               ← pure DSP. No worklet APIs, no Web Audio. ★
│       ├── fft.js               ← FFT used by yin.js
│       ├── rms.js               ← level measurement for the RMS gate
│       ├── median-filter.js     ← outlier rejection over detections
│       └── note-tracker.js      ← note name, cents, hysteresis
├── test/                        ← runs in Node against synthetic signals
│   ├── fft.test.js
│   ├── note-tracker.test.js
│   ├── rms.test.js
│   ├── yin.test.js
│   └── random.js                ← seeded random numbers for tests
├── index.html
└── vite.config.js
```

★ **The most important structural rule:** keep the YIN core a pure module.

```js
// src/lib/yin.js
const yin = new Yin(windowSize, sampleRate); // allocates its buffers once
yin.detect(buffer); // → { frequency, confidence } or null
```

No Web Audio, no `AudioWorkletGlobalScope`, no I/O. This buys:

- Unit tests in Node against synthetic sine waves at known frequencies.
- Offline replay over a recorded WAV when a live reading looks wrong.
- A clean swap point for the WASM port (see `wasm-migration.md`).

## Dev environment

### HTTPS is required for phone testing

`getUserMedia` requires a secure context. `localhost` is exempt; **`http://192.168.x.x:5173`
is not** — the mic will simply never be granted. Since a tuner's real target device is a phone,
set this up from day one:

```
npx vite --host
```

plus one of:

- `@vitejs/plugin-basic-ssl` — self-signed, click through the browser warning.
- `mkcert` — installs a locally-trusted CA, no warning. Better if testing on-device often.

### Audio constraints that will otherwise look like algorithm bugs

```js
navigator.mediaDevices.getUserMedia({
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
});
```

AGC and noise suppression are tuned for speech and will mangle a sustained guitar tone.

### Never hardcode the sample rate

`AudioContext.sampleRate` is device-dependent — 48000 is common on macOS and mobile, not 44100.
Inside the worklet, read it from the `sampleRate` global. A hardcoded rate is a systematic ~9%
pitch error that looks exactly like a bug in the tau→Hz conversion.

```js
// pitch-processor.js — sampleRate is a global in AudioWorkletGlobalScope
this.yin = new Yin(WINDOW_SIZE, sampleRate);
```

### Autoplay policy

`AudioContext` starts suspended and must be resumed from a user gesture. Gate startup behind an
explicit button press.

## Main thread ↔ audio thread messaging

`postMessage` for now. The processor detects a pitch and posts one small message; at ~47Hz that is
nowhere near a bottleneck, and it keeps the audio thread free of shared-memory synchronization.

`SharedArrayBuffer` (lock-free ring buffer) would require cross-origin isolation via COOP/COEP
response headers. It is not needed at this scale — noted in `wasm-migration.md` as a
possibility, not a plan.

Do not allocate or `postMessage` on every `process()` call. `process()` runs every 128 frames —
roughly 2.7ms at 48kHz — on a realtime thread. Pre-allocate the analysis buffer once and post
only when a detection completes.

The message contract across this boundary, and the division of work either side of it, is
specified in `detection-pipeline.md`.

## Testing

The pure `yin.js` module makes this straightforward:

- Synthetic sine waves at known frequencies; assert within ±1 cent.
- Sweep the guitar range (E2 82.41Hz → E4 329.63Hz) and the octave-error cases YIN is prone to.
- Noise floor and low-amplitude inputs; assert the aperiodicity/probability gate rejects them.
- Vitest — no browser needed, since the module has no browser dependencies.

## Deployment

**Cloudflare Pages** rather than raw R2 + CDN: free static hosting, deploy previews, and a
`_headers` file, with less assembly required. The build output is a plain static `dist/`, so
moving to R2 later is a non-event.

Cache headers:

```
# public/_headers
/assets/*
  Cache-Control: public, max-age=31536000, immutable

/index.html
  Cache-Control: no-cache
```

Everything under `/assets/` is content-hashed by Vite — including the worklet chunk, provided
it goes through `?worker&url` and not `public/`.

## Rendering

The needle/indicator is drawn as part of the canvas, not as a separate DOM or SVG element.
Single `requestAnimationFrame` loop, single draw surface.

## Related documents

- **`detection-pipeline.md`** — gating, smoothing, and which layer each step belongs to.
- **`yin-implementation.md`** — how `yin.js` follows the paper, and what is easy to get wrong.
- **`difference-function-complexity.md`** — the FFT-based difference function.
- **`wasm-migration.md`** — future port of the YIN kernel to Rust/C.
