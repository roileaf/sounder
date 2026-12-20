import { analyzeSamples } from './audio-features.js';

/** Measures tracks off the main thread, so listening to the library never stutters the game. */
self.onmessage = ({ data: { id, samples, rate, duration, tail, sampled } }) => {
  try {
    self.postMessage({ id, row: analyzeSamples(samples, rate, { duration, tail, sampled }) });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
