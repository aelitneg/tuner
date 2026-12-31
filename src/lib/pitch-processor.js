import rms from '../lib/rms.js';
import Yin from '../lib/yin.js';

const WINDOW_SIZE = 4096; // Number of samples used for pitch detection
const HOP_SIZE = 1024; // Number of samples between pitch detection calls
const SILENCE_THRESHOLD = -55; // dBFS
const CONFIDENCE_THRESHOLD = 0.85; // Minimum detection confidence to return results
const REJECTION_THRESHOLD = 6; // Number of rejections to hold before reporting silence

class PitchProcessor extends AudioWorkletProcessor {
  /**
   * Detects the fundamental frequency of the incoming audio.
   *
   * Two types of messages are emitted over the port to the AudioWorkletNode Silence messages are
   * emitted when no detection is possible. Pitch messages are emitted with a payload containing the
   * detected frequency and a confidence value.
   */
  constructor() {
    super();

    this.buffer = new Float32Array(WINDOW_SIZE);
    this.yin = new Yin(WINDOW_SIZE, sampleRate);

    this.pending = 0; // Number of samples awaiting detection
    this.rejections = 0; // Number of detection confidence rejections
  }

  /**
   * Audio processing callback.
   *
   * @param {Float32Array[][]} param0
   * @returns {boolean}
   */
  process([[samples]]) {
    // Skip processing if no audio
    if (!samples) return true;

    // Copy audio to pitch detection buffer
    const len = samples.length;
    this.buffer.copyWithin(0, len);
    this.buffer.set(samples, WINDOW_SIZE - len);
    this.pending += len;

    if (this.pending < HOP_SIZE) return true;

    // RMS gate
    if (rms(this.buffer) < 10 ** (SILENCE_THRESHOLD / 20)) {
      this.port.postMessage({ type: 'silence' });
      this.pending = 0;
      this.rejections = 0;
      return true;
    }

    const result = this.yin.detect(this.buffer);

    // Detection gate
    if (!result) {
      this.port.postMessage({ type: 'silence' });
      this.pending = 0;
      this.rejections = 0;
      return true;
    }

    // Confidence Gate
    if (result.confidence < CONFIDENCE_THRESHOLD) {
      this.pending = 0;
      this.rejections += 1;

      if (this.rejections > REJECTION_THRESHOLD) {
        this.port.postMessage({ type: 'silence' });
      }

      return true;
    }

    this.port.postMessage({
      type: 'pitch',
      payload: {
        ...result,
      },
    });
    this.pending = 0;
    this.rejections = 0;
    return true;
  }
}

registerProcessor('pitch-processor', PitchProcessor);
