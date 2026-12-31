# YIN Implementation Notes

Status: accepted
Date: 2026-08-16

How `src/lib/yin.js` follows de Cheveigné & Kawahara, _"YIN, a fundamental frequency estimator for
speech and music"_ (JASA, 2002), and the details that are easy to get wrong.

Most of these mistakes are invisible with a clean synthetic tone, which has one obvious dip. A real
microphone signal has harmonics, noise and several competing dips, so small errors change which one
wins. **Test with a microphone as well as an oscillator.**

Step numbers below are the paper's. Step 2, the difference function, has its own document:
`difference-function-complexity.md`.

## Step 3: cumulative mean normalized difference

```
d'(τ) = 1                                    if τ = 0
d'(τ) = d(τ) / [ (1/τ) · Σ_{j=1}^{τ} d(j) ]  otherwise
```

**The sum includes `j = τ`.** Leaving out that last term makes `d'(1)` divide by zero, when it should
always be 1. It also inflates every other value, most of all at short lags.

The code keeps a running `sum`, so this step is O(n):

```js
sum += dx[t]; // add the current lag first
cm[t] = dx[t] / ((1 / t) * sum);
```

## Step 4: absolute threshold

> "The solution we propose is to set an absolute threshold and choose the **smallest value of τ**
> that gives a minimum of d′ deeper than that threshold. **If none is found, the global minimum is
> chosen instead.**"

The order matters:

1. Take the **first** local minimum below the threshold (0.1) and stop looking.
2. Only if there isn't one, use the deepest local minimum (`absMin`).

Don't keep searching for a deeper dip. A periodic signal also dips at multiples of its period, and
one of those can be slightly deeper. Choosing it reports a note that is too low, often by an octave.

If there is no local minimum at all, `detect()` returns `null`.

## Step 5: parabolic interpolation

A lag is a whole number of samples, which is too coarse for tuning, so the code fits a parabola
around the chosen minimum.

**It interpolates the raw difference `dx`, not the normalized `cm`.** The paper explains why:

> "Actually, one finds that the estimate obtained in this way is slightly biased. To avoid this
> bias, the abscissa of the corresponding minimum of the raw difference function d(τ) is used
> instead."

## Confidence

> "The value d′(T) may be used as a confidence indicator (large values indicate that the F0 estimate
> is likely to be unreliable)..."

`detect()` returns this inverted, as `confidence = 1 − d'(τ)`, so higher is better.
`yin.js` only reports it. Rejecting low values is the processor's job; see `detection-pipeline.md`.
