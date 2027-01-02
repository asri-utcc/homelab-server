/* ═══════════════════════════════════════════════════════════════════════════
   Wahid Studio 2D — High-Clarity Anatomical 2D Exercise Illustrator Engine
   Inspired by Leap Fitness / Home Workout clean studio aesthetics:
   - Bright, crisp studio canvas (Light & Dark themes) readable from 2m away
   - Realistic human proportions: hair, face profile, athletic blue tank/tee,
     dark training shorts, warm skin shading, sneakers, soft sky-blue yoga mat
   - Real-time active muscle glow + subtle motion direction arrow + breath bar
   - Covers ALL 18 Homelab Strength Exercises + 4 Quick-Burn Cardio/Mobility moves
   ═══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

  // Two-bone 2D IK solver (optional knee/elbow solver for natural bend)
  function solveIK(ax, ay, bx, by, L1, L2, bendDir = 1) {
    const dx = bx - ax, dy = by - ay;
    const d = Math.max(0.001, Math.min(L1 + L2 - 0.5, Math.hypot(dx, dy)));
    const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    const xm = ax + (a * dx) / d;
    const ym = ay + (a * dy) / d;
    const rx = (-dy * h * bendDir) / d;
    const ry = (dx * h * bendDir) / d;
    return [xm + rx, ym + ry];
  }

  // Tapered anatomical limb segment with soft shading & rounded caps
  function drawSegment(ctx, x1, y1, x2, y2, r1, r2, color, shadeColor = null) {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r1, Math.PI * 0.5, Math.PI * 1.5);
    ctx.lineTo(len, -r2);
    ctx.arc(len, 0, r2, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
    if (shadeColor) {
      ctx.fillStyle = shadeColor;
      ctx.beginPath();
      ctx.moveTo(0, r1 * 0.25);
      ctx.lineTo(len, r2 * 0.25);
      ctx.arc(len, 0, r2, 0.25, Math.PI * 0.5);
      ctx.lineTo(0, r1);
      ctx.arc(0, 0, r1, Math.PI * 0.5, Math.PI * 0.78);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Athletic sneaker
  function drawShoe(ctx, ax, ay, ang, dir = 1, isFar = false) {
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.scale(dir, 1);
    // Upper shoe body
    ctx.fillStyle = isFar ? '#475569' : '#334155';
    ctx.beginPath();
    ctx.moveTo(-5, -4);
    ctx.quadraticCurveTo(5, -5, 13, 0);
    ctx.quadraticCurveTo(16, 2, 14, 5);
    ctx.lineTo(-6, 5);
    ctx.quadraticCurveTo(-8, 2, -5, -4);
    ctx.closePath();
    ctx.fill();
    // White midsole stripe
    ctx.fillStyle = isFar ? '#CBD5E1' : '#F8FAFC';
    ctx.beginPath();
    ctx.roundRect(-6.5, 3.2, 21.5, 2.8, 1.4);
    ctx.fill();
    // Accent stripe
    ctx.fillStyle = isFar ? '#64748B' : '#38BDF8';
    ctx.fillRect(-1, 0, 7, 1.8);
    ctx.restore();
  }

  // Hand / palm
  function drawHand(ctx, x, y, r = 4.2, color = '#E5B293') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Illustrated human head with hair & ear/profile
  function drawHead(ctx, x, y, ang = 0, facing = 1, skin = '#E5B293', hair = '#334155') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(facing, 1);
    // Neck
    ctx.fillStyle = '#D49B79';
    ctx.beginPath();
    ctx.roundRect(-3.8, 6, 7.6, 8, 3);
    ctx.fill();
    // Head oval
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(0, 0, 10.5, 11.8, 0, 0, Math.PI * 2);
    ctx.fill();
    // Subtle nose bump
    ctx.beginPath();
    ctx.arc(9.8, 1.2, 2.1, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.fill();
    // Hair cap (clean sporty short cut)
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(-1, -1.8, 10.8, Math.PI * 0.72, Math.PI * 1.98);
    ctx.quadraticCurveTo(8, -8, 2, -6);
    ctx.quadraticCurveTo(-5, -5, -7, 3);
    ctx.quadraticCurveTo(-11, 2, -9.5, -2);
    ctx.closePath();
    ctx.fill();
    // Ear
    ctx.fillStyle = '#D49B79';
    ctx.beginPath();
    ctx.arc(-2.5, 1.5, 2.4, 0, Math.PI * 2);
    ctx.fill();
    // Focused eye dot
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.arc(5.5, -1, 1.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft anatomical muscle highlight glow (only on active working muscle)
  function drawMuscleGlow(ctx, x, y, rx, ry, ang, alpha) {
    if (alpha <= 0.04) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, Math.max(rx, ry));
    g.addColorStop(0, `rgba(244, 63, 94, ${(alpha * 0.52).toFixed(3)})`);
    g.addColorStop(0.55, `rgba(251, 113, 133, ${(alpha * 0.24).toFixed(3)})`);
    g.addColorStop(1, 'rgba(244, 63, 94, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Clean curved motion cue arrow
  function drawMotionArrow(ctx, x1, y1, x2, y2, color = 'rgba(14, 165, 233, 0.72)') {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 8) return;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.translate(x2, y2);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-7, -4);
    ctx.lineTo(-7, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Palette presets (Light Studio like Leap Fitness, plus Dark Studio option)
  function getPalette(theme) {
    if (theme === 'dark') {
      return {
        bgTop: '#0F172A',
        bgBot: '#09111E',
        matFill: '#16354D',
        matEdge: '#38BDF8',
        shadow: 'rgba(0, 0, 0, 0.42)',
        shirt: '#38BDF8',
        shirtShade: 'rgba(2, 132, 199, 0.35)',
        shorts: '#1E293B',
        shortsShade: 'rgba(2, 6, 23, 0.45)',
        skin: '#E8B898',
        skinFar: '#C89272',
        skinShade: 'rgba(180, 115, 80, 0.25)',
        hair: '#1E293B',
        propFill: '#334155',
        propStroke: '#64748B',
        propAccent: '#F59E0B',
        hudBg: 'rgba(15, 23, 42, 0.78)',
        hudText: '#E2E8F0',
        hudAccent: '#10D998',
        watermark: 'rgba(148, 163, 184, 0.06)',
      };
    }
    return {
      bgTop: '#F8FAFC',
      bgBot: '#F1F5F9',
      matFill: '#CFEFFA',
      matEdge: '#BAE6FD',
      shadow: 'rgba(15, 23, 42, 0.10)',
      shirt: '#4CB7E5',
      shirtShade: 'rgba(14, 116, 168, 0.22)',
      shorts: '#1E242B',
      shortsShade: 'rgba(0, 0, 0, 0.28)',
      skin: '#E7B697',
      skinFar: '#CC9878',
      skinShade: 'rgba(166, 106, 72, 0.22)',
      hair: '#374151',
      propFill: '#CBD5E1',
      propStroke: '#94A3B8',
      propAccent: '#F59E0B',
      hudBg: 'rgba(255, 255, 255, 0.86)',
      hudText: '#0F172A',
      hudAccent: '#00B894',
      watermark: 'rgba(148, 163, 184, 0.09)',
    };
  }

  // Draw complete articulated athlete from pose joints
  function drawAthlete(ctx, pose, P, opts = {}) {
    const {
      hip, sh, head, headAng = 0, facing = 1,
      lKnee, lAnkle, lFootAng = 0,
      rKnee, rAnkle, rFootAng = 0,
      lElbow, lWrist,
      rElbow, rWrist,
      muscle = null, // { x, y, rx, ry, ang, alpha }
      pack = null,   // { x, y, ang }
      bottle = null, // { x, y }
      arrow = null,  // [x1, y1, x2, y2]
      hideShortsLeg = false,
    } = pose;

    // 1. Far arm (behind torso)
    if (lElbow && lWrist) {
      drawSegment(ctx, sh[0], sh[1] + 1, lElbow[0], lElbow[1], 6.2, 5.0, P.skinFar);
      drawSegment(ctx, lElbow[0], lElbow[1], lWrist[0], lWrist[1], 4.8, 3.6, P.skinFar);
      drawHand(ctx, lWrist[0], lWrist[1], 3.8, P.skinFar);
    }

    // 2. Far leg (behind)
    if (lKnee && lAnkle) {
      // Far thigh (shorts upper half + skin lower half)
      const midFar = [lerp(hip[0], lKnee[0], 0.56), lerp(hip[1], lKnee[1], 0.56)];
      drawSegment(ctx, hip[0], hip[1], midFar[0], midFar[1], 9.2, 7.6, '#151B22');
      drawSegment(ctx, midFar[0], midFar[1], lKnee[0], lKnee[1], 7.1, 5.8, P.skinFar);
      drawSegment(ctx, lKnee[0], lKnee[1], lAnkle[0], lAnkle[1], 5.6, 3.9, P.skinFar);
      drawShoe(ctx, lAnkle[0], lAnkle[1], lFootAng, facing, true);
    }

    // 3. Backpack prop behind torso (if any)
    if (pack) {
      ctx.save();
      ctx.translate(pack.x, pack.y);
      ctx.rotate(pack.ang || 0);
      ctx.fillStyle = P.propAccent;
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-10, -15, 20, 30, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FEF3C7';
      ctx.fillRect(-6, -5, 12, 4);
      ctx.restore();
    }

    // 4. Torso (Athletic T-Shirt + Waistband)
    const waist = [lerp(hip[0], sh[0], 0.24), lerp(hip[1], sh[1], 0.24)];
    drawSegment(ctx, hip[0], hip[1], waist[0], waist[1], 10.2, 9.8, P.shorts, P.shortsShade);
    drawSegment(ctx, waist[0], waist[1], sh[0], sh[1], 10.4, 12.2, P.shirt, P.shirtShade);

    // 5. Head
    if (head) drawHead(ctx, head[0], head[1], headAng, facing, P.skin, P.hair);

    // 6. Active Muscle Glow (subtle, focused on working group)
    if (muscle) {
      drawMuscleGlow(ctx, muscle.x, muscle.y, muscle.rx, muscle.ry, muscle.ang || 0, muscle.alpha || 0.7);
    }

    // 7. Near leg (foreground)
    if (rKnee && rAnkle) {
      const midNear = [lerp(hip[0], rKnee[0], 0.56), lerp(hip[1], rKnee[1], 0.56)];
      if (!hideShortsLeg) {
        drawSegment(ctx, hip[0], hip[1], midNear[0], midNear[1], 10.2, 8.2, P.shorts, P.shortsShade);
        drawSegment(ctx, midNear[0], midNear[1], rKnee[0], rKnee[1], 7.6, 6.2, P.skin, P.skinShade);
      } else {
        drawSegment(ctx, hip[0], hip[1], rKnee[0], rKnee[1], 9.2, 6.6, P.shorts, P.shortsShade);
      }
      drawSegment(ctx, rKnee[0], rKnee[1], rAnkle[0], rAnkle[1], 6.0, 4.1, P.skin, P.skinShade);
      drawShoe(ctx, rAnkle[0], rAnkle[1], rFootAng, facing, false);
    }

    // 8. Near arm (short sleeve + skin)
    if (rElbow && rWrist) {
      const sleeveEnd = [lerp(sh[0], rElbow[0], 0.36), lerp(sh[1], rElbow[1], 0.36)];
      drawSegment(ctx, sh[0], sh[1], sleeveEnd[0], sleeveEnd[1], 7.4, 6.6, P.shirt, P.shirtShade);
      drawSegment(ctx, sleeveEnd[0], sleeveEnd[1], rElbow[0], rElbow[1], 6.0, 5.2, P.skin, P.skinShade);
      drawSegment(ctx, rElbow[0], rElbow[1], rWrist[0], rWrist[1], 5.0, 3.8, P.skin, P.skinShade);
      drawHand(ctx, rWrist[0], rWrist[1], 4.2, P.skin);
    }

    // 9. Handheld bottle/dumbbell prop
    if (bottle) {
      ctx.save();
      ctx.translate(bottle.x, bottle.y);
      ctx.fillStyle = '#0EA5E9';
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-6, -12, 12, 22, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E0F2FE';
      ctx.fillRect(-3, -15, 6, 3.5);
      ctx.restore();
    }

    // 10. Optional motion arrow
    if (arrow && opts.showArrows !== false) {
      drawMotionArrow(ctx, arrow[0], arrow[1], arrow[2], arrow[3]);
    }
  }

  // Draw clean isometric/flat yoga mat like Leap Fitness
  function drawYogaMat(ctx, P, floorY, x1 = 44, x2 = 316) {
    ctx.save();
    ctx.fillStyle = P.matFill;
    ctx.beginPath();
    ctx.moveTo(x1 + 10, floorY - 6);
    ctx.lineTo(x2 - 10, floorY - 6);
    ctx.lineTo(x2, floorY + 7);
    ctx.lineTo(x1, floorY + 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = P.matEdge;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // Compute kinematic cycle & draw full studio frame (virtual 360x230 space)
  function drawFrame(ctx, w, h, animKey, t, opts = {}) {
    const theme = opts.theme || 'light';
    const P = getPalette(theme);
    const speed = Number(opts.speed) || 1;
    const st = t * speed;

    ctx.clearRect(0, 0, w, h);

    // Clean studio backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, P.bgTop);
    bg.addColorStop(1, P.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const VW = 360, VH = 230;
    const sc = Math.min(w / VW, h / VH);
    const ox = (w - VW * sc) / 2;
    const oy = (h - VH * sc) / 2;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    const floorY = 194;

    // Subtle studio mat for ground/standing exercises
    const noMat = animKey === 'wall_pushup' || animKey === 'farmer_carry';
    if (!noMat) drawYogaMat(ctx, P, floorY, 44, 316);

    // Compute normalized rep phase p in [0, 1]
    const fastKeys = new Set(['mountain_climber', 'jumping_jack', 'high_knees', 'farmer_carry']);
    const holdKeys = new Set(['incline_plank', 'side_plank', 'calf_stretch']);
    const cycleDur = fastKeys.has(animKey) ? 1.15 : (holdKeys.has(animKey) ? 3.2 : 3.4);
    const cyc = (st % cycleDur) / cycleDur;

    let p = 0;
    let breathTxt = 'หายใจเข้า';
    let phaseTxt = 'คุมจังหวะ';
    let isExhale = false;

    if (holdKeys.has(animKey)) {
      p = 0.5 + 0.5 * Math.sin(st * 2.0);
      isExhale = Math.sin(st * 1.5) < 0;
      breathTxt = isExhale ? 'เป่าลมออกช้าๆ' : 'หายใจเข้าลึก';
      phaseTxt = 'เกร็งแกนกลางนิ่ง';
    } else if (fastKeys.has(animKey)) {
      p = cyc;
      isExhale = cyc > 0.5;
      breathTxt = 'หายใจเป็นจังหวะ';
      phaseTxt = animKey === 'farmer_carry' ? 'เดินมั่นคง ยืดอก' : 'คุมจังหวะต่อเนื่อง';
    } else {
      if (cyc < 0.42) {
        p = smooth(cyc / 0.42);
        breathTxt = 'หายใจเข้า';
        phaseTxt = 'ลงช้าคุมท่า';
        isExhale = false;
      } else if (cyc < 0.56) {
        p = 1;
        breathTxt = 'เกร็งค้างไว้';
        phaseTxt = 'ค้างจุดสูงสุด';
        isExhale = false;
      } else if (cyc < 0.88) {
        p = 1 - smooth((cyc - 0.56) / 0.32);
        breathTxt = 'เป่าลมออก';
        phaseTxt = 'ออกแรงดันขึ้น';
        isExhale = true;
      } else {
        p = 0;
        breathTxt = 'เตรียมรอบถัดไป';
        phaseTxt = 'ตั้งหลักตรง';
        isExhale = false;
      }
    }

    const drawShadow = (cx, rx) => {
      ctx.fillStyle = P.shadow;
      ctx.beginPath();
      ctx.ellipse(cx, floorY + 2, rx, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawChair = (x, seatY) => {
      ctx.fillStyle = P.propFill;
      ctx.strokeStyle = P.propStroke;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(x, seatY, 50, 9, 4);
      ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 5, seatY + 9); ctx.lineTo(x + 5, floorY);
      ctx.moveTo(x + 45, seatY + 9); ctx.lineTo(x + 45, floorY);
      ctx.moveTo(x + 5, seatY); ctx.lineTo(x + 1, seatY - 52);
      ctx.stroke();
    };

    const drawBench = (x, y, bw, bh) => {
      ctx.fillStyle = P.propFill;
      ctx.strokeStyle = P.propStroke;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(x, y, bw, bh, 5);
      ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 8, y + bh); ctx.lineTo(x + 8, floorY);
      ctx.moveTo(x + bw - 8, y + bh); ctx.lineTo(x + bw - 8, floorY);
      ctx.stroke();
    };

    // ── Per-Exercise Studio Choreography (22 Moves!) ──
    switch (animKey) {
      case 'mountain_climber': {
        // Exact Leap Fitness style mountain climber!
        const s1 = Math.sin(st * Math.PI * 2 / cycleDur);
        const driveR = clamp(s1, 0, 1);
        const driveL = clamp(-s1, 0, 1);
        const sh = [248, 128];
        const wrist = [250, floorY - 5];
        const elbow = [249, 159];
        const hip = [174, 134 - Math.abs(s1) * 4];
        const head = [271, 123];

        // Right leg drives forward to chest when driveR -> 1
        const rAnkle = [lerp(96, 178, driveR), lerp(floorY - 6, floorY - 12, driveR)];
        const rKnee = [lerp(136, 198, driveR), lerp(164, 152, driveR)];
        // Left leg drives forward when driveL -> 1
        const lAnkle = [lerp(96, 178, driveL), lerp(floorY - 6, floorY - 12, driveL)];
        const lKnee = [lerp(136, 198, driveL), lerp(164, 152, driveL)];

        drawShadow(182, 86);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0.45, facing: 1,
          lKnee, lAnkle, lFootAng: 0.95,
          rKnee, rAnkle, rFootAng: 0.95,
          lElbow: [elbow[0] - 8, elbow[1]], lWrist: [wrist[0] - 10, wrist[1]],
          rElbow: elbow, rWrist: wrist,
          muscle: { x: 205, y: 136, rx: 28, ry: 12, ang: -0.05, alpha: 0.55 + Math.abs(s1) * 0.35 },
          arrow: [152, 162, 192, 154],
        }, P, opts);
        break;
      }

      case 'chair_squat':
      case 'goblet_squat':
      case 'backpack_squat': {
        const hasBottle = animKey === 'goblet_squat';
        const hasPack = animKey === 'backpack_squat';
        drawChair(94, 132);
        const ankle = [196, floorY - 6];
        const knee = [lerp(194, 206, p), lerp(146, 148, p)];
        const hip = [lerp(188, 138, p), lerp(108, 130, p)];
        const sh = [lerp(190, 162, p), lerp(58, 82, p)];
        const head = [sh[0] + 4, sh[1] - 18];
        const rElbow = hasBottle ? [sh[0] + 19, sh[1] + 20] : [lerp(sh[0] + 7, sh[0] + 28, p), lerp(sh[1] + 24, sh[1] + 8, p)];
        const rWrist = hasBottle ? [sh[0] + 32, sh[1] + 10] : [lerp(sh[0] + 12, sh[0] + 54, p), lerp(sh[1] + 46, sh[1] + 4, p)];
        drawShadow(186, 40);
        drawAthlete(ctx, {
          hip, sh, head, headAng: lerp(0, 0.14, p), facing: 1,
          lKnee: [knee[0] - 7, knee[1]], lAnkle: [ankle[0] - 8, ankle[1]],
          rKnee: knee, rAnkle: ankle,
          lElbow: [rElbow[0] - 6, rElbow[1] - 2], lWrist: [rWrist[0] - 6, rWrist[1] - 2],
          rElbow, rWrist,
          muscle: { x: (hip[0] + knee[0]) / 2, y: (hip[1] + knee[1]) / 2, rx: 26, ry: 15, ang: Math.atan2(knee[1] - hip[1], knee[0] - hip[0]), alpha: 0.35 + p * 0.65 },
          pack: hasPack ? { x: sh[0] - 18, y: sh[1] + 20, ang: Math.atan2(hip[1] - sh[1], hip[0] - sh[0]) - Math.PI / 2 } : null,
          bottle: hasBottle ? { x: rWrist[0], y: rWrist[1] } : null,
          arrow: p < 0.5 ? [152, 92, 134, 120] : [134, 120, 152, 92],
        }, P, opts);
        break;
      }

      case 'wall_pushup': {
        // Clean wall panel
        ctx.fillStyle = P.propFill;
        ctx.strokeStyle = P.propStroke;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(262, 26, 20, floorY - 26, 5);
        ctx.fill(); ctx.stroke();

        const ankle = [142, floorY - 6];
        const ang = lerp(-1.18, -0.92, p);
        const knee = [ankle[0] + Math.cos(ang) * 48, ankle[1] + Math.sin(ang) * 48];
        const hip = [ankle[0] + Math.cos(ang) * 94, ankle[1] + Math.sin(ang) * 94];
        const sh = [ankle[0] + Math.cos(ang) * 144, ankle[1] + Math.sin(ang) * 144];
        const head = [sh[0] + Math.cos(ang) * 18, sh[1] + Math.sin(ang) * 18];
        const wrist = [261, 86];
        const elbow = solveIK(sh[0], sh[1], wrist[0], wrist[1], 32, 32, 1);

        drawShadow(146, 30);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0.28, facing: 1,
          lKnee: [knee[0] - 5, knee[1]], lAnkle: [ankle[0] - 6, ankle[1]], lFootAng: 0.3,
          rKnee: knee, rAnkle: ankle, rFootAng: 0.3,
          lElbow: [elbow[0] - 4, elbow[1] - 6], lWrist: [wrist[0], wrist[1] - 6],
          rElbow: elbow, rWrist: wrist,
          muscle: { x: sh[0] + 10, y: sh[1] + 10, rx: 22, ry: 15, ang: 0.3, alpha: 0.35 + p * 0.65 },
          arrow: p < 0.5 ? [208, 60, 236, 68] : [236, 68, 208, 60],
        }, P, opts);
        break;
      }

      case 'incline_pushup':
      case 'floor_pushup': {
        const isInc = animKey === 'incline_pushup';
        if (isInc) drawBench(236, 134, 54, 12);
        const ankle = [90, floorY - 6];
        const wrist = isInc ? [252, 131] : [254, floorY - 6];
        const ang = isInc ? lerp(-0.38, -0.14, p) : lerp(-0.22, -0.05, p);
        const knee = [ankle[0] + Math.cos(ang) * 54, ankle[1] + Math.sin(ang) * 54];
        const hip = [ankle[0] + Math.cos(ang) * 102, ankle[1] + Math.sin(ang) * 102];
        const sh = [ankle[0] + Math.cos(ang) * 154, ankle[1] + Math.sin(ang) * 154];
        const head = [sh[0] + Math.cos(ang) * 20, sh[1] + Math.sin(ang) * 20];
        const elbow = solveIK(sh[0], sh[1], wrist[0], wrist[1], 32, 32, -1);

        drawShadow(176, 86);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0.5, facing: 1,
          lKnee: [knee[0] - 4, knee[1] - 3], lAnkle: [ankle[0] - 5, ankle[1]], lFootAng: 1.05,
          rKnee: knee, rAnkle: ankle, rFootAng: 1.05,
          lElbow: [elbow[0] - 6, elbow[1] - 5], lWrist: [wrist[0] - 8, wrist[1]],
          rElbow: elbow, rWrist: wrist,
          muscle: { x: sh[0] - 8, y: sh[1] + 10, rx: 24, ry: 14, ang: ang, alpha: 0.35 + p * 0.65 },
          arrow: p < 0.5 ? [226, 98, 226, 126] : [226, 126, 226, 98],
        }, P, opts);
        break;
      }

      case 'glute_bridge':
      case 'single_leg_bridge': {
        const isSingle = animKey === 'single_leg_bridge';
        const sh = [116, floorY - 11];
        const head = [92, floorY - 13];
        const hip = [174, lerp(floorY - 12, floorY - 56, p)];
        const rAnkle = [258, floorY - 6];
        const rKnee = [226, lerp(floorY - 54, floorY - 70, p)];
        const lKnee = isSingle ? [232, lerp(floorY - 58, floorY - 96, p)] : [rKnee[0] - 6, rKnee[1] - 2];
        const lAnkle = isSingle ? [276, lerp(floorY - 68, floorY - 128, p)] : [rAnkle[0] - 6, rAnkle[1]];
        const rElbow = [144, floorY - 8];
        const rWrist = [184, floorY - 7];

        drawShadow(176, 86);
        drawAthlete(ctx, {
          hip, sh, head, headAng: -1.4, facing: 1,
          lKnee, lAnkle, lFootAng: isSingle ? -0.4 : 0,
          rKnee, rAnkle, rFootAng: 0,
          lElbow: [rElbow[0], rElbow[1] - 4], lWrist: [rWrist[0], rWrist[1] - 4],
          rElbow, rWrist,
          muscle: { x: hip[0] + 6, y: hip[1] + 2, rx: 24, ry: 15, ang: -0.2, alpha: 0.3 + p * 0.7 },
          arrow: p < 0.5 ? [174, 152, 174, 122] : [174, 122, 174, 152],
        }, P, opts);
        break;
      }

      case 'bent_row':
      case 'backpack_row':
      case 'one_arm_row': {
        drawBench(228, 124, 52, 12);
        const rAnkle = [146, floorY - 6];
        const rKnee = [154, 148];
        const hip = [148, 106];
        const sh = [196, 88];
        const head = [216, 82];
        const lWrist = [244, 122];
        const lElbow = [224, 106];
        const rElbow = [lerp(196, 166, p), lerp(118, 86, p)];
        const rWrist = [lerp(198, 184, p), lerp(152, 114, p)];

        drawShadow(162, 46);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0.32, facing: 1,
          lKnee: [174, 148], lAnkle: [178, floorY - 6],
          rKnee, rAnkle,
          lElbow, lWrist,
          rElbow, rWrist,
          muscle: { x: 174, y: 92, rx: 24, ry: 14, ang: -0.3, alpha: 0.35 + p * 0.65 },
          pack: { x: rWrist[0], y: rWrist[1] + 15, ang: 0 },
          arrow: p < 0.5 ? [216, 144, 216, 112] : [216, 112, 216, 144],
        }, P, opts);
        break;
      }

      case 'dead_bug': {
        const sh = [132, floorY - 11];
        const head = [108, floorY - 13];
        const hip = [192, floorY - 12];
        const rKnee = [lerp(198, 242, p), lerp(floorY - 60, floorY - 22, p)];
        const rAnkle = [lerp(244, 294, p), lerp(floorY - 60, floorY - 18, p)];
        const lKnee = [196, floorY - 60];
        const lAnkle = [240, floorY - 60];
        const lElbow = [lerp(132, 96, p), lerp(floorY - 46, floorY - 22, p)];
        const lWrist = [lerp(132, 66, p), lerp(floorY - 76, floorY - 18, p)];
        const rElbow = [136, floorY - 46];
        const rWrist = [138, floorY - 76];

        drawShadow(176, 86);
        drawAthlete(ctx, {
          hip, sh, head, headAng: -1.4, facing: 1,
          lKnee, lAnkle, rKnee, rAnkle,
          lElbow, lWrist, rElbow, rWrist,
          muscle: { x: 164, y: floorY - 16, rx: 26, ry: 12, ang: 0, alpha: 0.35 + p * 0.65 },
          arrow: [248, floorY - 56, 286, floorY - 30],
        }, P, opts);
        break;
      }

      case 'farmer_carry': {
        const s = Math.sin(st * Math.PI * 2 / cycleDur);
        const bob = Math.abs(s) * 4;
        const hip = [180, 108 - bob];
        const sh = [182, 58 - bob];
        const head = [185, 39 - bob];
        const rAnkle = [180 + s * 28, floorY - 6 - Math.max(0, s) * 8];
        const rKnee = [182 + s * 16, 150 - Math.max(0, s) * 5];
        const lAnkle = [180 - s * 28, floorY - 6 - Math.max(0, -s) * 8];
        const lKnee = [182 - s * 16, 150 - Math.max(0, -s) * 5];
        const rElbow = [180, 88 - bob];
        const rWrist = [180, 118 - bob];

        drawShadow(180, 34);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0.04, facing: 1,
          lKnee, lAnkle, rKnee, rAnkle,
          lElbow: [176, 88 - bob], lWrist: [176, 118 - bob],
          rElbow, rWrist,
          muscle: { x: 180, y: 84 - bob, rx: 20, ry: 24, ang: 0, alpha: 0.5 },
          pack: { x: rWrist[0], y: rWrist[1] + 15, ang: 0 },
        }, P, opts);
        break;
      }

      case 'step_up': {
        // Step box
        ctx.fillStyle = P.propFill;
        ctx.strokeStyle = P.propStroke;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(198, floorY - 38, 66, 38, 5);
        ctx.fill(); ctx.stroke();

        const rAnkle = [226, floorY - 44];
        const lAnkle = [lerp(154, 214, p), lerp(floorY - 6, floorY - 44, p)];
        const hip = [lerp(178, 224, p), lerp(108, 72, p)];
        const sh = [lerp(184, 226, p), lerp(58, 28, p)];
        const head = [sh[0] + 4, sh[1] - 16];
        const rKnee = [lerp(222, 228, p), lerp(128, 112, p)];
        const lKnee = [lerp(164, 218, p), lerp(152, 112, p)];

        drawShadow(170, 34);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0.06, facing: 1,
          lKnee, lAnkle, rKnee, rAnkle,
          lElbow: [sh[0] - 8, sh[1] + 24], lWrist: [sh[0] + 4, sh[1] + 42],
          rElbow: [sh[0] + 10, sh[1] + 24], rWrist: [sh[0] + 22, sh[1] + 38],
          muscle: { x: (hip[0] + rKnee[0]) / 2, y: (hip[1] + rKnee[1]) / 2, rx: 22, ry: 15, ang: 0.8, alpha: 0.35 + p * 0.65 },
          arrow: [188, 92, 212, 62],
        }, P, opts);
        break;
      }

      case 'incline_plank':
      case 'side_plank': {
        const isSide = animKey === 'side_plank';
        if (!isSide) drawBench(236, 134, 54, 12);
        const br = Math.sin(st * 2.2) * 2.2;
        const ankle = [94, floorY - 6];
        const wrist = isSide ? [244, floorY - 6] : [254, 131];
        const ang = isSide ? -0.22 : -0.34;
        const knee = [ankle[0] + Math.cos(ang) * 54, ankle[1] + Math.sin(ang) * 54];
        const hip = [ankle[0] + Math.cos(ang) * 102, ankle[1] + Math.sin(ang) * 102 + br];
        const sh = [ankle[0] + Math.cos(ang) * 154, ankle[1] + Math.sin(ang) * 154 + br * 0.5];
        const head = [sh[0] + Math.cos(ang) * 20, sh[1] + Math.sin(ang) * 20];
        const rElbow = isSide ? [sh[0] + 2, floorY - 12] : [sh[0] + 4, (sh[1] + wrist[1]) / 2];

        drawShadow(176, 84);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0.38, facing: 1,
          lKnee: [knee[0] - 4, knee[1] - 3], lAnkle: [ankle[0] - 4, ankle[1]], lFootAng: 1.0,
          rKnee: knee, rAnkle: ankle, rFootAng: 1.0,
          lElbow: isSide ? [sh[0] - 4, sh[1] - 24] : [rElbow[0] - 6, rElbow[1]],
          lWrist: isSide ? [sh[0] - 4, sh[1] - 50] : [wrist[0] - 8, wrist[1]],
          rElbow, rWrist: wrist,
          muscle: { x: (hip[0] + sh[0]) / 2, y: (hip[1] + sh[1]) / 2 + 4, rx: 32, ry: 14, ang: ang, alpha: 0.5 + 0.35 * Math.sin(st * 2.2) },
        }, P, opts);
        break;
      }

      case 'rdl': {
        const ankle = [178, floorY - 6];
        const knee = [176, 148];
        const hip = [lerp(174, 144, p), lerp(108, 114, p)];
        const sh = [lerp(178, 206, p), lerp(58, 102, p)];
        const head = [sh[0] + lerp(4, 18, p), sh[1] - lerp(18, 6, p)];
        const rElbow = [sh[0] - 2, sh[1] + 26];
        const rWrist = [sh[0] - 4, sh[1] + 54];

        drawShadow(176, 36);
        drawAthlete(ctx, {
          hip, sh, head, headAng: lerp(0, 0.72, p), facing: 1,
          lKnee: [knee[0] - 6, knee[1]], lAnkle: [ankle[0] - 6, ankle[1]],
          rKnee: knee, rAnkle: ankle,
          lElbow: [rElbow[0] - 5, rElbow[1]], lWrist: [rWrist[0] - 5, rWrist[1]],
          rElbow, rWrist,
          muscle: { x: (hip[0] + knee[0]) / 2 - 4, y: (hip[1] + knee[1]) / 2, rx: 16, ry: 26, ang: 0.2, alpha: 0.35 + p * 0.65 },
          pack: { x: rWrist[0], y: rWrist[1] + 10, ang: 0 },
          arrow: p < 0.5 ? [216, 70, 226, 102] : [226, 102, 216, 70],
        }, P, opts);
        break;
      }

      case 'reverse_lunge': {
        drawChair(232, 132);
        const rAnkle = [194, floorY - 6];
        const rKnee = [lerp(192, 200, p), lerp(148, 152, p)];
        const lAnkle = [lerp(184, 118, p), floorY - 6];
        const lKnee = [lerp(186, 154, p), lerp(148, 180, p)];
        const hip = [lerp(188, 160, p), lerp(108, 144, p)];
        const sh = [lerp(190, 166, p), lerp(58, 94, p)];
        const head = [sh[0] + 4, sh[1] - 18];

        drawShadow(168, 52);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0.06, facing: 1,
          lKnee, lAnkle, lFootAng: lerp(0, 0.7, p),
          rKnee, rAnkle,
          lElbow: [sh[0] - 8, sh[1] + 24], lWrist: [sh[0] - 6, sh[1] + 44],
          rElbow: [sh[0] + 22, sh[1] + 16], rWrist: [232, 92],
          muscle: { x: (hip[0] + rKnee[0]) / 2, y: (hip[1] + rKnee[1]) / 2, rx: 24, ry: 15, ang: 0.3, alpha: 0.35 + p * 0.65 },
          arrow: p < 0.5 ? [146, 102, 146, 136] : [146, 136, 146, 102],
        }, P, opts);
        break;
      }

      case 'jumping_jack': {
        const s = 0.5 - 0.5 * Math.cos(st * Math.PI * 2 / cycleDur);
        const hop = Math.sin(s * Math.PI) * 10;
        const hip = [180, 112 - hop];
        const sh = [180, 62 - hop];
        const head = [180, 42 - hop];
        const spread = lerp(10, 44, s);
        const rAnkle = [180 + spread, floorY - 6 - hop];
        const rKnee = [180 + spread * 0.55, 152 - hop];
        const lAnkle = [180 - spread, floorY - 6 - hop];
        const lKnee = [180 - spread * 0.55, 152 - hop];
        const armAng = lerp(1.35, -1.25, s);
        const rElbow = [sh[0] + Math.cos(armAng) * 28, sh[1] + Math.sin(armAng) * 28];
        const rWrist = [sh[0] + Math.cos(armAng) * 54, sh[1] + Math.sin(armAng) * 54];
        const lElbow = [sh[0] - Math.cos(armAng) * 28, sh[1] + Math.sin(armAng) * 28];
        const lWrist = [sh[0] - Math.cos(armAng) * 54, sh[1] + Math.sin(armAng) * 54];

        drawShadow(180, 30 + s * 20);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0, facing: 1,
          lKnee, lAnkle, rKnee, rAnkle,
          lElbow, lWrist, rElbow, rWrist,
          muscle: { x: 180, y: 88 - hop, rx: 24, ry: 22, ang: 0, alpha: 0.4 + s * 0.35 },
        }, P, opts);
        break;
      }

      case 'high_knees': {
        const s = Math.sin(st * Math.PI * 2 / cycleDur);
        const rUp = clamp(s, 0, 1);
        const lUp = clamp(-s, 0, 1);
        const bob = Math.abs(s) * 5;
        const hip = [176, 110 - bob];
        const sh = [180, 60 - bob];
        const head = [184, 41 - bob];
        const rKnee = [lerp(180, 214, rUp), lerp(152, 112, rUp)];
        const rAnkle = [lerp(178, 206, rUp), lerp(floorY - 6, 152, rUp)];
        const lKnee = [lerp(174, 210, lUp), lerp(152, 112, lUp)];
        const lAnkle = [lerp(172, 202, lUp), lerp(floorY - 6, 152, lUp)];
        const rElbow = [176 - s * 14, 86 - bob];
        const rWrist = [194 - s * 14, 96 - bob];
        const lElbow = [176 + s * 14, 86 - bob];
        const lWrist = [194 + s * 14, 96 - bob];

        drawShadow(176, 32);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0.05, facing: 1,
          lKnee, lAnkle, rKnee, rAnkle,
          lElbow, lWrist, rElbow, rWrist,
          muscle: { x: 194, y: 120, rx: 22, ry: 15, ang: -0.2, alpha: 0.45 + Math.abs(s) * 0.4 },
          arrow: [216, 146, 216, 112],
        }, P, opts);
        break;
      }

      default: {
        // Fallback gentle mobility / standing stretch
        const s = 0.5 + 0.5 * Math.sin(st * 2.0);
        const hip = [180, 110];
        const sh = [180, 60];
        const head = [182, 41];
        drawShadow(180, 32);
        drawAthlete(ctx, {
          hip, sh, head, headAng: 0, facing: 1,
          lKnee: [174, 152], lAnkle: [172, floorY - 6],
          rKnee: [186, 152], rAnkle: [188, floorY - 6],
          lElbow: [164, 72 - s * 16], lWrist: [154, 46 - s * 22],
          rElbow: [196, 72 - s * 16], rWrist: [206, 46 - s * 22],
        }, P, opts);
      }
    }

    // Minimalist Breath / Phase Pill (bottom-left of stage, dynamic width)
    if (opts.showBreathHud !== false) {
      ctx.save();
      ctx.font = '700 10.5px "Noto Sans Thai", system-ui, sans-serif';
      const label = `${breathTxt} · ${phaseTxt}`;
      const pillW = Math.min(220, Math.ceil(ctx.measureText(label).width) + 34);
      ctx.fillStyle = P.hudBg;
      ctx.beginPath();
      ctx.roundRect(14, 12, pillW, 24, 12);
      ctx.fill();
      ctx.fillStyle = isExhale ? '#0EA5E9' : P.hudAccent;
      ctx.beginPath();
      ctx.arc(26, 24, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = P.hudText;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 36, 24.5);
      ctx.restore();
    }

    ctx.restore();
  }

  // Mount interactive 2D Studio Stage inside a container element
  function mountStage(el, animKey, opts = {}) {
    if (!el) return null;
    if (el._studio2dCleanup) {
      try { el._studio2dCleanup(); } catch (_) {}
      el._studio2dCleanup = null;
    }

    let currentKey = animKey || 'chair_squat';
    let currentSpeed = Number(opts.speed) || 1.0;
    let currentTheme = opts.theme || 'light';
    let paused = !!opts.paused;
    let rafId = 0;
    let elapsed = 0;
    let lastNow = performance.now();

    const height = Number(opts.height) || 240;
    el.innerHTML = `
      <div class="wstudio-2d-wrap" style="position:relative;width:100%;height:${height}px;border-radius:${opts.radius ?? 18}px;overflow:hidden;border:1px solid ${currentTheme === 'light' ? 'rgba(15,23,42,0.08)' : 'rgba(148,163,184,0.18)'};background:${currentTheme === 'light' ? '#F8FAFC' : '#0F172A'};">
        <canvas style="display:block;width:100%;height:100%;"></canvas>
        ${opts.badge ? `<div class="wstudio-2d-badge" style="position:absolute;top:10px;right:10px;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;background:${currentTheme === 'light' ? 'rgba(15,23,42,0.78)' : 'rgba(16,217,152,0.18)'};color:${currentTheme === 'light' ? '#FFFFFF' : '#6EE7B7'};">${opts.badge}</div>` : ''}
      </div>`;

    const wrap = el.querySelector('.wstudio-2d-wrap');
    const canvas = el.querySelector('canvas');
    const ctx = canvas.getContext('2d');

    function sizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(240, Math.round((rect.width || 340) * dpr));
      const ch = Math.max(160, Math.round((rect.height || height) * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
    }

    function tick(now) {
      const dt = Math.min(0.1, (now - lastNow) / 1000);
      lastNow = now;
      if (!paused) elapsed += dt;
      sizeCanvas();
      drawFrame(ctx, canvas.width, canvas.height, currentKey, elapsed, {
        theme: currentTheme,
        speed: currentSpeed,
        showBreathHud: opts.showBreathHud !== false,
        showArrows: opts.showArrows !== false,
      });
      rafId = requestAnimationFrame(tick);
    }

    const onVis = () => {
      if (document.hidden) {
        cancelAnimationFrame(rafId);
      } else {
        lastNow = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    rafId = requestAnimationFrame(tick);

    const api = {
      setExercise(nextKey, nextBadge) {
        currentKey = nextKey || currentKey;
        elapsed = 0;
        const b = wrap.querySelector('.wstudio-2d-badge');
        if (b && nextBadge != null) b.textContent = nextBadge;
      },
      setSpeed(s) { currentSpeed = Number(s) || 1; },
      setPaused(p) { paused = !!p; lastNow = performance.now(); },
      setTheme(th) {
        currentTheme = th === 'dark' ? 'dark' : 'light';
        wrap.style.background = currentTheme === 'light' ? '#F8FAFC' : '#0F172A';
        wrap.style.borderColor = currentTheme === 'light' ? 'rgba(15,23,42,0.08)' : 'rgba(148,163,184,0.18)';
      },
      cleanup() {
        cancelAnimationFrame(rafId);
        document.removeEventListener('visibilitychange', onVis);
      },
    };
    el._studio2dCleanup = api.cleanup;
    return api;
  }

  // Render a crisp static preview data URL or canvas for exercise list thumbnails
  function renderThumbDataUrl(animKey, theme = 'light') {
    const c = document.createElement('canvas');
    c.width = 220;
    c.height = 140;
    const ctx = c.getContext('2d');
    drawFrame(ctx, c.width, c.height, animKey, 1.35, { theme, showBreathHud: false, showArrows: false });
    return c.toDataURL('image/png');
  }

  global.WahidStudio2D = {
    drawFrame,
    mountStage,
    renderThumbDataUrl,
  };
})(window);
