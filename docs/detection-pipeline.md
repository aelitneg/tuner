# Detection Pipeline: Gating, Smoothing, and Layering

Status: accepted
Date: 2026-08-04

Companion to `architecture.md`. Covers what happens between "YIN returns a number" and "the
needle moves," and — more importantly — **which layer each step belongs to**.

## The governing principle

Two things get conflated under "smoothing":

1. **Rejecting bad estimates** — octave errors, pluck transients, silence. These are _wrong_,
   not noisy.
2. **Smoothing needle motion** — making a correct-but-jittery value pleasant to look at.

> **Reject at the source, smooth at the sink, and never smooth across bad data.**

A median filter that mixes a valid 82.4Hz reading with an octave error at 164.8Hz produces a
number that was never true. Gating must happen before any averaging.

This splits cleanly across three layers.

---

## Before the pipeline: lowpass input filter

`engine.js` puts a `BiquadFilterNode` between the mic and the processor:

```
mic → lowpass (1 kHz) → pitch processor
```

Broadband noise lowers YIN's confidence, so in a noisy room good notes get rejected. The lowpass
removes noise above the range that matters while keeping the fundamentals and their lower
harmonics. It changes the level of each harmonic, not its frequency, so it doesn't shift the
pitch of a sustained note.

**`Q` is in dB for `lowpass` and `highpass`.** It is set to −3, which is effectively Butterworth:
flat, with no peak at the cutoff. The textbook value of 0.707 would add a small peak, as would the
default of 1.

**There is no highpass for now, to keep bass tuning possible.** One at 60Hz would cut rumble, but
it would also cut a bass low E (41.2Hz) by about 7dB. If rumble becomes a problem, revisit it with a lower cutoff or a
guitar-only mode.

The browser's own `noiseSuppression` is not a substitute. See `architecture.md`.

---

## Layer 1 — Processor (audio thread): gating only

`src/lib/pitch-processor.js`. Everything that needs the raw sample buffer or YIN's internals.

### RMS gate

Below threshold, emit a silence marker — not a pitch. Prevents the needle drifting on room noise.

The threshold is **−55 dBFS**. At −40 dBFS a plucked string dropped below the gate after about
1.5s, because `autoGainControl` is off and mic levels stay low. The gate can sit this low because
the confidence gate behind it rejects room noise as well.

### Confidence gate

YIN hands you aperiodicity for free: the CMNDF value at the chosen tau. `yin.js` returns it
inverted, as `confidence = 1 − d′(τ)`, so higher is better and the value can be negative. Reject
anything below **0.85** (aperiodicity above 0.15) rather than smoothing it.

This also handles pluck transients — the first ~50ms of a plucked string is inharmonic and
scores badly on its own. The hold below keeps those rejections from blanking the display.

#### Hold before reporting silence

A rejected frame posts **nothing** for the first 6 consecutive rejections, so the last good
reading stays on screen. From the 7th onwards it posts `silence`. An accepted detection, a level
below the RMS gate, or YIN finding no dip resets the count.

Posting `silence` on every rejection would reset the median filter, so a single weak frame in a
decaying note would blank the needle until the filter refilled. At a 1024-sample hop (~21ms
@ 48kHz), 6 rejections hold for about 128ms.

**The hold must outlast the analysis window.** After a pluck, the window contains a mix of the old
note, the muted string and the new attack until all of it slides out: 4096 samples, or about 85ms,
which is at least 4 detections. A hold of 3 blanked the display on repeat plucks, worst on the low
strings. If the window or hop changes, recheck this:

```
REJECTION_THRESHOLD > WINDOW_SIZE / HOP_SIZE
```

The cost is that the last reading stays up slightly longer once a note becomes unreadable.

A rejected frame must still consume its hop (`pending = 0`). Otherwise detection reruns on the
next 128-sample block, and the 6 rejections are spent on nearly identical audio within ~16ms.

### Parabolic interpolation

Interpolate around the tau minimum (YIN step 5). **Do this before adding any filtering.**

It isn't smoothing — it's sub-sample accuracy. Without it, tau is integer-valued, so at E4
(329.6Hz, tau ≈ 146 samples @ 48kHz) adjacent taus are ~12 cents apart. The result is
stair-stepping that _looks_ like jitter but is quantization, and no downstream filter fixes it
properly. Interpolating removes more apparent noise than anything else in this document.

### Output contract

```js
// on a valid detection
this.port.postMessage({ type: 'pitch', payload: { frequency, confidence } });

// below the RMS gate, no dip found, or more than 6 consecutive low-confidence frames
this.port.postMessage({ type: 'silence' });

// during the hold: no message
```

**Nothing downstream should ever see a low-confidence value.** That's the whole job of this
layer.

---

## Layer 2 — Engine / node wrapper (main thread): the actual smoothing ★

`src/lib/engine.js`. This is where filtering belongs, and the reasoning is worth recording:

- It operates on the **detection stream**, not on samples. With a 4096-sample window and a
  1024-sample hop, that's ~47 detections/sec — nowhere near realtime-critical.
- It doesn't need the audio thread. Putting it there spends realtime budget on work that
  doesn't need it.
- It keeps the processor minimal, which directly shrinks the eventual WASM port surface
  (see `wasm-migration.md`). Median filters and hysteresis stay JS forever; only the DSP kernel
  crosses the FFI boundary.
- It's trivially unit-testable — feed a synthetic detection stream with injected octave errors
  and assert the output.

### Median filter, 5-tap, over accepted detections

**Median, not mean.** An octave error is an impulsive outlier at exactly 2× or 0.5×. A mean gets
dragged by it; a median rejects it outright. This is the single highest-value filtering step.

At ~47 detections/sec, 5 taps spans about 107ms with roughly 43ms of group delay.

### Convert to cents here, once

```js
const cents = 1200 * Math.log2(hz / refHz);
```

### Hysteresis on note selection

Sitting halfway between two notes flickers the note name back and forth. Require crossing
**~60 cents** to switch rather than 50.

---

## Layer 3 — Render loop (canvas): cosmetic damping only

`src/main.js` — the needle is drawn as part of the canvas, so this runs inside the `rAF` loop.

Exponential smoothing toward the target, with two things that are easy to get wrong:

### Smooth in cents, not Hz

A 2Hz wobble is **42 cents at E2** and **10 cents at E4**. Smoothing in Hz makes the needle
behave completely differently across the neck. Cents is both the perceptual domain and the
display domain.

### Make the coefficient frame-rate independent

```js
const tau = 0.15; // seconds; lower is snappier, higher is smoother
const alpha = 1 - Math.exp(-dt / tau); // NOT a fixed alpha
displayCents += (targetCents - displayCents) * alpha;
```

A fixed alpha silently changes feel between a 60Hz and a 120Hz display, and behaves badly on a
dropped frame. A critically damped spring is a reasonable later upgrade if the needle should
settle rather than asymptote, but the EMA is the right starting point.

---

## Latency budget

| Stage                          | Cost       |
| ------------------------------ | ---------- |
| Window fill (hop 1024 @ 48kHz) | ~21ms      |
| Window latency (4096 samples)  | ~85ms      |
| Median group delay (5 taps)    | ~43ms      |
| Display EMA (τ = 0.15)         | ~150ms     |
| **Total**                      | **~300ms** |

This is a conservative sum, not a measurement. It is over the **150–200ms** where tuners are
generally expected to start feeling laggy, but the response was judged good in real use, so these
values stand. The larger window is the price of bass support.

If it feels sluggish, cut in this order:

1. Display `tau` → 0.09 (saves ~60ms)
2. Median → 3 taps (saves ~21ms)
3. Hop size → 512 (saves ~11ms, plus ~21ms of median delay). This doubles the detection rate, so
   raise `REJECTION_THRESHOLD` to 12 to keep the same hold.

**Do not shrink the analysis window.** YIN searches lags up to half the window, so a pitch's period
must fit in that half. At 48kHz:

| Window   | Lowest detectable pitch | Covers                                                               |
| -------- | ----------------------- | -------------------------------------------------------------------- |
| 2048     | ~47Hz                   | Guitar low E (82.4Hz, ~582 samples), but not bass low E              |
| **4096** | ~23Hz                   | Bass low E (41.2Hz, ~1165 samples) and low B (30.9Hz, ~1555 samples) |

2048 is the floor for a guitar-only tuner. Bass needs 4096.

---

## Adaptive damping (later)

Scale `tau` by distance from target: fast while the user is 40 cents out and cranking the peg,
slow and precise once they're within 5 cents. One line, and it's most of why good tuners feel
good.

```js
const tau = 0.05 + 0.1 * (1 - Math.min(Math.abs(err) / 40, 1));
```

Start without it. Add it once the basic chain works, so it's clear what it's actually improving.

---

## Testing

Layer 2 is pure stream logic, so it tests without any audio:

- Feed a detection stream with injected 2× and 0.5× outliers; assert the median rejects them.
- Assert note-name hysteresis doesn't oscillate when parked at exactly 50 cents.
- Assert cents conversion against known frequencies (A4 440 → 0 cents, A#4 466.16 → +100).

Layer 1 gating tests via `yin.js` directly (see `architecture.md`) — synthetic signals below
the RMS threshold and inharmonic noise bursts should both fail the gates.
