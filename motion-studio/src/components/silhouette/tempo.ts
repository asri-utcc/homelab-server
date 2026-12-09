import { useCurrentFrame } from 'remotion';

/**
 * look-48 house tempo. Scenes are authored in "story frames"; at render time story time runs
 * this much faster than wall-clock, so walks, camera moves and every hand-tuned beat speed up
 * together without retuning offsets. Pair with TTS `"speed": 1.1` so the voice matches.
 */
export const LOOK48_TEMPO = 1.1;

/** current frame in story time (fractional — the rig and interpolate() handle sub-frames) */
export const useStoryFrame = (tempo = LOOK48_TEMPO) => useCurrentFrame() * tempo;

interface TimedCue {
  startFrame: number;
  endFrame: number;
}
interface TimedScene {
  startFrame: number;
  endFrame: number;
  cues?: TimedCue[];
}

/** map a real-time TTS timeline (wall-clock frames) into story frames */
export function toStoryScenes<S extends TimedScene>(scenes: S[], tempo = LOOK48_TEMPO): S[] {
  const k = (v: number) => v * tempo;
  return scenes.map((sc) => ({
    ...sc,
    startFrame: k(sc.startFrame),
    endFrame: k(sc.endFrame),
    cues: sc.cues?.map((c) => ({ ...c, startFrame: k(c.startFrame), endFrame: k(c.endFrame) })),
  }));
}
