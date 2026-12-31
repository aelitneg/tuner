/**
 * Calculate the RMS value of a signal.
 *
 * @param {Float32Array} x Input signal
 * @returns {number}
 */
function rms(x) {
  return Math.sqrt(x.reduce((agg, n) => agg + n * n, 0) / x.length);
}

export default rms;
