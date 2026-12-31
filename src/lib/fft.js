/**
 * @typedef Complex
 * @property {number} re
 * @property {number} im
 */

class FFT {
  /** @type {number} */
  #size;

  /** @type {Complex[]} */
  #twiddles;

  /** @type {number[]} */
  #reversed;

  /**
   * Initialise FFT.
   *
   * @param {number} size Must be a power of 2
   */
  constructor(size) {
    if (!FFT.isPowerOfTwo(size)) {
      throw new RangeError(`input size must be a power of two, received ${size}`);
    }

    this.#size = size;
    this.#twiddles = FFT.buildTwiddleTable(this.#size);
    this.#reversed = FFT.buildReversedTable(this.#size);
  }

  /**
   * Perform FFT in place on input signal.
   *
   * @param {Float64Array} re
   * @param {Float64Array} im
   */
  transform(re, im) {
    if (re.length !== this.#size || im.length !== this.#size) {
      throw new RangeError(`invalid input signal length`);
    }

    let copy;
    for (let i = 0; i < this.#size; i++) {
      const r = this.#reversed[i];

      if (i < r) {
        copy = re[i];
        re[i] = re[r];
        re[r] = copy;

        copy = im[i];
        im[i] = im[r];
        im[r] = copy;
      }
    }

    for (let len = 2; len <= this.#size; len *= 2) {
      const half = len / 2;
      const stride = this.#size / len;

      for (let start = 0; start < this.#size; start += len) {
        for (let k = 0; k < half; k++) {
          const i = start + k;
          const j = i + half;
          const w = this.#twiddles[k * stride];

          const tr = w.re * re[j] - w.im * im[j];
          const ti = w.re * im[j] + w.im * re[j];

          re[j] = re[i] - tr;
          im[j] = im[i] - ti;

          re[i] += tr;
          im[i] += ti;
        }
      }
    }
  }

  /**
   * Perform inverse FFT in place on input signal.
   *
   * @param {Float64Array} re
   * @param {Float64Array} im
   */
  inverseTransform(re, im) {
    for (let n = 0; n < this.#size; n++) {
      im[n] = im[n] * -1;
    }

    this.transform(re, im);

    for (let n = 0; n < this.#size; n++) {
      re[n] = re[n] / this.#size;
      im[n] = (im[n] * -1) / this.#size;
    }
  }

  /**
   * Precalculates twiddle factors for an array of size N.
   *
   * @param {number} N Size of array
   * @returns {Complex[]} N / 2 length
   */
  static buildTwiddleTable(N) {
    const twiddles = Array(N / 2);

    for (let i = 0; i < N / 2; i++) {
      const re = Math.cos((-2 * Math.PI * i) / N);
      const im = Math.sin((-2 * Math.PI * i) / N);

      twiddles[i] = { re, im };
    }

    return twiddles;
  }

  /**
   * Build a table of bit reversed indices.
   *
   * @param {number} N Number of indices
   * @returns {number[]}
   */
  static buildReversedTable(N) {
    const table = [];
    const bits = Math.log2(N);

    for (let i = 0; i < N; i++) {
      let original = i;
      let reversed = 0;
      for (let j = 0; j < bits; j++) {
        const bit = original & 1;
        original >>= 1;
        reversed = (reversed << 1) | bit;
      }
      table[i] = reversed;
    }

    return table;
  }

  /**
   * Checks if n is a positive power of 2.
   *
   * In binary, powers of two have exactly 1 bit set, so subtracting 1 flips the bits. Bitwise AND
   * of these two numbers should be zero.
   *
   * Example:
   *
   *     8    = 1000
   *     7    = 0111
   *     AND  = 0000
   *
   * @param {number} n
   * @returns {boolean}
   */
  static isPowerOfTwo(n) {
    return n > 0 && (n & (n - 1)) === 0;
  }
}

export default FFT;
