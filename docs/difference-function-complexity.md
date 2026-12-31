# Difference Function: O(n log n) with an FFT

Status: accepted
Date: 2026-08-16

How step 2 of YIN, the difference function, is computed in `src/lib/yin.js`, and why it uses an FFT.
Companion to `yin-implementation.md`, which covers the other steps. The maths behind the FFT method
is in `notes/wiener-khinchin.md`.

## The problem

YIN compares the signal with a delayed copy of itself at every lag `τ`:

```
d(τ) = Σ (x[i] − x[i+τ])²      i = 0 … W−1
```

`W` is half the analysis window. Computed directly, that is `W` sums of `W` terms: O(n²), or about
4.2 million squared differences per detection for a 4096-sample window.

That matters because detection runs inside `process()`, on the realtime audio thread, where a
callback has about 2.67ms at 48kHz. Overrunning it can drop or break up the incoming audio. The
buffer then no longer holds a continuous slice of the signal, and the result **looks like a pitch
detection bug, not a performance problem**. A steady synthetic tone can hide it; a live microphone
won't.

## The method

Expand the square (Eq. 7 in the YIN paper):

```
d(τ) = energy(0) + energy(τ) − 2·r(τ)
```

- **`energy(τ)`** is `Σ x[i+τ]²`, the energy of the `W` samples starting at `τ`. One backward pass
  builds a running total `E`, and then `energy(τ) = E[τ] − E[τ+W]`. This is O(n) for all lags.
- **`r(τ)`** is `Σ x[i]·x[i+τ]`, the correlation of the first half of the window with the full
  window. The FFT gives every lag at once: `r = IFFT(X·conj(H))`, where `X` is the spectrum of the
  full window and `H` is the spectrum of its first half. This is O(n log n).

Combining them is one more O(n) loop, so the total is **O(n log n)**: three FFTs plus a few linear
passes.

### No extra zero-padding

FFT correlation is circular, so it normally needs padding to twice the length. Here the first-half
signal is already followed by `W` zeros, and only lags below `W` are used. The largest index is
`N − 2`, so nothing wraps. The FFT length is the window size, rounded up to a power of two.

## Design choices

- **A hand-written radix-2 FFT**, in `src/lib/fft.js`. The project has no runtime dependencies and
  exists for learning DSP. Radix-2 needs a power-of-two length, which suits a 4096 window.
- **The correlation lives in `yin.js`, not in the `FFT` class**, so the paper's equation stays next
  to the code that implements it.
- **Buffers are allocated once**, in the `Yin` constructor. Allocating on the audio thread gives the
  garbage collector a reason to interrupt it.

## Alternative considered

The paper also describes updating per-lag sums as new samples arrive. That avoids an FFT, but the
work still grows with the number of lags for every new sample. The FFT version is simpler to test,
because each detection depends only on its own window.

## Testing

`test/yin.test.js` tests the difference function. `test/fft.test.js` checks the forward and inverse
transforms against a naive DFT.
