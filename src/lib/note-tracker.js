/** @type {string[]} Musical note names */
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** @type {{ freq: number; midi: number }} Reference frequency and note */
const REF_NOTE = {
  freq: 440,
  midi: 69,
};

class NoteTracker {
  /** @type {number | null} held MIDI note number */
  #note;

  /**
   * Push a new value to note tracker. The tracked note is held as long as the pushed frequency is
   * within 60 cents of the previous frequency.
   *
   * @param {number} frequency
   * @returns {{ note: string; cents: number }} Tracked note attributes
   */
  push(frequency) {
    const note = this.toNote(frequency);

    if (!this.note || Math.abs(note - this.note) * 100 > 60) {
      this.note = note;
    }

    return {
      note: this.toName(),
      cents: this.getCents(note),
    };
  }

  /** Clear the current MIDI note. */
  reset() {
    this.#note = null;
  }

  /**
   * Convert a frequency to a fractional MIDI note value.
   *
   * @param {number} frequency Hz
   * @returns {number}
   */
  toNote(frequency) {
    return REF_NOTE.midi + NOTE_NAMES.length * Math.log2(frequency / REF_NOTE.freq);
  }

  /**
   * Get string representation of current MIDI note.
   *
   * @returns {string}
   */
  toName() {
    const name = NOTE_NAMES[this.note % NOTE_NAMES.length];
    const octave = Math.floor(this.note / NOTE_NAMES.length) - 1;

    return `${name}${octave}`;
  }

  /**
   * Current MIDI note value.
   *
   * @returns {number | null}
   */
  get note() {
    return this.#note;
  }

  /** @param {number} note Fractional MIDI note value */
  set note(note) {
    this.#note = Math.round(note);
  }

  /**
   * Calculate cents between note and MIDI note.
   *
   * @param {number} note Measured MIDI note value
   * @returns {number} Cents
   */
  getCents(note) {
    return (note - this.note) * 100;
  }
}

export default NoteTracker;
