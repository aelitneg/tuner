import FFT from './fft.js';

const ABS_MIN_THRESHOLD = 0.1;

class Yin {
  /**
   * Initialise YIN algorithm resources.
   *
   * @param {number} size Buffer size for detect()
   * @param {number} fs Sample rate of input signal
   */
  constructor(size, fs) {
    /** @type {number} Number of samples */
    this.N = size;

    /** @type {number} Comparison window (number of lags) */
    this.W = Math.floor(size / 2);

    /** @type {number} Sample rate */
    this.fs = fs;

    /** @type {number} FFT length, size rounded up to power of 2 */
    const length = Math.pow(2, Math.ceil(Math.log2(this.N)));

    // Pre-allocated buffers for FFT operations
    this.xRe = new Float64Array(length);
    this.xIm = new Float64Array(length);

    this.hRe = new Float64Array(length);
    this.hIm = new Float64Array(length);

    this.fft = new FFT(length);

    this.dx = new Float64Array(this.N);
    this.E = new Float64Array(this.N);

    this.cm = new Float64Array(this.W);
  }

  /**
   * Calculate the difference function.
   *
   * @param {Float32Array} x Input signal
   * @returns {Float64Array}
   */
  difference(x) {
    this.xRe.fill(0);
    this.xRe.set(x);
    this.xIm.fill(0);

    this.hRe.fill(0);
    this.hRe.set(x.subarray(0, this.W));
    this.hIm.fill(0);

    this.fft.transform(this.xRe, this.xIm);
    this.fft.transform(this.hRe, this.hIm);

    for (let n = 0; n < this.hRe.length; n++) {
      const re = this.xRe[n] * this.hRe[n] - this.xIm[n] * this.hIm[n] * -1;
      const im = this.xRe[n] * this.hIm[n] * -1 + this.xIm[n] * this.hRe[n];

      this.hRe[n] = re;
      this.hIm[n] = im;
    }

    this.fft.inverseTransform(this.hRe, this.hIm);

    for (let t = this.N - 1; t >= 0; t--) {
      this.E[t] = (this.E[t + 1] ?? 0) + x[t] ** 2;
    }

    const energy = (t) => this.E[t] - this.E[t + this.W];

    for (let t = 0; t < this.W; t++) {
      this.dx[t] = energy(0) + energy(t) - 2 * this.hRe[t];
    }

    return this.dx;
  }

  /**
   * Detect pitch of an input signal.
   *
   * @param {Float32Array} x Input signal
   * @returns {{ frequency: number; confidence: number } | null}
   */
  detect(x) {
    const dx = this.difference(x);

    /** Step 3 - Cumulative Mean */
    const cm = this.cm;
    cm.fill(0);

    let sum = 0;
    for (let t = 0; t < this.W; t++) {
      if (t === 0) {
        cm[t] = 1;
        continue;
      }

      sum += dx[t];

      cm[t] = dx[t] / ((1 / t) * sum);
    }

    // Find index of min non-zero lag dip
    let min;
    let absMin; // Step 4 - Absolute Threshold
    for (let i = 1; i < cm.length - 1; i++) {
      if (cm[i - 1] > cm[i] && cm[i] < cm[i + 1]) {
        // Track absolute minimum value as a fallback
        if (absMin === undefined || cm[i] < cm[absMin]) {
          absMin = i;
        }

        if (cm[i] < ABS_MIN_THRESHOLD) {
          min = i;
          break; // exit at first minimum below threshold
        }
      }
    }

    if (absMin === undefined) {
      return null;
    }

    min = min ?? absMin;

    /** Step 6 - Interpolation */
    const offset = (dx[min - 1] - dx[min + 1]) / (2 * (dx[min - 1] - 2 * dx[min] + dx[min + 1]));

    const frequency = this.fs / (min + offset);
    const confidence = 1 - cm[min];

    return { frequency, confidence };
  }
}

export default Yin;
