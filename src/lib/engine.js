import MedianFilter from './median-filter.js';
import NoteTracker from './note-tracker.js';
import pitchProcessorUrl from './pitch-processor.js?worker&url';

const medianFilter = new MedianFilter();
const noteTracker = new NoteTracker();

/** @type {MediaTrackConstraints} */
const constraints = {
  autoGainControl: false,
  echoCancellation: false,
  noiseSuppression: false,
};

/** @type {AudioContext | null} */
let audioCtx = null;

/** @type {AudioWorkletNode | null} */
let pitchProcessorNode = null;

/** @type {MediaStreamAudioSourceNode | null} */
let streamSourceNode = null;

/** @type {BiquadFilterNode | null} */
let filterNode = null;

/** @type {number | null} */
let frequency = null;

/** @type {string | null} */
let note = null;

/** @type {number | null} */
let cents = null;

/**
 * Setup and start the audio engine.
 *
 * @returns {Promise<void>}
 */
export async function start() {
  audioCtx = new AudioContext();

  await audioCtx.audioWorklet.addModule(pitchProcessorUrl);
  pitchProcessorNode = new AudioWorkletNode(audioCtx, 'pitch-processor', {
    numberOfInputs: 1,
    numberOfOutputs: 0,
    channelCount: 1,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers',
  });

  filterNode = new BiquadFilterNode(audioCtx, {
    type: 'lowpass',
    frequency: 1000,
    Q: -3,
  });

  filterNode.connect(pitchProcessorNode);

  pitchProcessorNode.port.addEventListener('message', ({ data }) => {
    switch (data.type) {
      case 'pitch':
        frequency = medianFilter.push(data.payload.frequency);
        if (frequency) ({ note, cents } = noteTracker.push(frequency));
        break;
      case 'silence':
        frequency = medianFilter.reset();
        noteTracker.reset();
        note = cents = null;
        break;
    }
  });
  pitchProcessorNode.port.start();
}

/**
 * Get a list of available audio input devices.
 *
 * @returns {Promise<MediaDeviceInfo[]>}
 */
export async function getAudioInputs() {
  // getUserMedia required to populate device labels
  const mediaStream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
  mediaStream.getTracks().forEach((track) => {
    track.stop();
  });

  const mediaDevices = await navigator.mediaDevices.enumerateDevices();

  return mediaDevices.filter((device) => device.kind === 'audioinput');
}

/**
 * Set audio input device.
 *
 * @param {string} deviceId
 * @returns {Promise<void>}
 */
export async function setAudioInput(deviceId) {
  const mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      ...constraints,
      deviceId: { exact: deviceId },
    },
  });

  if (streamSourceNode) {
    streamSourceNode.disconnect();
    streamSourceNode.mediaStream.getTracks().forEach((track) => {
      track.stop();
    });
  }

  streamSourceNode = new MediaStreamAudioSourceNode(audioCtx, { mediaStream });
  streamSourceNode.connect(filterNode);
}

/**
 * Get the latest pitch detection value.
 *
 * @returns {{ note: string | null; cents: number | null }}
 */
export function getLatest() {
  return { note, cents };
}
