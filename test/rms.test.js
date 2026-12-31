import { expect, test } from 'vitest';

import rms from '../src/lib/rms.js';

test('RMS of a sine is amplitude / √2', () => {
  const N = 2048;
  const amplitude = 0.5;
  const cycles = 16;
  const x = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    x[i] = amplitude * Math.sin((2 * Math.PI * cycles * i) / N);
  }

  expect(rms(x)).toBeCloseTo(amplitude / Math.SQRT2, 6);
});
