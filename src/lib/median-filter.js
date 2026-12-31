class MedianFilter {
  /**
   * Filter that tracks the median of an array of values.
   *
   * @param {number} [filterLength=5] Default is `5`
   */
  constructor(filterLength = 5) {
    this.buffer = new Float32Array(filterLength);
  }

  /**
   * Shifts value into filter.
   *
   * @param {number} value
   * @returns {number | undefined}
   */
  push(value) {
    if (typeof value !== 'number') return;

    this.buffer.copyWithin(0, 1);
    this.buffer[this.buffer.length - 1] = value;

    return this.median;
  }

  /**
   * Empties the current filter values.
   *
   * @returns {number} Median
   */
  reset() {
    this.buffer.fill(0);
    return this.median;
  }

  get median() {
    const sorted = [...this.buffer].sort((a, b) => a - b);
    return sorted[Math.floor(this.buffer.length / 2)];
  }
}

export default MedianFilter;
