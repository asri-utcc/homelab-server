// Runs the engine off the page's main thread. In: {id, text, voice, speed} | {cancel: true}. Out: {ready} | {id, samples} | {id, done, ms, firstMs} | {id, error}
// SPDX-License-Identifier: Apache-2.0
import { CapyTTS } from "./index.js";
const loading = CapyTTS.load(new URL("./", import.meta.url)); let current = 0;
loading.then(() => postMessage({ ready: true }), (e) => postMessage({ error: e.message }));
onmessage = async ({ data: { id, text, voice, speed } }) => {
  current = id ?? 0; if (!id) return;
  try {
    const tts = await loading; let busy = 0, firstMs = 0, i = 0;
    for (const s of tts.sentences(text)) {
      await new Promise((r) => setTimeout(r)); if (current !== id) return; // a cancel or a newer text arrived
      const t = performance.now(); tts.sentence(s, { voice, speed, lead: i++ ? 0.25 : 0.1 }, (a) => { firstMs ||= performance.now() - t; const samples = a.slice(); postMessage({ id, samples }, [samples.buffer]); }); busy += performance.now() - t;
    }
    postMessage({ id, done: true, ms: busy, firstMs });
  } catch (e) { postMessage({ id, error: e.message }); }
};
