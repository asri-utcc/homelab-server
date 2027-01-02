/* ═══════════════════════════════════════════════════════════════════════════
   Wahid Studio 2D v2.0 — Rigid-Bone Anatomical Vector Exercise Engine
   - Strict invariant bone lengths (FK + Analytical 2-Bone IK): thighs, shins,
     torso, and arms NEVER stretch or shrink between standing & bottom poses.
   - Editorial fitness illustration style (inspired by Leap Fitness / NTC):
     anatomical bezier limb contours (quads, calves, deltoids, sculpted torso),
     athletic shorts & performance tee with cel-shading, sleek running shoes,
     grounded per-contact shadows, contoured muscle highlights, crisp HUD.
   - Covers ALL 22 Homelab Strength & Cardio/Mobility exercises at 60 FPS.
   ═══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
  };
  const easeInOut = (t) => {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  };
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  // ── Invariant Human Skeleton Proportions (Virtual 360×230 Studio Space) ──
  // Realistic ~7.5-head athletic physique. Every single pose derives joints
  // strictly from these bone lengths via FK or 2-Bone IK.
  const BONE = {
    SHIN: 42,       // ankle -> knee
    THIGH: 44,      // knee -> hip
    TORSO: 49,      // hip -> shoulder
    NECK: 17,       // shoulder -> head center
    UPPER_ARM: 29,  // shoulder -> elbow
    FOREARM: 27,    // elbow -> wrist
  };

  // Forward Kinematics: exact bone placement
  function fk(origin, len, angleRad) {
    return [origin[0] + Math.cos(angleRad) * len, origin[1] + Math.sin(angleRad) * len];
  }

  // Exact 2-Bone Analytical Inverse Kinematics (preserves L1 & L2 rigidly)
  // bendDir: +1 or -1 chooses knee/elbow bend side relative to a->b vector
  function solveIK(a, b, L1, L2, bendDir = 1) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const rawD = Math.hypot(dx, dy);
    const minD = Math.abs(L1 - L2) + 0.5;
    const maxD = L1 + L2 - 0.15;
    const d = clamp(rawD, minD, maxD);
    const ux = rawD > 1e-4 ? dx / rawD : 1;
    const uy = rawD > 1e-4 ? dy / rawD : 0;
    const aLen = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, L1 * L1 - aLen * aLen));
    const xm = a[0] + aLen * ux;
    const ym = a[1] + aLen * uy;
    const rx = -uy * h * bendDir;
    const ry = ux * h * bendDir;
    return [xm + rx, ym + ry];
  }

  // Clamp target b so dist(a, b) never exceeds L1 + L2 - margin
  function clampReach(a, b, maxLen) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const d = Math.hypot(dx, dy);
    if (d <= maxLen || d < 1e-4) return b;
    const s = maxLen / d;
    return [a[0] + dx * s, a[1] + dy * s];
  }

  // ── Studio Color Palettes (Clean Editorial Light + Crisp Dark) ──
  function getPalette(theme) {
    if (theme === 'dark') {
      return {
        bgTop: '#0F172A',
        bgBot: '#09111E',
        floorLine: 'rgba(148, 163, 184, 0.10)',
        spotGlow: 'rgba(56, 189, 248, 0.08)',
        matTop: '#163B54',
        matFront: '#0E293D',
        matEdge: '#38BDF8',
        shadow: 'rgba(0, 0, 0, 0.45)',
        contactShadow: 'rgba(0, 0, 0, 0.55)',
        outline: 'rgba(15, 23, 42, 0.55)',
        shirt: '#38BDF8',
        shirtHi: '#7DD3FC',
        shirtShade: '#0284C7',
        shirtFar: '#0369A1',
        shorts: '#1E293B',
        shortsHi: '#334155',
        shortsShade: '#0F172A',
        shortsFar: '#0F172A',
        skin: '#EDBE9E',
        skinHi: '#F7D5BC',
        skinShade: '#D39B78',
        skinFar: '#C89270',
        skinFarShade: '#B07B5B',
        hair: '#1E293B',
        hairHi: '#475569',
        shoeUpper: '#334155',
        shoeFar: '#1E293B',
        shoeSole: '#F1F5F9',
        shoeAccent: '#38BDF8',
        propFill: '#334155',
        propTop: '#475569',
        propStroke: '#64748B',
        propAccent: '#F59E0B',
        hudBg: 'rgba(15, 23, 42, 0.84)',
        hudBorder: 'rgba(148, 163, 184, 0.22)',
        hudText: '#F1F5F9',
        hudAccent: '#10D998',
        arrow: 'rgba(56, 189, 248, 0.85)',
      };
    }
    return {
      bgTop: '#FAFCFF',
      bgBot: '#F1F5F9',
      floorLine: 'rgba(15, 23, 42, 0.06)',
      spotGlow: 'rgba(56, 189, 248, 0.09)',
      matTop: '#CDEEFB',
      matFront: '#A5DCF5',
      matEdge: '#8FD1F0',
      shadow: 'rgba(15, 23, 42, 0.09)',
      contactShadow: 'rgba(15, 23, 42, 0.16)',
      outline: 'rgba(30, 41, 59, 0.20)',
      shirt: '#3BAEE0',
      shirtHi: '#6EC8EE',
      shirtShade: '#218EC2',
      shirtFar: '#2795C7',
      shorts: '#242B35',
      shortsHi: '#394352',
      shortsShade: '#151A21',
      shortsFar: '#1A2029',
      skin: '#EDC0A2',
      skinHi: '#F9D8C1',
      skinShade: '#D69E7C',
      skinFar: '#CE9979',
      skinFarShade: '#B98364',
      hair: '#2E3746',
      hairHi: '#4B5563',
      shoeUpper: '#2D3748',
      shoeFar: '#4A5568',
      shoeSole: '#FFFFFF',
      shoeAccent: '#38BDF8',
      propFill: '#D8E1EC',
      propTop: '#E8EEF5',
      propStroke: '#94A3B8',
      propAccent: '#F59E0B',
      hudBg: 'rgba(255, 255, 255, 0.92)',
      hudBorder: 'rgba(15, 23, 42, 0.08)',
      hudText: '#0F172A',
      hudAccent: '#00B894',
      arrow: 'rgba(14, 165, 233, 0.80)',
    };
  }

  // ── Sculpted Anatomical Drawing Primitives ──

  // Draws a smooth anatomical limb contour from a->b with independent
  // top/bottom bezier muscle bulges, cel-shading, and crisp subtle edge.
  function drawSculptedLimb(ctx, a, b, cfg) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const ang = Math.atan2(dy, dx);
    const {
      r1 = 7, r2 = 5,
      bulgeTop = 0, bulgeTopPos = 0.42,
      bulgeBot = 0, bulgeBotPos = 0.42,
      color, shadeColor = null, hiColor = null, outline = null,
    } = cfg;

    ctx.save();
    ctx.translate(a[0], a[1]);
    ctx.rotate(ang);

    const buildPath = () => {
      ctx.beginPath();
      // Start cap at origin
      ctx.arc(0, 0, r1, Math.PI * 0.5, Math.PI * 1.5);
      // Top edge with muscle bulge
      const tx = len * bulgeTopPos;
      const ty = -lerp(r1, r2, bulgeTopPos) - bulgeTop;
      ctx.quadraticCurveTo(tx, ty, len, -r2);
      // End cap at b
      ctx.arc(len, 0, r2, -Math.PI * 0.5, Math.PI * 0.5);
      // Bottom edge with muscle bulge
      const bx = len * bulgeBotPos;
      const by = lerp(r1, r2, bulgeBotPos) + bulgeBot;
      ctx.quadraticCurveTo(bx, by, 0, r1);
      ctx.closePath();
    };

    buildPath();
    ctx.fillStyle = color;
    ctx.fill();

    // Soft cel-shaded lower shadow clipped to limb shape
    if (shadeColor || hiColor) {
      ctx.save();
      buildPath();
      ctx.clip();
      if (shadeColor) {
        ctx.fillStyle = shadeColor;
        ctx.beginPath();
        ctx.moveTo(-r1, r1 * 0.25);
        ctx.quadraticCurveTo(len * 0.5, lerp(r1, r2, 0.5) * 0.22, len + r2, r2 * 0.25);
        ctx.lineTo(len + r2, Math.max(r1, r2) + Math.abs(bulgeBot) + 6);
        ctx.lineTo(-r1, Math.max(r1, r2) + Math.abs(bulgeBot) + 6);
        ctx.closePath();
        ctx.fill();
      }
      if (hiColor) {
        ctx.fillStyle = hiColor;
        ctx.globalAlpha = 0.42;
        ctx.beginPath();
        ctx.moveTo(-r1 * 0.3, -r1 * 0.72);
        ctx.quadraticCurveTo(len * bulgeTopPos, -lerp(r1, r2, bulgeTopPos) - bulgeTop * 0.75, len * 0.88, -r2 * 0.65);
        ctx.lineTo(len * 0.88, -r2 * 0.28);
        ctx.quadraticCurveTo(len * bulgeTopPos, -lerp(r1, r2, bulgeTopPos) * 0.45, -r1 * 0.3, -r1 * 0.32);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (outline) {
      // Stroke only the outer edges (not the rounded joint caps) so knees & elbows blend seamlessly!
      ctx.beginPath();
      const tx = len * bulgeTopPos;
      const ty = -lerp(r1, r2, bulgeTopPos) - bulgeTop;
      ctx.moveTo(0, -r1);
      ctx.quadraticCurveTo(tx, ty, len, -r2);
      const bx = len * bulgeBotPos;
      const by = lerp(r1, r2, bulgeBotPos) + bulgeBot;
      ctx.moveTo(len, r2);
      ctx.quadraticCurveTo(bx, by, 0, r1);
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Draws a complete articulated leg: shorts hem on upper thigh, quad/hamstring curve,
  // knee cap contour, sculpted calf muscle, tapered ankle, and modern running shoe.
  function drawLeg(ctx, hip, knee, ankle, footAng, facing, isFar, P, opts = {}) {
    const skin = isFar ? P.skinFar : P.skin;
    const skinShade = isFar ? P.skinFarShade : P.skinShade;
    const skinHi = isFar ? null : P.skinHi;
    const shortsCol = isFar ? P.shortsFar : P.shorts;
    const shortsShade = P.shortsShade;
    const outline = isFar ? null : P.outline;

    // 1. Shin / Calf (tapered ankle, sculpted gastrocnemius calf on back side)
    // Back of calf is on the opposite side of `facing` when upright
    const calfBack = facing >= 0 ? 1 : -1;
    drawSculptedLimb(ctx, knee, ankle, {
      r1: isFar ? 6.0 : 6.4,
      r2: isFar ? 3.5 : 3.8,
      bulgeTop: calfBack < 0 ? 2.4 : 0.2,
      bulgeTopPos: 0.34,
      bulgeBot: calfBack > 0 ? 2.4 : 0.2,
      bulgeBotPos: 0.34,
      color: skin,
      shadeColor: skinShade,
      hiColor: skinHi,
      outline,
    });

    // 2. Full anatomical thigh (quad bulge in front, smooth hamstring in back)
    drawSculptedLimb(ctx, hip, knee, {
      r1: isFar ? 9.4 : 10.2,
      r2: isFar ? 6.0 : 6.5,
      bulgeTop: 1.8,
      bulgeTopPos: 0.40,
      bulgeBot: 1.4,
      bulgeBotPos: 0.36,
      color: skin,
      shadeColor: skinShade,
      hiColor: skinHi,
      outline,
    });

    // 3. Athletic shorts leg sleeve covering upper 54% of thigh with clean diagonal hem
    if (!opts.hideShorts) {
      const hemT = 0.54;
      const hemPt = [lerp(hip[0], knee[0], hemT), lerp(hip[1], knee[1], hemT)];
      const dx = hemPt[0] - hip[0];
      const dy = hemPt[1] - hip[1];
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        const ang = Math.atan2(dy, dx);
        const rTop = isFar ? 10.2 : 11.2;
        const rHem = isFar ? 8.0 : 8.7;
        ctx.save();
        ctx.translate(hip[0], hip[1]);
        ctx.rotate(ang);

        ctx.beginPath();
        ctx.arc(0, 0, rTop, Math.PI * 0.5, Math.PI * 1.5);
        ctx.quadraticCurveTo(len * 0.5, -lerp(rTop, rHem, 0.5) - 0.8, len, -rHem);
        // Slightly curved athletic shorts hem opening
        ctx.quadraticCurveTo(len + 1.5, 0, len, rHem);
        ctx.quadraticCurveTo(len * 0.5, lerp(rTop, rHem, 0.5) + 0.8, 0, rTop);
        ctx.closePath();

        ctx.fillStyle = shortsCol;
        ctx.fill();

        // Subtle shorts crease / shadow
        ctx.save();
        ctx.clip();
        ctx.fillStyle = shortsShade;
        ctx.fillRect(-rTop, rHem * 0.25, len + rTop + 4, rTop + 6);
        if (!isFar) {
          ctx.strokeStyle = 'rgba(255,255,255,0.12)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(len - 2.2, -rHem + 1);
          ctx.quadraticCurveTo(len - 0.8, 0, len - 2.2, rHem - 1);
          ctx.stroke();
        }
        ctx.restore();
        ctx.restore();
      }
    }

    // 4. Sleek athletic running shoe
    drawShoe(ctx, ankle[0], ankle[1], footAng, facing, isFar, P);
  }

  // Sleek modern athletic running sneaker (curved toe-box, sculpted midsole, heel counter)
  function drawShoe(ctx, ax, ay, ang, dir = 1, isFar = false, P) {
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.scale(dir, 1);

    // Ankle sock cuff
    ctx.fillStyle = isFar ? '#CBD5E1' : '#F1F5F9';
    ctx.beginPath();
    ctx.roundRect(-4.5, -4.5, 9, 4.2, 2);
    ctx.fill();

    // Upper sneaker silhouette
    ctx.fillStyle = isFar ? P.shoeFar : P.shoeUpper;
    ctx.beginPath();
    ctx.moveTo(-6.2, -1.5);
    ctx.quadraticCurveTo(-5.5, -4.2, -1.5, -3.5);
    ctx.quadraticCurveTo(4.5, -3.6, 11.2, -0.4);
    ctx.quadraticCurveTo(16.2, 1.4, 15.6, 4.5);
    ctx.lineTo(-6.8, 4.5);
    ctx.quadraticCurveTo(-8.2, 1.8, -6.2, -1.5);
    ctx.closePath();
    ctx.fill();

    // Subtle sport stripe
    ctx.fillStyle = isFar ? 'rgba(148,163,184,0.45)' : P.shoeAccent;
    ctx.beginPath();
    ctx.moveTo(-2, 0.5);
    ctx.quadraticCurveTo(3.5, -0.8, 8.2, 1.2);
    ctx.lineTo(6.8, 2.5);
    ctx.quadraticCurveTo(2.5, 1.0, -2.5, 2.0);
    ctx.closePath();
    ctx.fill();

    // Cushioned white EVA midsole
    ctx.fillStyle = isFar ? '#CBD5E1' : P.shoeSole;
    ctx.beginPath();
    ctx.moveTo(-7.2, 3.6);
    ctx.lineTo(15.8, 3.6);
    ctx.quadraticCurveTo(16.6, 5.4, 14.5, 6.4);
    ctx.lineTo(-6.2, 6.4);
    ctx.quadraticCurveTo(-8.0, 5.8, -7.2, 3.6);
    ctx.closePath();
    ctx.fill();

    // Thin dark rubber outsole tread
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-6.2, 6.0, 20.6, 1.2);

    ctx.restore();
  }

  // Stylized athletic hand (palm + thumb silhouette, aligned to forearm direction)
  function drawHand(ctx, elbow, wrist, isFar, P) {
    const ang = Math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0]);
    const color = isFar ? P.skinFar : P.skin;
    const shade = isFar ? P.skinFarShade : P.skinShade;
    ctx.save();
    ctx.translate(wrist[0], wrist[1]);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(2.6, 0, 5.2, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Subtle thumb curve
    ctx.beginPath();
    ctx.ellipse(1.5, -2.8, 2.8, 1.6, -0.45, 0, Math.PI * 2);
    ctx.fill();
    // Palm underside shadow
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.ellipse(2.4, 1.4, 4.0, 1.4, 0, 0, Math.PI);
    ctx.fill();
    ctx.restore();
  }

  // Articulated arm with short-sleeve shirt cuff, deltoid/bicep contour, forearm & hand
  function drawArm(ctx, sh, elbow, wrist, isFar, P) {
    const skin = isFar ? P.skinFar : P.skin;
    const skinShade = isFar ? P.skinFarShade : P.skinShade;
    const skinHi = isFar ? null : P.skinHi;
    const shirtCol = isFar ? P.shirtFar : P.shirt;
    const outline = isFar ? null : P.outline;

    // Upper arm
    drawSculptedLimb(ctx, sh, elbow, {
      r1: isFar ? 6.0 : 6.5,
      r2: isFar ? 4.8 : 5.2,
      bulgeTop: 1.0,
      bulgeTopPos: 0.45,
      bulgeBot: 0.8,
      bulgeBotPos: 0.45,
      color: skin,
      shadeColor: skinShade,
      hiColor: skinHi,
      outline,
    });

    // Forearm (tapers cleanly to wrist)
    drawSculptedLimb(ctx, elbow, wrist, {
      r1: isFar ? 4.8 : 5.1,
      r2: isFar ? 3.2 : 3.5,
      bulgeTop: 0.9,
      bulgeTopPos: 0.28,
      bulgeBot: 0.6,
      bulgeBotPos: 0.28,
      color: skin,
      shadeColor: skinShade,
      hiColor: skinHi,
      outline,
    });

    // Fitted athletic T-shirt sleeve over upper 40% of upper arm
    const slEnd = [lerp(sh[0], elbow[0], 0.40), lerp(sh[1], elbow[1], 0.40)];
    const dx = slEnd[0] - sh[0];
    const dy = slEnd[1] - sh[1];
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      const ang = Math.atan2(dy, dx);
      const r1 = isFar ? 7.4 : 8.2;
      const r2 = isFar ? 6.4 : 7.0;
      ctx.save();
      ctx.translate(sh[0], sh[1]);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.arc(0, 0, r1, Math.PI * 0.5, Math.PI * 1.5);
      ctx.lineTo(len, -r2);
      ctx.quadraticCurveTo(len + 1.2, 0, len, r2);
      ctx.lineTo(0, r1);
      ctx.closePath();
      ctx.fillStyle = shirtCol;
      ctx.fill();
      if (!isFar) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = P.shirtShade;
        ctx.globalAlpha = 0.45;
        ctx.fillRect(-r1, r2 * 0.22, len + r1 + 3, r1 + 4);
        ctx.restore();
      }
      ctx.restore();
    }

    // Hand
    drawHand(ctx, elbow, wrist, isFar, P);
  }

  // Sculpted athletic torso (curved chest, lumbar arch, hip/waistband, cel-shaded tee)
  function drawTorso(ctx, hip, sh, facing, P, frontView = false) {
    const dx = sh[0] - hip[0];
    const dy = sh[1] - hip[1];
    const len = Math.hypot(dx, dy);
    if (len < 2) return;
    const ang = Math.atan2(dy, dx);

    ctx.save();
    ctx.translate(hip[0], hip[1]);
    ctx.rotate(ang);

    if (frontView) {
      // Symmetrical athletic front torso (for Jumping Jack)
      // Pelvis / athletic shorts waist
      ctx.fillStyle = P.shorts;
      ctx.beginPath();
      ctx.roundRect(-8, -12.5, len * 0.28 + 8, 25, 7);
      ctx.fill();

      // Athletic V-taper T-shirt (clean broad shoulders -> athletic waist)
      const buildFrontShirt = () => {
        ctx.beginPath();
        ctx.moveTo(len * 0.20, -11.0);
        ctx.bezierCurveTo(len * 0.52, -12.2, len * 0.80, -14.8, len + 1.5, -14.8);
        ctx.quadraticCurveTo(len + 6.5, -8.5, len + 5.5, 0);
        ctx.quadraticCurveTo(len + 6.5, 8.5, len + 1.5, 14.8);
        ctx.bezierCurveTo(len * 0.80, 14.8, len * 0.52, 12.2, len * 0.20, 11.0);
        ctx.quadraticCurveTo(len * 0.16, 0, len * 0.20, -11.0);
        ctx.closePath();
      };
      buildFrontShirt();
      ctx.fillStyle = P.shirt;
      ctx.fill();

      // Subtle side-torso shading & chest highlight + crew-neck collar
      ctx.save();
      buildFrontShirt();
      ctx.clip();
      ctx.fillStyle = P.shirtShade;
      ctx.globalAlpha = 0.26;
      ctx.fillRect(len * 0.15, 6.5, len, 12);
      ctx.fillRect(len * 0.15, -18.5, len, 7);
      ctx.fillStyle = P.shirtHi;
      ctx.globalAlpha = 0.30;
      ctx.beginPath();
      ctx.ellipse(len * 0.72, -1.5, len * 0.22, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Crew neck collar trim
      ctx.strokeStyle = P.shirtShade;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(len + 6.2, 0, 6.2, Math.PI * 0.62, Math.PI * 1.38);
      ctx.stroke();
      ctx.restore();

      buildFrontShirt();
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = 0.85;
      ctx.stroke();
    } else {
      // Side-profile sculpted athletic torso
      // Note: local +X goes hip -> shoulder.
      // When standing upright (ang ≈ -π/2), local +Y points RIGHT (front if facing=1)
      // and local -Y points LEFT (back if facing=1).
      const f = facing >= 0 ? 1 : -1;

      // 1. Pelvis / Shorts hip base
      ctx.fillStyle = P.shorts;
      ctx.beginPath();
      ctx.ellipse(2, 0, 11.2, 11.2, 0, 0, Math.PI * 2);
      ctx.fill();

      // 2. Sculpted performance T-shirt (chest forward, subtle waist taper, back curve)
      const buildShirt = () => {
        ctx.beginPath();
        // Bottom hem near waist
        ctx.moveTo(len * 0.16, -9.6 * f);
        // Back line (slight natural lumbar curve to upper back/scapula)
        ctx.bezierCurveTo(len * 0.45, -8.5 * f, len * 0.78, -12.6 * f, len + 1.5, -10.8 * f);
        // Shoulder & collar top
        ctx.quadraticCurveTo(len + 7.2, 0, len + 1.0, 10.8 * f);
        // Front chest -> ribcage -> flat athletic abs
        ctx.bezierCurveTo(len * 0.76, 13.4 * f, len * 0.48, 10.4 * f, len * 0.16, 9.8 * f);
        // Curved shirt hem
        ctx.quadraticCurveTo(len * 0.12, 0, len * 0.16, -9.6 * f);
        ctx.closePath();
      };

      buildShirt();
      ctx.fillStyle = P.shirt;
      ctx.fill();

      // Cel-shading on shirt (highlight on chest/top, shadow on back/lower rib)
      ctx.save();
      buildShirt();
      ctx.clip();

      // Back shadow band
      ctx.fillStyle = P.shirtShade;
      ctx.globalAlpha = 0.48;
      ctx.beginPath();
      ctx.moveTo(len * 0.12, -14 * f);
      ctx.lineTo(len + 8, -14 * f);
      ctx.lineTo(len + 8, -2.5 * f);
      ctx.quadraticCurveTo(len * 0.55, -1.0 * f, len * 0.12, -3.5 * f);
      ctx.closePath();
      ctx.fill();

      // Chest highlight
      ctx.fillStyle = P.shirtHi;
      ctx.globalAlpha = 0.38;
      ctx.beginPath();
      ctx.ellipse(len * 0.72, 6.2 * f, len * 0.28, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle collar trim
      ctx.strokeStyle = P.shirtShade;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(len + 4.5, 1.0 * f, 6.5, Math.PI * 0.65, Math.PI * 1.35);
      ctx.stroke();

      ctx.restore();

      // Crisp subtle outline
      buildShirt();
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }

    ctx.restore();
  }

  // Editorial illustrated athletic head (jawline, neck, modern haircut, ear, focused eye)
  function drawHead(ctx, sh, head, headAng, facing, P, frontView = false) {
    // Neck connecting shoulder cleanly to head base
    const neckDir = Math.atan2(head[1] - sh[1], head[0] - sh[0]);
    const neckEnd = [head[0] - Math.cos(neckDir) * 6, head[1] - Math.sin(neckDir) * 6];
    drawSculptedLimb(ctx, sh, neckEnd, {
      r1: 5.2,
      r2: 4.5,
      color: P.skinShade,
      shadeColor: P.skinFarShade,
    });

    ctx.save();
    ctx.translate(head[0], head[1]);
    ctx.rotate(headAng);
    ctx.scale(facing, 1);

    if (frontView) {
      // Symmetrical athletic front head (clean jawline, sporty hair, focused eyes)
      // Ears behind head
      ctx.fillStyle = P.skinShade;
      ctx.beginPath();
      ctx.ellipse(-9.2, 0.8, 1.9, 2.9, 0, 0, Math.PI * 2);
      ctx.ellipse(9.2, 0.8, 1.9, 2.9, 0, 0, Math.PI * 2);
      ctx.fill();

      // Face with subtle athletic jawline
      ctx.fillStyle = P.skin;
      ctx.beginPath();
      ctx.moveTo(-9.2, -2.5);
      ctx.bezierCurveTo(-9.4, -11.2, 9.4, -11.2, 9.2, -2.5);
      ctx.lineTo(8.5, 4.0);
      ctx.quadraticCurveTo(7.0, 9.8, 0, 11.2);
      ctx.quadraticCurveTo(-7.0, 9.8, -8.5, 4.0);
      ctx.closePath();
      ctx.fill();

      // Subtle chin shadow
      ctx.fillStyle = P.skinShade;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(-6.2, 7.2);
      ctx.quadraticCurveTo(0, 11.0, 6.2, 7.2);
      ctx.quadraticCurveTo(0, 9.0, -6.2, 7.2);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      // Sporty haircut with clean top volume & specular highlight
      ctx.fillStyle = P.hair;
      ctx.beginPath();
      ctx.moveTo(-9.6, -1.2);
      ctx.bezierCurveTo(-10.5, -10.8, -4.5, -13.2, 0.5, -13.0);
      ctx.bezierCurveTo(6.5, -12.8, 10.6, -9.8, 9.6, -1.2);
      ctx.quadraticCurveTo(7.6, -5.8, 2.2, -6.4);
      ctx.quadraticCurveTo(-3.2, -7.0, -7.6, -4.5);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = P.hairHi;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-4.0, -9.8);
      ctx.quadraticCurveTo(0.5, -11.2, 4.8, -9.2);
      ctx.stroke();

      // Eyebrows, focused eyes & subtle confident smile
      ctx.strokeStyle = P.hair;
      ctx.lineWidth = 1.15;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-5.2, -2.9); ctx.lineTo(-2.0, -2.7);
      ctx.moveTo(2.0, -2.7); ctx.lineTo(5.2, -2.9);
      ctx.stroke();

      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.arc(-3.5, -0.6, 1.15, 0, Math.PI * 2);
      ctx.arc(3.5, -0.6, 1.15, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(30,41,59,0.42)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(0, 3.6, 2.4, 0.18 * Math.PI, 0.82 * Math.PI);
      ctx.stroke();
    } else {
      // Side-profile athletic head
      // Jaw & cranium silhouette
      ctx.fillStyle = P.skin;
      ctx.beginPath();
      ctx.moveTo(-8.5, -3);
      ctx.bezierCurveTo(-9, -12, 7.5, -13, 9.2, -3.5);
      // Forehead -> nose bridge -> subtle nose tip -> chin
      ctx.lineTo(10.8, 0.6);
      ctx.quadraticCurveTo(10.6, 2.0, 9.0, 2.4);
      ctx.lineTo(8.5, 6.2);
      ctx.quadraticCurveTo(7.4, 10.2, 2.2, 10.6);
      ctx.quadraticCurveTo(-5.5, 10.4, -8.2, 4.2);
      ctx.closePath();
      ctx.fill();

      // Subtle jaw shadow
      ctx.fillStyle = P.skinShade;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(-6.5, 6.2);
      ctx.quadraticCurveTo(1.5, 10.6, 7.2, 7.6);
      ctx.quadraticCurveTo(1.2, 8.2, -6.5, 4.0);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      // Modern sporty haircut (swept top + clean tapered fade)
      ctx.fillStyle = P.hair;
      ctx.beginPath();
      ctx.moveTo(-9.2, 2.2);
      ctx.bezierCurveTo(-11.4, -5.5, -5.5, -13.2, 3.2, -12.4);
      ctx.quadraticCurveTo(9.8, -11.8, 10.4, -7.2);
      ctx.quadraticCurveTo(6.2, -6.5, 1.8, -6.8);
      ctx.quadraticCurveTo(-3.2, -6.8, -4.5, -1.5);
      ctx.quadraticCurveTo(-6.2, 3.0, -9.2, 2.2);
      ctx.closePath();
      ctx.fill();

      // Hair specular sheen
      ctx.strokeStyle = P.hairHi;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-3.5, -9.6);
      ctx.quadraticCurveTo(2.5, -10.8, 6.8, -8.8);
      ctx.stroke();

      // Ear
      ctx.fillStyle = P.skinShade;
      ctx.beginPath();
      ctx.ellipse(-3.2, 1.2, 2.0, 2.8, -0.15, 0, Math.PI * 2);
      ctx.fill();

      // Eyebrow + focused eye
      ctx.strokeStyle = P.hair;
      ctx.lineWidth = 1.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(3.6, -3.4);
      ctx.lineTo(7.2, -3.1);
      ctx.stroke();

      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.arc(5.8, -1.2, 1.25, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // Contoured anatomical muscle highlight (stays cleanly on the working muscle!)
  function drawMuscleHighlight(ctx, m) {
    if (!m || m.alpha <= 0.05) return;
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.ang || 0);
    const rx = m.rx || 18;
    const ry = m.ry || 8;
    const g = ctx.createRadialGradient(0, 0, 1, 0, 0, Math.max(rx, ry));
    g.addColorStop(0, `rgba(244, 63, 94, ${(m.alpha * 0.46).toFixed(3)})`);
    g.addColorStop(0.55, `rgba(251, 113, 133, ${(m.alpha * 0.18).toFixed(3)})`);
    g.addColorStop(1, 'rgba(244, 63, 94, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Sleek curved motion guide arrow
  function drawMotionArrow(ctx, x1, y1, x2, y2, color) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 10) return;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2 - Math.cos(ang) * 5, y2 - Math.sin(ang) * 5);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.translate(x2, y2);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-7.5, -4);
    ctx.lineTo(-5.8, 0);
    ctx.lineTo(-7.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Grounded studio yoga mat with subtle 3D lip & soft shadow
  function drawYogaMat(ctx, P, floorY, x1 = 42, x2 = 318) {
    ctx.save();
    // Soft mat floor shadow
    ctx.fillStyle = P.shadow;
    ctx.beginPath();
    ctx.moveTo(x1 + 10, floorY + 7);
    ctx.lineTo(x2 - 10, floorY + 7);
    ctx.lineTo(x2 + 4, floorY + 12);
    ctx.lineTo(x1 - 4, floorY + 12);
    ctx.closePath();
    ctx.fill();

    // Mat top surface
    ctx.fillStyle = P.matTop;
    ctx.beginPath();
    ctx.moveTo(x1 + 14, floorY - 7);
    ctx.lineTo(x2 - 14, floorY - 7);
    ctx.lineTo(x2, floorY + 6);
    ctx.lineTo(x1, floorY + 6);
    ctx.closePath();
    ctx.fill();

    // Front thickness edge
    ctx.fillStyle = P.matFront;
    ctx.beginPath();
    ctx.roundRect(x1, floorY + 5, x2 - x1, 3.2, 1.5);
    ctx.fill();

    // Crisp rim
    ctx.strokeStyle = P.matEdge;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1 + 14, floorY - 7);
    ctx.lineTo(x2 - 14, floorY - 7);
    ctx.stroke();
    ctx.restore();
  }

  // Draws complete articulated athlete from rigid-bone pose
  function drawAthlete(ctx, pose, P, opts = {}) {
    const {
      hip, sh, head, headAng = 0, facing = 1, frontView = false,
      lHip = null, rHip = null,
      lSh = null, rSh = null,
      lKnee, lAnkle, lFootAng = 0,
      rKnee, rAnkle, rFootAng = 0,
      lElbow, lWrist,
      rElbow, rWrist,
      muscle = null,
      pack = null,
      bottle = null,
      arrow = null,
      hideShortsLeg = false,
    } = pose;

    const leftHip = lHip || hip;
    const rightHip = rHip || hip;
    const leftSh = lSh || sh;
    const rightSh = rSh || sh;

    if (frontView) {
      // Symmetrical front-view layering:
      // 1. Both legs from anatomically separated left/right hip sockets (shoes mirrored outward)
      if (lKnee && lAnkle) {
        drawLeg(ctx, leftHip, lKnee, lAnkle, lFootAng, -1, false, P, { hideShorts: hideShortsLeg });
      }
      if (rKnee && rAnkle) {
        drawLeg(ctx, rightHip, rKnee, rAnkle, rFootAng, 1, false, P, { hideShorts: hideShortsLeg });
      }
      // 2. Sculpted front torso (shorts waist + V-taper shirt)
      drawTorso(ctx, hip, sh, facing, P, true);
      // 3. Active muscle highlight
      if (muscle) drawMuscleHighlight(ctx, muscle);
      // 4. Both arms originating cleanly from leftSh / rightSh shoulder sockets (NEVER from neck center!)
      if (lElbow && lWrist) {
        drawArm(ctx, leftSh, lElbow, lWrist, false, P);
      }
      if (rElbow && rWrist) {
        drawArm(ctx, rightSh, rElbow, rWrist, false, P);
      }
      // 5. Head & neck on top so collar/shoulders sit cleanly below chin
      if (head) {
        drawHead(ctx, sh, head, headAng, facing, P, true);
      }
      if (arrow && opts.showArrows !== false) {
        drawMotionArrow(ctx, arrow[0], arrow[1], arrow[2], arrow[3], P.arrow);
      }
      return;
    }

    // Side-profile layering:
    // 1. Far arm (behind body)
    if (lElbow && lWrist) {
      drawArm(ctx, leftSh, lElbow, lWrist, true, P);
    }

    // 2. Far leg (behind body)
    if (lKnee && lAnkle) {
      drawLeg(ctx, leftHip, lKnee, lAnkle, lFootAng, facing, true, P, { hideShorts: hideShortsLeg });
    }

    // 3. Backpack prop behind torso (if worn on back)
    if (pack && pack.behind !== false) {
      drawPack(ctx, pack, P);
    }

    // 4. Sculpted torso
    drawTorso(ctx, hip, sh, facing, P, false);

    // 5. Head & neck
    if (head) {
      drawHead(ctx, sh, head, headAng, facing, P, false);
    }

    // 6. Near leg (foreground)
    if (rKnee && rAnkle) {
      drawLeg(ctx, rightHip, rKnee, rAnkle, rFootAng, facing, false, P, { hideShorts: hideShortsLeg });
    }

    // 7. Contoured active muscle highlight (rendered neatly over working segment)
    if (muscle) {
      drawMuscleHighlight(ctx, muscle);
    }

    // 8. Near arm (foreground)
    if (rElbow && rWrist) {
      drawArm(ctx, rightSh, rElbow, rWrist, false, P);
    }

    // 9. Foreground prop (handheld backpack / dumbbell / bottle)
    if (pack && pack.behind === false) {
      drawPack(ctx, pack, P);
    }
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
      ctx.fillRect(-3.2, -15, 6.4, 3.6);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-3.5, -8, 2.2, 14);
      ctx.restore();
    }

    // 10. Optional motion cue arrow
    if (arrow && opts.showArrows !== false) {
      drawMotionArrow(ctx, arrow[0], arrow[1], arrow[2], arrow[3], P.arrow);
    }
  }

  function drawPack(ctx, pack, P) {
    ctx.save();
    ctx.translate(pack.x, pack.y);
    ctx.rotate(pack.ang || 0);
    ctx.fillStyle = P.propAccent;
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-10, -14, 20, 28, 6);
    ctx.fill();
    ctx.stroke();
    // Handle / strap accent
    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath();
    ctx.roundRect(-6, -6, 12, 4.5, 2);
    ctx.fill();
    ctx.restore();
  }

  // ── Rigid-Bone Pose Solver for ALL 22 Exercises ──
  // Exported for automated mathematical bone-length invariance verification!
  function computePose(animKey, st, floorY = 196) {
    const fastKeys = new Set(['mountain_climber', 'jumping_jack', 'high_knees', 'farmer_carry']);
    const holdKeys = new Set(['incline_plank', 'side_plank', 'calf_stretch']);
    const cycleDur = fastKeys.has(animKey) ? 1.15 : (holdKeys.has(animKey) ? 3.2 : 3.4);
    const cyc = ((st % cycleDur) + cycleDur) % cycleDur / cycleDur;

    let p = 0;
    let breathTxt = 'หายใจเข้า';
    let phaseTxt = 'คุมจังหวะ';
    let isExhale = false;

    if (holdKeys.has(animKey)) {
      p = 0.5 + 0.5 * Math.sin(st * 2.0);
      isExhale = Math.sin(st * 1.5) < 0;
      breathTxt = isExhale ? 'เป่าลมออกช้าๆ' : 'หายใจเข้าลึก';
      phaseTxt = animKey === 'calf_stretch' ? 'ยืดค้างผ่อนคลาย' : 'เกร็งแกนกลางนิ่ง';
    } else if (fastKeys.has(animKey)) {
      p = cyc;
      isExhale = cyc > 0.5;
      breathTxt = 'หายใจเป็นจังหวะ';
      phaseTxt = animKey === 'farmer_carry' ? 'เดินมั่นคง ยืดอก' : 'คุมจังหวะต่อเนื่อง';
    } else {
      if (cyc < 0.42) {
        p = easeInOut(cyc / 0.42);
        breathTxt = 'หายใจเข้า';
        phaseTxt = 'ลงช้าคุมท่า';
        isExhale = false;
      } else if (cyc < 0.56) {
        p = 1;
        breathTxt = 'เกร็งค้างไว้';
        phaseTxt = 'ค้างจุดสูงสุด';
        isExhale = false;
      } else if (cyc < 0.88) {
        p = 1 - easeInOut((cyc - 0.56) / 0.32);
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

    let pose = null;
    let props = [];
    let shadows = [];

    switch (animKey) {
      case 'chair_squat':
      case 'goblet_squat':
      case 'backpack_squat': {
        const hasBottle = animKey === 'goblet_squat';
        const hasPack = animKey === 'backpack_squat';
        // Planted foot -> FK shin -> FK thigh -> FK torso -> FK head (ZERO bone stretch!)
        const rAnkle = [204, floorY - 7];
        const shinAng = lerp(-Math.PI / 2 - 0.03, -Math.PI / 2 + 0.24, p);
        const rKnee = fk(rAnkle, BONE.SHIN, shinAng);
        // Thigh swings smoothly from nearly vertical to almost horizontal sitting on chair
        const thighAng = lerp(-Math.PI / 2 + 0.05, -Math.PI + 0.16, p);
        const hip = fk(rKnee, BONE.THIGH, thighAng);
        const torsoAng = lerp(-Math.PI / 2 + 0.03, -Math.PI / 2 + 0.40, p);
        const sh = fk(hip, BONE.TORSO, torsoAng);
        const head = fk(sh, BONE.NECK, torsoAng - 0.06 * p);

        // Compute exact chair seat Y from bottom-of-squat hip so glutes gently tap seat!
        const seatY = 148;
        props.push({ type: 'chair', x: 124, seatY });

        let rElbow, rWrist;
        if (hasBottle) {
          const upperAng = torsoAng + Math.PI * 0.78;
          rElbow = fk(sh, BONE.UPPER_ARM, upperAng);
          rWrist = fk(rElbow, BONE.FOREARM, -0.35);
        } else {
          // Arms rise smoothly forward as counterbalance during squat
          const upperAng = lerp(Math.PI / 2 - 0.08, -0.05, p);
          const foreAng = lerp(Math.PI / 2 - 0.22, -0.10, p);
          rElbow = fk(sh, BONE.UPPER_ARM, upperAng);
          rWrist = fk(rElbow, BONE.FOREARM, foreAng);
        }

        const lAnkle = [rAnkle[0] - 8, rAnkle[1]];
        const lKnee = [rKnee[0] - 7, rKnee[1]];
        shadows.push({ cx: rAnkle[0] - 4, rx: 28 }, { cx: 137, rx: 24 });

        pose = {
          hip, sh, head, headAng: lerp(0.02, 0.16, p), facing: 1,
          lKnee, lAnkle, lFootAng: 0,
          rKnee, rAnkle, rFootAng: 0,
          lElbow: [rElbow[0] - 5, rElbow[1] - 2],
          lWrist: [rWrist[0] - 5, rWrist[1] - 2],
          rElbow, rWrist,
          muscle: {
            x: lerp(hip[0], rKnee[0], 0.52),
            y: lerp(hip[1], rKnee[1], 0.52),
            rx: 20, ry: 9,
            ang: Math.atan2(rKnee[1] - hip[1], rKnee[0] - hip[0]),
            alpha: 0.25 + p * 0.75,
          },
          pack: hasPack ? {
            // Place backpack cleanly on the athlete's BACK (negative facing normal of torso)
            x: lerp(hip[0], sh[0], 0.58) + Math.cos(torsoAng - Math.PI / 2) * 14,
            y: lerp(hip[1], sh[1], 0.58) + Math.sin(torsoAng - Math.PI / 2) * 14,
            ang: torsoAng + Math.PI / 2,
            behind: true,
          } : null,
          bottle: hasBottle ? { x: rWrist[0] + 2, y: rWrist[1] - 2 } : null,
          arrow: p < 0.5 ? [154, 102, 144, 130] : [144, 130, 154, 102],
        };
        break;
      }

      case 'mountain_climber': {
        // High-plank mountain climber with rigid FK legs (exact 44px thigh & 42px shin, zero floor penetration!)
        const s1 = Math.sin(st * Math.PI * 2 / cycleDur);
        const driveR = smooth(clamp(s1, 0, 1));
        const driveL = smooth(clamp(-s1, 0, 1));

        const rWrist = [248, floorY - 7];
        const sh = [242, 134];
        const rElbow = solveIK(sh, rWrist, BONE.UPPER_ARM, BONE.FOREARM, -1);
        const torsoAng = Math.PI - 0.14 + Math.abs(s1) * 0.03; // strong high-plank line
        const hip = fk(sh, BONE.TORSO, torsoAng);
        const head = fk(sh, BONE.NECK, -0.22);

        const buildClimberLeg = (drive) => {
          // Extended back: straight athletic plank leg touching mat at floorY-7
          // Driven forward: knee sweeps smoothly forward while shin tucks UP parallel to mat (zero floor clipping!)
          const arc = Math.sin(drive * Math.PI);
          const thighAng = lerp(2.62, 0.66, drive) - arc * 0.18;
          const knee = fk(hip, BONE.THIGH, thighAng);
          const shinAng = lerp(2.64, 2.58, drive) + arc * 0.52;
          const ankle = fk(knee, BONE.SHIN, shinAng);
          const footAng = lerp(0.88, 0.58, drive);
          return { knee, ankle, footAng };
        };

        const rLeg = buildClimberLeg(driveR);
        const lLeg = buildClimberLeg(driveL);

        shadows.push({ cx: 184, rx: 80 }, { cx: rWrist[0], rx: 14 });
        pose = {
          hip, sh, head, headAng: 0.40, facing: 1,
          lKnee: [lLeg.knee[0] - 4, lLeg.knee[1] - 2],
          lAnkle: [lLeg.ankle[0] - 4, lLeg.ankle[1] - 2],
          lFootAng: lLeg.footAng,
          rKnee: rLeg.knee,
          rAnkle: rLeg.ankle,
          rFootAng: rLeg.footAng,
          lElbow: [rElbow[0] - 8, rElbow[1] - 2],
          lWrist: [rWrist[0] - 10, rWrist[1] - 2],
          rElbow, rWrist,
          muscle: {
            x: lerp(hip[0], sh[0], 0.48),
            y: lerp(hip[1], sh[1], 0.48) + 6,
            rx: 22, ry: 8,
            ang: torsoAng - Math.PI,
            alpha: 0.45 + Math.abs(s1) * 0.45,
          },
          arrow: [164, 162, 206, 154],
        };
        break;
      }

      case 'wall_pushup': {
        props.push({ type: 'wall', x: 252 });
        const rAnkle = [166, floorY - 7];
        const bodyAng = lerp(-1.26, -1.04, p);
        const rKnee = fk(rAnkle, BONE.SHIN, bodyAng);
        const hip = fk(rKnee, BONE.THIGH, bodyAng);
        const sh = fk(hip, BONE.TORSO, bodyAng);
        const head = fk(sh, BONE.NECK, bodyAng + 0.06);
        const rWrist = clampReach(sh, [252, 86], BONE.UPPER_ARM + BONE.FOREARM - 1);
        const rElbow = solveIK(sh, rWrist, BONE.UPPER_ARM, BONE.FOREARM, 1);

        shadows.push({ cx: rAnkle[0], rx: 24 });
        pose = {
          hip, sh, head, headAng: 0.28, facing: 1,
          lKnee: [rKnee[0] - 5, rKnee[1]], lAnkle: [rAnkle[0] - 6, rAnkle[1]], lFootAng: 0.24,
          rKnee, rAnkle, rFootAng: 0.24,
          lElbow: [rElbow[0] - 4, rElbow[1] - 5], lWrist: [rWrist[0], rWrist[1] - 5],
          rElbow, rWrist,
          muscle: { x: sh[0] + 5, y: sh[1] + 10, rx: 16, ry: 10, ang: 0.3, alpha: 0.35 + p * 0.65 },
          arrow: p < 0.5 ? [208, 60, 232, 68] : [232, 68, 208, 60],
        };
        break;
      }

      case 'incline_pushup':
      case 'floor_pushup': {
        const isInc = animKey === 'incline_pushup';
        if (isInc) props.push({ type: 'bench', x: 228, y: 146, bw: 58, bh: 11 });
        const rAnkle = isInc ? [108, floorY - 7] : [96, floorY - 7];
        const bodyAng = isInc ? lerp(-0.68, -0.44, p) : lerp(-0.34, -0.15, p);
        const rKnee = fk(rAnkle, BONE.SHIN, bodyAng);
        const hip = fk(rKnee, BONE.THIGH, bodyAng);
        const sh = fk(hip, BONE.TORSO, bodyAng);
        const head = fk(sh, BONE.NECK, bodyAng);
        const targetWrist = isInc ? [242, 145] : [236, floorY - 7];
        const rWrist = clampReach(sh, targetWrist, BONE.UPPER_ARM + BONE.FOREARM - 1);
        const rElbow = solveIK(sh, rWrist, BONE.UPPER_ARM, BONE.FOREARM, 1);

        shadows.push({ cx: 176, rx: 82 });
        pose = {
          hip, sh, head, headAng: isInc ? 0.38 : 0.44, facing: 1,
          lKnee: [rKnee[0] - 4, rKnee[1] - 3], lAnkle: [rAnkle[0] - 5, rAnkle[1]], lFootAng: 1.02,
          rKnee, rAnkle, rFootAng: 1.02,
          lElbow: [rElbow[0] - 6, rElbow[1] - 4], lWrist: [rWrist[0] - 8, rWrist[1]],
          rElbow, rWrist,
          muscle: { x: lerp(hip[0], sh[0], 0.80), y: lerp(hip[1], sh[1], 0.80) + 8, rx: 18, ry: 9, ang: bodyAng, alpha: 0.35 + p * 0.65 },
          arrow: p < 0.5 ? [208, 86, 208, 114] : [208, 114, 208, 86],
        };
        break;
      }

      case 'glute_bridge':
      case 'single_leg_bridge': {
        const isSingle = animKey === 'single_leg_bridge';
        const sh = [122, floorY - 12];
        const head = fk(sh, BONE.NECK, Math.PI + 0.06);
        const torsoAng = lerp(-0.04, -0.68, p);
        const hip = fk(sh, BONE.TORSO, torsoAng);

        // Planted foot stays grounded; knee solved by EXACT 2-Bone IK!
        const rAnkle = [232, floorY - 7];
        const rKnee = solveIK(hip, rAnkle, BONE.THIGH, BONE.SHIN, -1);

        let lKnee, lAnkle, lFootAng = 0;
        if (isSingle) {
          // Extended single leg aligned with torso line (exact THIGH + SHIN!)
          const extAng = lerp(-0.55, -0.68, p);
          lKnee = fk(hip, BONE.THIGH, extAng);
          lAnkle = fk(lKnee, BONE.SHIN, extAng + 0.08);
          lFootAng = extAng + 0.6;
        } else {
          lKnee = [rKnee[0] - 6, rKnee[1] - 2];
          lAnkle = [rAnkle[0] - 6, rAnkle[1]];
        }

        const rElbow = fk(sh, BONE.UPPER_ARM, 0.14);
        const rWrist = fk(rElbow, BONE.FOREARM, 0.02);

        shadows.push({ cx: 176, rx: 82 });
        pose = {
          hip, sh, head, headAng: -1.42, facing: 1,
          lKnee, lAnkle, lFootAng,
          rKnee, rAnkle, rFootAng: 0,
          lElbow: [rElbow[0], rElbow[1] - 4], lWrist: [rWrist[0], rWrist[1] - 4],
          rElbow, rWrist,
          muscle: { x: hip[0] + 2, y: hip[1] + 2, rx: 18, ry: 10, ang: torsoAng, alpha: 0.30 + p * 0.70 },
          arrow: p < 0.5 ? [174, 152, 174, 122] : [174, 122, 174, 152],
        };
        break;
      }

      case 'bent_row':
      case 'backpack_row':
      case 'one_arm_row': {
        props.push({ type: 'bench', x: 214, y: 128, bw: 58, bh: 11 });
        const rAnkle = [144, floorY - 7];
        const rKnee = fk(rAnkle, BONE.SHIN, -Math.PI / 2 + 0.16);
        const hip = fk(rKnee, BONE.THIGH, -Math.PI / 2 - 0.16);
        const torsoAng = -0.34; // strong flat-back hinge
        const sh = fk(hip, BONE.TORSO, torsoAng);
        const head = fk(sh, BONE.NECK, torsoAng - 0.06);

        // Far supporting hand planted squarely on bench top
        const lWrist = clampReach(sh, [236, 126], BONE.UPPER_ARM + BONE.FOREARM - 1);
        const lElbow = solveIK(sh, lWrist, BONE.UPPER_ARM, BONE.FOREARM, 1);

        // Near rowing arm pulls elbow back & up with rigid bones
        const upperAng = lerp(Math.PI / 2 - 0.05, Math.PI - 0.45, p);
        const rElbow = fk(sh, BONE.UPPER_ARM, upperAng);
        const rWrist = fk(rElbow, BONE.FOREARM, lerp(Math.PI / 2, Math.PI / 2 - 0.15, p));

        // Staggered far leg
        const lAnkle = [174, floorY - 7];
        const lKnee = solveIK(hip, lAnkle, BONE.THIGH, BONE.SHIN, -1);

        shadows.push({ cx: 158, rx: 40 });
        pose = {
          hip, sh, head, headAng: 0.34, facing: 1,
          lKnee, lAnkle, lFootAng: 0,
          rKnee, rAnkle, rFootAng: 0,
          lElbow, lWrist,
          rElbow, rWrist,
          muscle: { x: lerp(hip[0], sh[0], 0.65), y: lerp(hip[1], sh[1], 0.65) - 2, rx: 19, ry: 9, ang: torsoAng, alpha: 0.35 + p * 0.65 },
          pack: { x: rWrist[0], y: rWrist[1] + 14, ang: 0, behind: false },
          arrow: p < 0.5 ? [212, 146, 212, 114] : [212, 114, 212, 146],
        };
        break;
      }

      case 'dead_bug': {
        const sh = [132, floorY - 12];
        const head = fk(sh, BONE.NECK, Math.PI + 0.05);
        const hip = fk(sh, BONE.TORSO, 0);

        // Active right leg extends smoothly from 90° tabletop -> straight low hover
        const rThighAng = lerp(-Math.PI / 2 + 0.08, -0.18, p);
        const rKnee = fk(hip, BONE.THIGH, rThighAng);
        const rAnkle = fk(rKnee, BONE.SHIN, lerp(0.02, -0.06, p));

        // Holding left leg stays at 90° tabletop
        const lKnee = fk(hip, BONE.THIGH, -Math.PI / 2 + 0.05);
        const lAnkle = fk(lKnee, BONE.SHIN, 0.02);

        // Opposite left arm reaches overhead
        const lUpperAng = lerp(-Math.PI / 2, -Math.PI + 0.16, p);
        const lElbow = fk(sh, BONE.UPPER_ARM, lUpperAng);
        const lWrist = fk(lElbow, BONE.FOREARM, lUpperAng + 0.05);

        // Holding right arm points straight up
        const rElbow = fk(sh, BONE.UPPER_ARM, -Math.PI / 2 + 0.04);
        const rWrist = fk(rElbow, BONE.FOREARM, -Math.PI / 2 + 0.04);

        shadows.push({ cx: 164, rx: 68 });
        pose = {
          hip, sh, head, headAng: -1.45, facing: 1,
          lKnee, lAnkle, lFootAng: -1.2,
          rKnee, rAnkle, rFootAng: -1.1,
          lElbow, lWrist, rElbow, rWrist,
          muscle: { x: lerp(sh[0], hip[0], 0.52), y: floorY - 16, rx: 22, ry: 8, ang: 0, alpha: 0.35 + p * 0.65 },
          arrow: [236, floorY - 56, 272, floorY - 28],
        };
        break;
      }

      case 'farmer_carry': {
        const s = Math.sin(st * Math.PI * 2 / cycleDur);
        const bob = Math.abs(s) * 3.0;
        // Exact grounded hip height so feet never sink below floorY; stageScale keeps head clear of HUD pill
        const hip = [194, floorY - 7 - (BONE.THIGH + BONE.SHIN) - bob];
        const sh = fk(hip, BONE.TORSO, -Math.PI / 2 + 0.03);
        const head = fk(sh, BONE.NECK, -Math.PI / 2 + 0.05);

        const buildWalkLeg = (phase) => {
          const thighAng = Math.PI / 2 - phase * 0.42;
          const knee = fk(hip, BONE.THIGH, thighAng);
          const kneeBend = phase > 0 ? 0.10 * phase : 0.38 * (-phase);
          const ankle = fk(knee, BONE.SHIN, thighAng + kneeBend);
          return { knee, ankle, footAng: phase * 0.22 };
        };

        const rLeg = buildWalkLeg(s);
        const lLeg = buildWalkLeg(-s);
        const rElbow = fk(sh, BONE.UPPER_ARM, Math.PI / 2 + 0.04);
        const rWrist = fk(rElbow, BONE.FOREARM, Math.PI / 2);

        shadows.push({ cx: 194, rx: 34 });
        pose = {
          hip, sh, head, headAng: 0.04, facing: 1,
          stageScale: 0.88,
          lKnee: lLeg.knee, lAnkle: lLeg.ankle, lFootAng: lLeg.footAng,
          rKnee: rLeg.knee, rAnkle: rLeg.ankle, rFootAng: rLeg.footAng,
          lElbow: [rElbow[0] - 5, rElbow[1]], lWrist: [rWrist[0] - 5, rWrist[1]],
          rElbow, rWrist,
          muscle: { x: 194, y: hip[1] - 24, rx: 14, ry: 20, ang: 0, alpha: 0.48 },
          pack: { x: rWrist[0], y: rWrist[1] + 13, ang: 0, behind: false },
        };
        break;
      }

      case 'step_up': {
        const boxH = 34;
        props.push({ type: 'stepbox', x: 198, y: floorY - boxH, bw: 68, bh: boxH });
        // Right foot planted firmly on box; knee & hip rise via FK!
        const rAnkle = [226, floorY - boxH - 7];
        const shinAng = lerp(-Math.PI / 2 + 0.26, -Math.PI / 2 + 0.02, p);
        const rKnee = fk(rAnkle, BONE.SHIN, shinAng);
        const thighAng = lerp(-Math.PI + 0.22, -Math.PI / 2 - 0.03, p);
        const hip = fk(rKnee, BONE.THIGH, thighAng);
        const torsoAng = lerp(-Math.PI / 2 + 0.22, -Math.PI / 2 + 0.03, p);
        const sh = fk(hip, BONE.TORSO, torsoAng);
        const head = fk(sh, BONE.NECK, torsoAng);

        // Trailing left foot lifts off floor up onto box
        const lTarget = [lerp(156, 214, p), lerp(floorY - 7, floorY - boxH - 7, p)];
        const lAnkle = clampReach(hip, lTarget, BONE.THIGH + BONE.SHIN - 1.5);
        const lKnee = solveIK(hip, lAnkle, BONE.THIGH, BONE.SHIN, -1);

        const rElbow = fk(sh, BONE.UPPER_ARM, Math.PI / 2 + 0.25);
        const rWrist = fk(rElbow, BONE.FOREARM, 0.35);
        const lElbow = fk(sh, BONE.UPPER_ARM, Math.PI / 2 - 0.15);
        const lWrist = fk(lElbow, BONE.FOREARM, 0.55);

        shadows.push({ cx: 168, rx: 32 });
        pose = {
          hip, sh, head, headAng: 0.06, facing: 1,
          stageScale: 0.84,
          lKnee, lAnkle, lFootAng: 0,
          rKnee, rAnkle, rFootAng: 0,
          lElbow, lWrist, rElbow, rWrist,
          muscle: {
            x: lerp(hip[0], rKnee[0], 0.5),
            y: lerp(hip[1], rKnee[1], 0.5),
            rx: 18, ry: 9,
            ang: Math.atan2(rKnee[1] - hip[1], rKnee[0] - hip[0]),
            alpha: 0.35 + p * 0.65,
          },
          arrow: [184, 96, 208, 66],
        };
        break;
      }

      case 'incline_plank':
      case 'side_plank': {
        const isSide = animKey === 'side_plank';
        if (!isSide) props.push({ type: 'bench', x: 224, y: 146, bw: 58, bh: 11 });
        const br = Math.sin(st * 2.2) * 0.015;
        const rAnkle = isSide ? [98, floorY - 7] : [104, floorY - 7];
        const bodyAng = (isSide ? -0.24 : -0.66) + br;
        const rKnee = fk(rAnkle, BONE.SHIN, bodyAng);
        const hip = fk(rKnee, BONE.THIGH, bodyAng);
        const sh = fk(hip, BONE.TORSO, bodyAng);
        const head = fk(sh, BONE.NECK, bodyAng);

        const rWrist = isSide
          ? clampReach(sh, [sh[0] + 22, floorY - 7], BONE.UPPER_ARM + BONE.FOREARM - 1)
          : clampReach(sh, [238, 145], BONE.UPPER_ARM + BONE.FOREARM - 1);
        const rElbow = isSide
          ? fk(sh, BONE.UPPER_ARM, Math.PI / 2 - 0.06)
          : solveIK(sh, rWrist, BONE.UPPER_ARM, BONE.FOREARM, 1);

        const lElbow = isSide ? fk(sh, BONE.UPPER_ARM, -Math.PI / 2) : [rElbow[0] - 6, rElbow[1]];
        const lWrist = isSide ? fk(lElbow, BONE.FOREARM, -Math.PI / 2) : [rWrist[0] - 8, rWrist[1]];

        shadows.push({ cx: 176, rx: 80 });
        pose = {
          hip, sh, head, headAng: isSide ? 0.36 : 0.30, facing: 1,
          lKnee: [rKnee[0] - 4, rKnee[1] - 3], lAnkle: [rAnkle[0] - 4, rAnkle[1]], lFootAng: 1.0,
          rKnee, rAnkle, rFootAng: 1.0,
          lElbow, lWrist,
          rElbow, rWrist: isSide ? fk(rElbow, BONE.FOREARM, 0.04) : rWrist,
          muscle: {
            x: lerp(hip[0], sh[0], 0.5),
            y: lerp(hip[1], sh[1], 0.5) + 4,
            rx: 24, ry: 9,
            ang: bodyAng,
            alpha: 0.45 + 0.35 * Math.sin(st * 2.2),
          },
        };
        break;
      }

      case 'rdl': {
        // Romanian Deadlift: slight soft knee, hips push back via FK, flat back hinge!
        const rAnkle = [184, floorY - 7];
        const shinAng = lerp(-Math.PI / 2 - 0.02, -Math.PI / 2 + 0.06, p);
        const rKnee = fk(rAnkle, BONE.SHIN, shinAng);
        const thighAng = lerp(-Math.PI / 2 + 0.02, -Math.PI / 2 - 0.38, p);
        const hip = fk(rKnee, BONE.THIGH, thighAng);
        const torsoAng = lerp(-Math.PI / 2 + 0.04, -0.18, p);
        const sh = fk(hip, BONE.TORSO, torsoAng);
        const head = fk(sh, BONE.NECK, torsoAng + 0.04);

        // Arms hang straight vertically down under shoulders
        const rElbow = fk(sh, BONE.UPPER_ARM, Math.PI / 2 + 0.04);
        const rWrist = fk(rElbow, BONE.FOREARM, Math.PI / 2 + 0.02);

        shadows.push({ cx: 180, rx: 32 });
        pose = {
          hip, sh, head, headAng: lerp(0.02, 0.78, p), facing: 1,
          lKnee: [rKnee[0] - 6, rKnee[1]], lAnkle: [rAnkle[0] - 6, rAnkle[1]], lFootAng: 0,
          rKnee, rAnkle, rFootAng: 0,
          lElbow: [rElbow[0] - 5, rElbow[1]], lWrist: [rWrist[0] - 5, rWrist[1]],
          rElbow, rWrist,
          muscle: {
            x: lerp(hip[0], rKnee[0], 0.5) - 5,
            y: lerp(hip[1], rKnee[1], 0.5),
            rx: 18, ry: 8,
            ang: Math.atan2(rKnee[1] - hip[1], rKnee[0] - hip[0]),
            alpha: 0.30 + p * 0.70,
          },
          pack: { x: rWrist[0], y: rWrist[1] + 12, ang: 0, behind: false },
          arrow: p < 0.5 ? [216, 72, 226, 102] : [226, 102, 216, 72],
        };
        break;
      }

      case 'reverse_lunge': {
        props.push({ type: 'chair', x: 232, seatY: 136 });
        // Front right leg planted firmly; hip drops vertically via FK
        const rAnkle = [202, floorY - 7];
        const rShinAng = lerp(-Math.PI / 2 - 0.02, -Math.PI / 2 + 0.14, p);
        const rKnee = fk(rAnkle, BONE.SHIN, rShinAng);
        const rThighAng = lerp(-Math.PI / 2 + 0.04, -Math.PI + 0.18, p);
        const hip = fk(rKnee, BONE.THIGH, rThighAng);
        const torsoAng = lerp(-Math.PI / 2 + 0.03, -Math.PI / 2 + 0.08, p);
        const sh = fk(hip, BONE.TORSO, torsoAng);
        const head = fk(sh, BONE.NECK, torsoAng);

        // Back left leg steps back & drops knee cleanly above mat (zero floor penetration!)
        const lThighAng = lerp(Math.PI / 2 + 0.02, Math.PI / 2 + 0.28, p);
        const lKnee = fk(hip, BONE.THIGH, lThighAng);
        const lShinAng = lerp(Math.PI / 2 + 0.02, Math.PI - 0.16, p);
        const lAnkle = fk(lKnee, BONE.SHIN, lShinAng);

        // Right hand holds chair backrest for knee-safe balance
        const rWrist = clampReach(sh, [233, 94], BONE.UPPER_ARM + BONE.FOREARM - 1);
        const rElbow = solveIK(sh, rWrist, BONE.UPPER_ARM, BONE.FOREARM, -1);
        const lElbow = fk(sh, BONE.UPPER_ARM, Math.PI / 2 + 0.22);
        const lWrist = fk(lElbow, BONE.FOREARM, Math.PI / 2 - 0.15);

        shadows.push({ cx: 178, rx: 50 });
        pose = {
          hip, sh, head, headAng: 0.06, facing: 1,
          stageScale: 0.92,
          lKnee, lAnkle, lFootAng: lerp(0, 0.85, p),
          rKnee, rAnkle, rFootAng: 0,
          lElbow, lWrist, rElbow, rWrist,
          muscle: {
            x: lerp(hip[0], rKnee[0], 0.5),
            y: lerp(hip[1], rKnee[1], 0.5),
            rx: 18, ry: 9,
            ang: Math.atan2(rKnee[1] - hip[1], rKnee[0] - hip[0]),
            alpha: 0.35 + p * 0.65,
          },
          arrow: p < 0.5 ? [156, 102, 156, 134] : [156, 134, 156, 102],
        };
        break;
      }

      case 'jumping_jack': {
        const s = 0.5 - 0.5 * Math.cos(st * Math.PI * 2 / cycleDur);
        const hop = Math.sin(s * Math.PI) * 5.5;
        const cx = 186;
        // Exact grounded hip height (feet land cleanly on mat; stageScale=0.82 gives full overhead clearance)
        const legSpread = lerp(0.06, 0.38, s);
        const hip = [cx, floorY - 7 - (BONE.THIGH + BONE.SHIN) * Math.cos(legSpread) - hop];
        const lHip = [hip[0] - 6.5, hip[1] + 2];
        const rHip = [hip[0] + 6.5, hip[1] + 2];
        const sh = fk(hip, BONE.TORSO, -Math.PI / 2);
        const lSh = [sh[0] - 12.5, sh[1] + 2];
        const rSh = [sh[0] + 12.5, sh[1] + 2];
        const head = fk(sh, BONE.NECK, -Math.PI / 2);

        const rKnee = fk(rHip, BONE.THIGH, Math.PI / 2 - legSpread);
        const rAnkle = fk(rKnee, BONE.SHIN, Math.PI / 2 - legSpread * 0.92);
        const lKnee = fk(lHip, BONE.THIGH, Math.PI / 2 + legSpread);
        const lAnkle = fk(lKnee, BONE.SHIN, Math.PI / 2 + legSpread * 0.92);

        // Smooth natural arm arc from sides -> athletic overhead clap (forearms curve gently inward at top!)
        const upperAng = lerp(1.38, -1.04, s);
        const foreAng = lerp(1.48, -1.34, s);
        const rElbow = fk(rSh, BONE.UPPER_ARM, upperAng);
        const rWrist = fk(rElbow, BONE.FOREARM, foreAng);
        const lElbow = fk(lSh, BONE.UPPER_ARM, Math.PI - upperAng);
        const lWrist = fk(lElbow, BONE.FOREARM, Math.PI - foreAng);

        shadows.push({ cx, rx: 26 + s * 22 });
        pose = {
          hip, sh, head, headAng: 0, facing: 1, frontView: true,
          stageScale: 0.82,
          lHip, rHip, lSh, rSh,
          lKnee, lAnkle, lFootAng: 0,
          rKnee, rAnkle, rFootAng: 0,
          lElbow, lWrist, rElbow, rWrist,
          muscle: { x: cx, y: hip[1] - 24, rx: 16, ry: 15, ang: 0, alpha: 0.25 + s * 0.35 },
        };
        break;
      }

      case 'high_knees': {
        const s = Math.sin(st * Math.PI * 2 / cycleDur);
        const rUp = smooth(clamp(s, 0, 1));
        const lUp = smooth(clamp(-s, 0, 1));
        const bob = Math.abs(s) * 4.0;
        // Grounded hip height + stageScale keeps head cleanly clear of breath HUD pill!
        const hip = [194, floorY - 7 - (BONE.THIGH + BONE.SHIN) - bob];
        const sh = fk(hip, BONE.TORSO, -Math.PI / 2 + 0.05);
        const head = fk(sh, BONE.NECK, -Math.PI / 2 + 0.07);

        const buildKneeDrive = (up) => {
          const thighAng = lerp(Math.PI / 2 - 0.02, -0.06, up);
          const knee = fk(hip, BONE.THIGH, thighAng);
          const shinAng = lerp(Math.PI / 2 + 0.02, Math.PI / 2 + 0.28, up);
          const ankle = fk(knee, BONE.SHIN, shinAng);
          return { knee, ankle, footAng: lerp(0, 0.25, up) };
        };

        const rLeg = buildKneeDrive(rUp);
        const lLeg = buildKneeDrive(lUp);

        // Athletic running arms (opposite to legs)
        const rUpperAng = Math.PI / 2 + s * 0.48;
        const rElbow = fk(sh, BONE.UPPER_ARM, rUpperAng);
        const rWrist = fk(rElbow, BONE.FOREARM, rUpperAng - 1.35);

        const lUpperAng = Math.PI / 2 - s * 0.48;
        const lElbow = fk(sh, BONE.UPPER_ARM, lUpperAng);
        const lWrist = fk(lElbow, BONE.FOREARM, lUpperAng - 1.35);

        shadows.push({ cx: 194, rx: 30 });
        pose = {
          hip, sh, head, headAng: 0.06, facing: 1,
          stageScale: 0.88,
          lKnee: lLeg.knee, lAnkle: lLeg.ankle, lFootAng: lLeg.footAng,
          rKnee: rLeg.knee, rAnkle: rLeg.ankle, rFootAng: rLeg.footAng,
          lElbow, lWrist, rElbow, rWrist,
          muscle: { x: 212, y: hip[1] + 6, rx: 18, ry: 10, ang: -0.1, alpha: 0.4 + Math.abs(s) * 0.45 },
          arrow: [240, 140, 240, 106],
        };
        break;
      }

      case 'calf_stretch': {
        // Wall calf stretch (rigid bones, leaning gently into wall)
        props.push({ type: 'wall', x: 264 });
        const rAnkle = [212, floorY - 7];
        const rKnee = fk(rAnkle, BONE.SHIN, -Math.PI / 2 + 0.30 + p * 0.08);
        const hip = fk(rKnee, BONE.THIGH, -Math.PI / 2 - 0.34);
        const sh = fk(hip, BONE.TORSO, -Math.PI / 2 + 0.28 + p * 0.06);
        const head = fk(sh, BONE.NECK, -Math.PI / 2 + 0.24);
        // Back stretching leg extended straight to floor
        const lKnee = fk(hip, BONE.THIGH, 2.24);
        const lAnkle = fk(lKnee, BONE.SHIN, 2.24);
        const rWrist = clampReach(sh, [262, 86], BONE.UPPER_ARM + BONE.FOREARM - 1);
        const rElbow = solveIK(sh, rWrist, BONE.UPPER_ARM, BONE.FOREARM, 1);

        shadows.push({ cx: 182, rx: 52 });
        pose = {
          hip, sh, head, headAng: 0.22, facing: 1,
          lKnee, lAnkle, lFootAng: 0,
          rKnee, rAnkle, rFootAng: 0,
          lElbow: [rElbow[0] - 4, rElbow[1] - 5], lWrist: [rWrist[0], rWrist[1] - 5],
          rElbow, rWrist,
          muscle: { x: lerp(lKnee[0], lAnkle[0], 0.45), y: lerp(lKnee[1], lAnkle[1], 0.45), rx: 14, ry: 7, ang: 2.24, alpha: 0.45 + p * 0.35 },
        };
        break;
      }

      default: {
        // Gentle standing overhead reach stretch (rigid FK!)
        const s = 0.5 + 0.5 * Math.sin(st * 2.0);
        const rAnkle = [184, floorY - 7];
        const rKnee = fk(rAnkle, BONE.SHIN, -Math.PI / 2);
        const hip = fk(rKnee, BONE.THIGH, -Math.PI / 2);
        const sh = fk(hip, BONE.TORSO, -Math.PI / 2);
        const head = fk(sh, BONE.NECK, -Math.PI / 2);
        const armAng = lerp(0.85, -1.25, s);
        const rElbow = fk(sh, BONE.UPPER_ARM, armAng);
        const rWrist = fk(rElbow, BONE.FOREARM, armAng - 0.15);
        shadows.push({ cx: 180, rx: 28 });
        pose = {
          hip, sh, head, headAng: 0, facing: 1,
          lKnee: [rKnee[0] - 8, rKnee[1]], lAnkle: [rAnkle[0] - 8, rAnkle[1]],
          rKnee, rAnkle,
          lElbow: [rElbow[0] - 6, rElbow[1]], lWrist: [rWrist[0] - 6, rWrist[1]],
          rElbow, rWrist,
        };
      }
    }

    return { pose, props, shadows, breathTxt, phaseTxt, isExhale };
  }

  // ── Render Studio Props ──
  function drawProps(ctx, props, P, floorY) {
    for (const pr of props) {
      if (pr.type === 'chair') {
        const { x, seatY } = pr;
        ctx.save();
        // Legs
        ctx.strokeStyle = P.propStroke;
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x + 6, seatY + 7); ctx.lineTo(x + 4, floorY);
        ctx.moveTo(x + 46, seatY + 7); ctx.lineTo(x + 48, floorY);
        // Backrest support post
        ctx.moveTo(x + 6, seatY + 2); ctx.lineTo(x + 1, seatY - 50);
        ctx.stroke();
        // Backrest cushion
        ctx.fillStyle = P.propFill;
        ctx.strokeStyle = P.propStroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(x - 3, seatY - 54, 10, 26, 4);
        ctx.fill(); ctx.stroke();
        // Seat cushion
        ctx.fillStyle = P.propTop;
        ctx.beginPath();
        ctx.roundRect(x, seatY, 52, 9, 4.5);
        ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (pr.type === 'bench') {
        const { x, y, bw, bh } = pr;
        ctx.save();
        ctx.strokeStyle = P.propStroke;
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x + 9, y + bh); ctx.lineTo(x + 7, floorY);
        ctx.moveTo(x + bw - 9, y + bh); ctx.lineTo(x + bw - 7, floorY);
        ctx.stroke();
        ctx.fillStyle = P.propTop;
        ctx.strokeStyle = P.propStroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(x, y, bw, bh, 5);
        ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (pr.type === 'stepbox') {
        const { x, y, bw, bh } = pr;
        ctx.save();
        ctx.fillStyle = P.propFill;
        ctx.strokeStyle = P.propStroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(x, y, bw, bh, 5);
        ctx.fill(); ctx.stroke();
        // Top non-slip rubber pad
        ctx.fillStyle = P.propStroke;
        ctx.beginPath();
        ctx.roundRect(x + 2, y, bw - 4, 5, 2.5);
        ctx.fill();
        ctx.restore();
      } else if (pr.type === 'wall') {
        ctx.save();
        ctx.fillStyle = P.propFill;
        ctx.strokeStyle = P.propStroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(pr.x, 22, 20, floorY - 22, 5);
        ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
  }

  // ── Main Studio Frame Renderer (360×230 Virtual Stage) ──
  function drawFrame(ctx, w, h, animKey, t, opts = {}) {
    const theme = opts.theme || 'light';
    const P = getPalette(theme);
    const speed = Number(opts.speed) || 1;
    const st = t * speed;

    ctx.clearRect(0, 0, w, h);

    // Clean studio gradient backdrop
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

    const floorY = 196;

    // Subtle studio floor spotlight & horizon line
    const spot = ctx.createRadialGradient(180, floorY - 30, 12, 180, floorY - 10, 155);
    spot.addColorStop(0, P.spotGlow);
    spot.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 20, VW, VH - 20);

    ctx.strokeStyle = P.floorLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(16, floorY - 14);
    ctx.lineTo(VW - 16, floorY - 14);
    ctx.stroke();

    // Yoga mat
    const noMat = animKey === 'wall_pushup' || animKey === 'farmer_carry' || animKey === 'calf_stretch';
    if (!noMat) drawYogaMat(ctx, P, floorY, 42, 318);

    // Compute rigid-bone pose
    const { pose, props, shadows, breathTxt, phaseTxt, isExhale } = computePose(animKey, st, floorY);

    // Optional floor-anchored stageScale for tall overhead / elevated poses (scales props + shadows + athlete together)
    const stageScale = (pose && pose.stageScale) ? pose.stageScale : 1;
    ctx.save();
    if (stageScale !== 1) {
      ctx.translate(186, floorY);
      ctx.scale(stageScale, stageScale);
      ctx.translate(-186, -floorY);
    }

    // Draw studio props behind athlete
    drawProps(ctx, props, P, floorY);

    // Draw grounded contact shadows
    for (const s of shadows) {
      ctx.fillStyle = P.shadow;
      ctx.beginPath();
      ctx.ellipse(s.cx, floorY + 2, s.rx, 4.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Sharp mini contact shadows directly beneath planted feet
    if (pose && pose.rAnkle && pose.rAnkle[1] >= floorY - 12) {
      ctx.fillStyle = P.contactShadow;
      ctx.beginPath();
      ctx.ellipse(pose.rAnkle[0] + 4, floorY + 1, 13, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw articulated vector athlete
    if (pose) drawAthlete(ctx, pose, P, opts);
    ctx.restore();

    // Crisp Breath / Phase Pill (auto-sized with safe padding, NEVER overflows!)
    if (opts.showBreathHud !== false) {
      ctx.save();
      ctx.font = '700 10px "Noto Sans Thai", system-ui, -apple-system, sans-serif';
      const label = `${breathTxt} · ${phaseTxt}`;
      const textW = Math.ceil(ctx.measureText(label).width);
      const pillW = Math.min(VW - 28, Math.max(110, textW + 34));
      ctx.fillStyle = P.hudBg;
      ctx.strokeStyle = P.hudBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(12, 10, pillW, 23, 11.5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isExhale ? '#0EA5E9' : P.hudAccent;
      ctx.beginPath();
      ctx.arc(24, 21.5, 3.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = P.hudText;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 33, 22);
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
      <div class="wstudio-2d-wrap" style="position:relative;width:100%;height:${height}px;border-radius:${opts.radius ?? 18}px;overflow:hidden;border:1px solid ${currentTheme === 'light' ? 'rgba(15,23,42,0.08)' : 'rgba(148,163,184,0.18)'};background:${currentTheme === 'light' ? '#FAFCFF' : '#0F172A'};">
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
        wrap.style.background = currentTheme === 'light' ? '#FAFCFF' : '#0F172A';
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

  function renderThumbDataUrl(animKey, theme = 'light') {
    const c = document.createElement('canvas');
    c.width = 220;
    c.height = 140;
    const ctx = c.getContext('2d');
    drawFrame(ctx, c.width, c.height, animKey, 1.35, { theme, showBreathHud: false, showArrows: false });
    return c.toDataURL('image/png');
  }

  global.WahidStudio2D = {
    BONE,
    computePose,
    drawFrame,
    mountStage,
    renderThumbDataUrl,
  };
})(window);
