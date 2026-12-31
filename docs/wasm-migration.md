# Future Architecture: Porting YIN to WebAssembly

Status: **not planned for now** — recorded so the current design doesn't foreclose it
Date: 2026-08-04

The current implementation is JavaScript YIN running in an `AudioWorkletProcessor`
(see `architecture.md`). This document captures how a future port to C / C++ / Rust would work,
and the one decision in the present design that keeps that door open.

## The short version

Vite does **not** build the WASM. It ingests it. The build is two-stage:

```
cargo build --target wasm32-unknown-unknown   →   yin.wasm
                          ↓
        Vite treats yin.wasm as a static asset
                          ↓
        hashed, emitted to dist/assets/, served from the CDN
```

The first stage is wired in as an npm `prebuild` script or a small Vite plugin that shells out
to the toolchain. Vite's job is hashing, emitting, and handing back a URL. The app stays purely
static and the deployment story is unchanged.

## Where the actual friction is (it isn't Vite)

Vite offers three ways to load `.wasm`:

```js
import init from './yin.wasm?init'; // → init() returns Promise<Instance>
import url from './yin.wasm?url'; // → fetch + instantiate yourself
import { yin } from './yin.wasm'; // → direct ESM import (Vite 8.1+)
```

All three ultimately `fetch()` the file. **`AudioWorkletGlobalScope` has no `fetch`.** So none
of them work _inside_ the processor. This is a Web Audio constraint — it would apply with any
bundler, or with no bundler at all.

## The pattern that works

Compile on the main thread, ship the compiled module across the port. `WebAssembly.Module` is on
the structured-clone list specifically so this is possible.

```js
// src/lib/engine.js — main thread
import wasmUrl from './yin.wasm?url';

const bytes = await fetch(wasmUrl).then((r) => r.arrayBuffer());
const module = await WebAssembly.compile(bytes);

node.port.postMessage({ type: 'wasm', module });
```

```js
// src/lib/pitch-processor.js — worklet scope
this.port.onmessage = ({ data }) => {
  if (data.type === 'wasm') {
    // Instantiation from an already-compiled module is SYNCHRONOUS.
    // That's what makes this safe here — awaiting a network round trip would not be.
    this.instance = new WebAssembly.Instance(data.module, {});
    this.exports = this.instance.exports;
    this.heap = new Float32Array(this.exports.memory.buffer);
  }
};
```

The alternative — inlining the `.wasm` as base64 into the worklet chunk — also works and avoids
the handshake, but bloats the chunk and loses streaming compilation. Prefer the port handoff.

## Skip wasm-bindgen and Emscripten

Both generate JS glue that assumes a browser or worker global scope: `fetch`, `TextDecoder`,
sometimes `self`. `AudioWorkletGlobalScope` is a minimal scope and does not reliably provide
these, so the glue misbehaves in ways that are tedious to diagnose.

None of it is needed. YIN's interface is about as glue-free as an FFI gets — samples in, one
float out:

```rust
// no_std, one exported function, one linear memory
#[no_mangle]
pub extern "C" fn yin(ptr: *const f32, len: usize, sample_rate: f32) -> f32
```

```c
// or in C, compiled with clang --target=wasm32 -nostdlib
__attribute__((export_name("yin")))
float yin(const float* buf, int len, float sample_rate);
```

Call it via raw `WebAssembly.Instance` with **zero JS runtime**. Write samples into
`exports.memory` at a known offset, call the export, read the result.

This is also the version where you actually learn what's happening at the boundary, which is
the point of the project.

## Realtime constraints inside `process()`

`process()` runs every 128 frames — roughly 2.7ms at 48kHz — on a realtime audio thread.
Missing the deadline produces audible glitches and dropped analysis frames.

- **Pre-allocate everything at init.** No allocation in the hot path.
- **Never call `memory.grow()` during analysis.** Growth **detaches the existing
  `ArrayBuffer`**, invalidating every `Float32Array` view you're holding. Size the memory once
  at instantiation for the largest analysis window you'll use.
- **No `postMessage` per block.** Post only on completed detections.
- Consider **wasm SIMD** (`-msimd128` / `target-feature=+simd128`) for the difference function
  and cumulative mean normalization — that's where YIN spends its time. Widely supported now.
- No threads needed. Threads would require `SharedArrayBuffer`, which would require
  cross-origin isolation (COOP/COEP headers). Not worth it for a single-voice detector.

## Migration path

The current design already contains the swap point. `src/lib/yin.js` is a pure module with no
Web Audio or worklet dependencies:

```js
const yin = new Yin(windowSize, sampleRate);
yin.detect(buffer); // → { frequency, confidence } or null
```

The port then consists of:

1. Translate `yin.js` to Rust/C with the same signature semantics.
2. Add the build step; emit `yin.wasm` into `src/lib/`.
3. Replace the `yin.detect()` call in `pitch-processor.js` with a memory write + export call.
4. **Keep `yin.js`.** It becomes the oracle.

The processor barely changes. Everything else is untouched.

## Testing the port against the JS oracle

Retaining the JS implementation is the main reason the port is low-risk:

- Run both over the same input buffers; assert agreement within a tight tolerance (sub-cent).
- Diff across the guitar range (E2 82.41Hz → E4 329.63Hz), including the octave-error cases
  YIN is prone to — those are exactly where a subtle porting bug (off-by-one in the tau loop,
  `f32` vs `f64` accumulation in the cumulative mean) will show up.
- Replay recorded WAVs through both. Divergence localizes the bug to the port rather than to
  the algorithm.
- Both run in Node, so this stays a plain unit-test suite.

## What would trigger doing this

Nothing yet. Reasonable triggers:

- JS YIN measurably missing the `process()` deadline at the desired window size.
- Wanting a larger analysis window (better low-E resolution) than JS can afford.
- Wanting to learn the WASM toolchain for its own sake — a legitimate reason on this project.

Until then the JS implementation is the product, and this document is a note that the current
structure doesn't need to change to accommodate the switch.
