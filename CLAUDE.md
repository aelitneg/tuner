# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A browser-based guitar tuner: mic input → YIN pitch detection in an `AudioWorkletProcessor` → a
needle drawn on a canvas. Static client-side app, Vite + vanilla JS, no UI framework. Deployed to
Cloudflare Pages as a plain `dist/`.

The project's stated goal is **learning DSP**, which is why there is no framework and why the WASM
port (see below) is deliberately deferred rather than adopted early.

## Commands

Package manager is **pnpm** (`pnpm-lock.yaml`).

```
pnpm dev        # vite dev server
pnpm build      # → dist/
pnpm preview    # serve the built output
pnpm test       # vitest
pnpm dev:lan    # HTTPS dev server on the LAN for phone testing — see HTTPS note below
pnpm lint       # oxlint (lint:fix to apply fixes)
pnpm format     # oxfmt, writes in place (format:check to only check)
```

Tests run in Node with Vitest. Linting is oxlint (`.oxlintrc.json`) and formatting is oxfmt
(`.oxfmtrc.json`).

## Structure

- `src/main.js` — UI wiring, canvas drawing and the render loop.
- `src/lib/` — the audio engine, worklet processor and DSP modules.
- `test/` — Vitest suites for the pure modules.

`docs/architecture.md` has the full tree.

## The docs are binding

`docs/` holds accepted architecture decisions with the reasoning written out. Read the relevant one
before working in its area — most entries exist because the naive approach fails in a way that looks
like an algorithm bug rather than a mistake.

- **`architecture.md`** — build tool, worklet loading, dev environment, deployment.
- **`detection-pipeline.md`** — the three-layer split from raw samples to needle motion.
- **`yin-implementation.md`** — how `yin.js` follows the YIN paper, and what is easy to get wrong.
- **`difference-function-complexity.md`** — the FFT-based difference function.
- **`wasm-migration.md`** — future Rust/C port of the YIN kernel. Explicitly _not planned_; recorded
  so the current design doesn't foreclose it.

## Architectural constraints that drive everything

**The worklet cannot be part of the main module graph.** `audioWorklet.addModule()` takes a URL to a
separately-emitted file evaluating in `AudioWorkletGlobalScope` — no `window`, `document`, `fetch`,
or timers. Load it via `import url from './lib/pitch-processor.js?worker&url'` with
`worker: { format: 'es' }` in the Vite config. **Never put the processor in `public/`** — that skips
content hashing, and a stale cached processor produces silently wrong pitch readings. Asset hashing
is the main reason Vite was chosen over no build step at all.

**The worklet cannot be hot-swapped.** Re-registering a processor name on the same `AudioContext`
throws. UI modules get HMR; processor/DSP modules must full-reload. Vite's default already does
this — don't add `import.meta.hot.accept` to a module in the worklet's import chain.

**Keep `src/lib/yin.js` a pure module** — `new Yin(size, sampleRate)`, then
`detect(buffer) → { frequency, confidence } | null`. No Web Audio, no worklet globals, no I/O. This is the single most important
structural rule in the repo. It enables Node unit tests against synthetic signals, offline WAV
replay, and the WASM swap point.

**Layer the pipeline correctly** — reject at the source, smooth at the sink, never smooth across bad
data. Gating (RMS, confidence, parabolic interpolation) lives in the processor; median filtering,
cents conversion, and note hysteresis live in `engine.js` on the main thread; only cosmetic
exponential damping lives in the render loop. Averaging an octave error into a valid reading yields
a number that was never true. `detection-pipeline.md` has the full rationale and a latency budget
(~300ms on paper, judged fine in use) with an ordered list of what to cut first.

## Traps that masquerade as DSP bugs

- **Never hardcode the sample rate.** `AudioContext.sampleRate` is device-dependent (48000 is common,
  not 44100). In the worklet, read it from the `sampleRate` global. Hardcoding is a systematic ~9%
  error that looks exactly like a broken tau→Hz conversion.
- **Disable `echoCancellation`, `noiseSuppression`, and `autoGainControl`** in `getUserMedia`. They
  are tuned for speech and mangle a sustained guitar tone.
- **`getUserMedia` needs a secure context.** `localhost` is exempt; `http://192.168.x.x:5173` is
  **not** — the mic is simply never granted. Phone testing requires `@vitejs/plugin-basic-ssl` or
  `mkcert`.
- **`AudioContext` starts suspended** and must be resumed from a user gesture.
- **Don't allocate or `postMessage` inside `process()`.** It runs every 128 frames (~2.7ms at 48kHz)
  on a realtime thread. Pre-allocate once; post only on completed detections.
- **Don't shrink the analysis window below 4096.** Bass low E (41.2Hz) has a ~1165-sample period at
  48kHz and YIN needs at least two periods. 2048 is only enough for guitar.
- **Keep the rejection hold longer than the window.** `REJECTION_THRESHOLD` must exceed
  `WINDOW_SIZE / HOP_SIZE`, or the display can blank on repeat plucks.
