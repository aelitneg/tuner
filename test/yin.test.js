import { expect, test } from 'vitest';

import Yin from '../src/lib/yin.js';
import mulberry32 from './random.js';

test('Calculates the difference function', () => {
  const random = mulberry32(42);

  const N = 128;
  const x = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    x[i] = random();
  }

  const dx = new Yin(N, 48000).difference(x);

  const W = N / 2;
  for (let t = 0; t < W; t++) {
    let sum = 0;
    for (let i = 0; i < W; i++) {
      sum += (x[i] - x[i + t]) ** 2;
    }

    expect(dx[t]).toBeCloseTo(sum);
  }
});
