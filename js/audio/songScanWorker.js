// beta5 (Audio Pulse): whole-song scan off the UI thread. Same analyzePCM as the main thread / node harness.
import { analyzePCM } from './songScan.js?v=beta5b';

self.addEventListener('message', async (e) => {
  const d = e.data || {};
  if (!d.pcm) return;
  try {
    let last = -1;
    const scan = await analyzePCM([d.pcm], d.sr, {
      ...(d.opts || {}),
      noYield: true,
      onProgress: (p) => { const q = Math.round(p * 50); if (q !== last) { last = q; self.postMessage({ type: 'progress', p }); } }
    });
    self.postMessage({ type: 'done', scan });
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
});
self.postMessage({ type: 'ready' });
