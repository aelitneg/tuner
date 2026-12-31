# Wiener–Khinchin: why an FFT gives you autocorrelation

A study note on the maths behind `difference()` in `src/lib/yin.js`. It is background, not an
architecture decision. For how the project uses it, see `docs/difference-function-complexity.md`.

## The question

YIN needs the autocorrelation of the signal at every lag `τ`:

```
r(τ) = Σ x(n)·x(n+τ)
```

Computed directly, that is O(n²). The FFT gets every lag at once in O(n log n):

1. FFT the signal → `X`
2. Multiply the spectrum by its own conjugate → `X(k)·conj(X(k)) = |X(k)|²`, the **power spectrum**
3. Inverse-FFT the result → `r(τ)` for every `τ`

The **Wiener–Khinchin theorem** says step 3 works. This note shows why.

## The key idea: points around a circle cancel

Everything rests on this sum, for an integer `j`:

```
(1/N) Σₖ e^(2πikj/N)      k = 0 … N−1
```

Each term is a point on the unit circle, and each step of `k` rotates it by `j/N` of a turn.

- **`j` is a multiple of `N`:** every step is a whole number of turns, so every term is exactly
  `1`. The sum is `N`, and dividing by `N` gives **1**.
- **`j` is not a multiple of `N`:** the points are spread evenly around the circle. No single term
  is zero, but **together they cancel**, like arrows from the centre of a regular polygon to its
  corners. The result is **0**.

With `N = 4`:

| `j` | Terms           | Sum |
| --- | --------------- | --- |
| 0   | `1 + 1 + 1 + 1` | 4   |
| 1   | `1 + i − 1 − i` | 0   |
| 2   | `1 − 1 + 1 − 1` | 0   |
| 4   | `1 + 1 + 1 + 1` | 4   |

The algebraic version: let `w = e^(2πij/N)`. When `w ≠ 1`, the geometric series gives
`(wᴺ − 1)/(w − 1)`. Since `wᴺ = e^(2πij) = 1` for any integer `j`, the numerator is 0.

So the sum acts as a switch: 1 when `j ≡ 0 (mod N)`, otherwise 0.

## The derivation

Use two real signals, `x` and `h`, since that is what the code does. Setting `h = x` gives
Wiener–Khinchin.

Write out both spectra from the DFT definition:

```
X(k)       = Σₘ x(m)·e^(−2πikm/N)
conj(H(k)) = Σₙ h(n)·e^(+2πikn/N)
```

Inverse-transform their product and move the sum over `k` to the inside:

```
IFFT(X·conj(H))(τ) = Σₙ Σₘ h(n)·x(m) · [ (1/N) Σₖ e^(2πik(n−m+τ)/N) ]
```

The bracket is the switch from above, with `j = n − m + τ`. It keeps only the terms where
`m ≡ n + τ (mod N)`:

```
IFFT(X·conj(H))(τ) = Σₙ h(n)·x((n+τ) mod N)
```

That is the correlation of `h` with `x`. With `h = x`, the product is `|X(k)|²` and the result is
the autocorrelation.

## The catch: `mod N` wraps around

The result is a _circular_ correlation. When `n + τ` runs past the end of the signal, it wraps back
to the start and mixes in samples that don't belong.

The usual fix is to zero-pad the signal to at least twice its length. `yin.js` avoids the wrap
another way. `h` is the first half of the window (`W = N/2` samples, then zeros), and only lags
below `W` are used. The largest index is then:

```
(W − 1) + (W − 1) = N − 2
```

That is still inside the window, so nothing wraps and no extra padding is needed.

## In the code

| Maths                           | `difference()` in `src/lib/yin.js`   |
| ------------------------------- | ------------------------------------ |
| `x`, the full window            | `xRe`, `xIm`                         |
| `h`, the first half, then zeros | `hRe`, `hIm`                         |
| `X·conj(H)`                     | the loop that computes `re` and `im` |
| `r(τ)`                          | `hRe[t]`, after `inverseTransform()` |

The inverse transform uses the forward one through the conjugate trick:
`IFFT(X) = (1/N)·conj(FFT(conj(X)))`.
