import { describe, expect, test } from 'vitest';

import FFT from '../src/lib/fft.js';
import mulberry32 from './random.js';

test('Matches naive DFT with random input', () => {
  const length = 64;

  const random = mulberry32(42);
  const xRe = Float64Array.from({ length }, () => random() - 0.5);
  const xIm = new Float64Array(length);

  const outRe = xRe.slice();
  const outIm = xIm.slice();

  new FFT(length).transform(outRe, outIm);

  for (let k = 0; k < length; k++) {
    let re = 0;
    let im = 0;

    for (let n = 0; n < length; n++) {
      const angle = (-2 * Math.PI * k * n) / length;
      re += xRe[n] * Math.cos(angle);
      im += xRe[n] * Math.sin(angle);
    }

    expect(outRe[k]).toBeCloseTo(re, 10);
    expect(outIm[k]).toBeCloseTo(im, 10);
  }
});

test('Matches naive inverse DFT with random input', () => {
  const length = 64;

  const random = mulberry32(42);
  const xRe = Float64Array.from({ length }, () => random() - 0.5);
  const xIm = new Float64Array(length);

  const outRe = xRe.slice();
  const outIm = xIm.slice();

  const fft = new FFT(length);

  fft.inverseTransform(outRe, outIm);
  fft.transform(outRe, outIm);

  for (let n = 0; n < length; n++) {
    expect(outRe[n]).toBeCloseTo(xRe[n], 10);
    expect(outIm[n]).toBeCloseTo(xIm[n], 10);
  }
});

test('Throws RangeError for invalid input size', () => {
  expect(() => new FFT(48)).toThrow(RangeError);
});

test('Throws RangeError if input signal is unexpected length', () => {
  const fft = new FFT(8);
  const x = new Float64Array(16);

  expect(() => fft.transform(x, x)).toThrow(RangeError);
});

describe('buildTwiddleTable', () => {
  test('Calculates correct twiddle factors', () => {
    const result = FFT.buildTwiddleTable(4);

    // 1 + 0i
    expect(result[0].re).toBeCloseTo(1);
    expect(result[0].im).toBeCloseTo(0);

    // 0 + (-i)
    expect(result[1].re).toBeCloseTo(0);
    expect(result[1].im).toBeCloseTo(-1);
  });
});

test('buildReversedTable', () => {
  const reversed = FFT.buildReversedTable(8);

  expect(Array.from(reversed)).toEqual([0, 4, 2, 6, 1, 5, 3, 7]);
});

describe('isPowerOfTwo', () => {
  test('Returns true for numbers which are powers of 2', () => {
    const result = FFT.isPowerOfTwo(4096);
    expect(result).toBe(true);
  });

  test('Returns false for numbers which are not powers of 2', () => {
    const result = FFT.isPowerOfTwo(48);
    expect(result).toBe(false);
  });

  test('Returns false for negative numbers', () => {
    const result = FFT.isPowerOfTwo(-8);
    expect(result).toBe(false);
  });
});
