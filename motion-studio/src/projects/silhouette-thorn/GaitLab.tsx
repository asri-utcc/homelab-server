/**
 * QA bench for the look-48 silhouette rig: walk start/stop, run, crouch-pick, outfits.
 * Red ticks = where each planted foot touched down; if a heel drifts off its tick, feet are sliding.
 */
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { ADULT, CHILD, RUN, STROLL, WALK, poseAt, type Track } from '../../components/silhouette/rig';
import { Figure, FigureDefs } from '../../components/silhouette/Figure';

const LANES: Array<{ y: number; track: Track; outfit: 'plain' | 'kopiah' | 'jubah' | 'hijab'; s: number; pack?: string; cap?: boolean }> = [
  {
    y: 520,
    s: 0.8,
    outfit: 'jubah',
    cap: true,
    track: {
      spec: ADULT,
      x0: 120,
      facing0: 1,
      acts: [
        { type: 'walk', start: 10, to: 560, style: WALK },
        { type: 'nod', start: 100, dur: 24, amount: 14 },
        { type: 'crouch', start: 112, down: 26, hold: 22, up: 28, reach: 96 },
        { type: 'walk', start: 196, to: 900, style: WALK, carry: true },
      ],
    },
  },
  {
    y: 940,
    s: 0.8,
    outfit: 'hijab',
    track: { spec: ADULT, x0: 980, facing0: -1, acts: [{ type: 'walk', start: 0, to: 120, style: STROLL }] },
  },
  {
    y: 1300,
    s: 0.85,
    outfit: 'plain',
    pack: '#B8443A',
    track: { spec: CHILD, x0: -150, facing0: 1, acts: [{ type: 'walk', start: 10, to: 1250, style: RUN }] },
  },
  {
    y: 1700,
    s: 0.8,
    outfit: 'plain',
    track: { spec: ADULT, x0: 100, facing0: 1, acts: [{ type: 'walk', start: 6, to: 950, style: WALK }] },
  },
];

export const SilhouetteGaitLab: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: 'linear-gradient(#EBC79B, #B98760)' }}>
      <svg width={1080} height={1920} viewBox="0 0 1080 1920">
        <FigureDefs />
        {LANES.map((ln, i) => {
          const pose = poseAt(ln.track, frame, i * 17);
          // contact ticks: sample planted heels over the past frames
          const ticks: number[] = [];
          for (let f = 0; f <= frame; f += 2) {
            const p = poseAt(ln.track, f, i * 17, true);
            for (const leg of p.legs) {
              if (leg.grounded && Math.abs(leg.angle) < 0.5) {
                const wx = Math.round(p.x + p.facing * leg.heel[0] * ln.s);
                if (!ticks.some((t) => Math.abs(t - wx) < 3)) ticks.push(wx);
              }
            }
          }
          return (
            <g key={i}>
              <line x1={0} x2={1080} y1={ln.y} y2={ln.y} stroke="#6b4a36" strokeWidth={2} opacity={0.5} />
              {ticks.map((t, k) => (
                <line key={k} x1={t} x2={t} y1={ln.y + 2} y2={ln.y + 16} stroke="#C0392B" strokeWidth={2} />
              ))}
              <Figure pose={pose} spec={ln.track.spec} groundY={ln.y} scale={ln.s} outfit={ln.outfit} cap={ln.cap} backpack={ln.pack}
                holding={i === 0 && frame >= 150 ? (h) => <circle cx={h[0]} cy={h[1]} r={10} fill="#7a5a2a" /> : undefined}
              />
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
