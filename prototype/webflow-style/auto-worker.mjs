import { solveAuto } from './auto-plan.mjs';

self.addEventListener('message', ({ data }) => {
  try {
    const result = solveAuto(data, (value) => self.postMessage({ progress: value }));
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});
