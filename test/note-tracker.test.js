import { expect, test } from 'vitest';

import NoteTracker from '../src/lib/note-tracker.js';

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

test('holds the note until more than 60 cents away', () => {
  const tracker = new NoteTracker();
  expect(tracker.push(hz(69)).note).toBe('A4');
  expect(tracker.push(hz(69.59)).note).toBe('A4');
  expect(tracker.push(hz(69.61)).note).toBe('A#4');
  expect(tracker.push(hz(69.45)).note).toBe('A#4');
  expect(tracker.push(hz(69.39)).note).toBe('A4');
});

test('reset forgets the held note', () => {
  const tracker = new NoteTracker();
  tracker.push(hz(69));
  tracker.reset();
  expect(tracker.push(hz(69.55)).note).toBe('A#4');
});
