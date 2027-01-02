// WebGL2 and Canvas2D renderers for brand/conversation horizon glow
  function createBrandHorizonGLRenderer(canvas) {
    const gl = canvas?.getContext?.('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false }) || null;
    if (!gl || gl.isContextLost?.()) return null;
    let prog = null, u = {};
    const free = () => { if (prog) gl.deleteProgram(prog); prog = null; };
    function build() {
      free();
      const built = linkGlProgram(gl, GLOW_VERT_SHADER, HORIZON_FRAGMENT_SHADER, 'uRes,uDpr,uTime,uDark,uReach,uIntensity,uPresence,uPrism,uSurge,uSpeed,uSpectrum,uSemantic,uPre0,uPre1,uSpecModes'.split(',').concat(_HG3.map(_uCap)));
      prog = built.prog; u = built.u;
    }
    try { build(); } catch { try { free(); } catch {} return null; }
    const { u1, u2, u3, u4 } = mkGlU(gl);
    return {
      mode: 'webgl2', build, isContextLost: () => !!(gl.isContextLost?.()),
      clear() { if (!prog || gl.isContextLost?.()) return; gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); },
      draw(w, h, dpr, timeSec, dark, intensity, presence, reach = DEFAULT_HORIZON_AURA.reach, prism = 0, surge = 0, speed = 1, spectrumCode = 0, semanticCode = 0) {
        if (!prog || gl.isContextLost?.()) return;
        const hu = computeHorizonUniforms(dark, presence, prism, surge, speed, spectrumCode, semanticCode);
        gl.viewport(0, 0, w, h); gl.useProgram(prog);
        u2(u.uRes, w, h); u1(u.uDpr, dpr); u1(u.uTime, timeSec);
        u1(u.uDark, dark ? 1 : 0); u1(u.uReach, reach); u1(u.uIntensity, intensity);
        u1(u.uPresence, presence); u1(u.uPrism, prism); u1(u.uSurge, surge);
        u1(u.uSpeed, speed); u1(u.uSpectrum, spectrumCode); u1(u.uSemantic, semanticCode);
        u4(u.uPre0, hu.pre0); u4(u.uPre1, hu.pre1); u4(u.uSpecModes, hu.modes);
        for (const k of _HG3) u3(u[_uCap(k)], hu[k]);
        glClearDraw(gl);
      },
      dispose(keep) { glDispose(gl, free, keep); },
    };
  }
  const _T2D_LA = [217, 119, 6, -37, -36, 3];
  const _T2D_SEM = { 1: [[242, 184, 75, 8, 28, 47], _T2D_LA], 2: [[217, 88, 93, -41, -28, -25], [220, 38, 38, -62, -10, -8]], 3: [[80, 190, 147, 12, 8, 105], [5, 150, 105, -3, -18, 94]] };
  const _T2D_SPC = { 5: [[158, 168, 185, 58, 56, 52], [68, 81, 102, 38, 40, 43]], 4: [[209, 139, 51, 33, 45, 24], _T2D_LA], 3: [[112, 92, 209, 69, 51, 36], [124, 58, 237, -45, 12, -8]], 2: [[49, 134, 255, 43, 64, -3], [37, 99, 235, -35, 33, -36]] };
  function sampleHorizonTone2D(spectrumCode, semanticCode, dark, phase, out) {
    const w = 0.5 + 0.5 * M.sin(phase * TAU);
    const ev = (t) => { out[0] = t[0] + t[3] * w; out[1] = t[1] + t[4] * w; out[2] = t[2] + t[5] * w; return out; };
    const sk = semanticCode === 1 ? 1 : semanticCode === 2 ? 2 : semanticCode >= 3 ? 3 : 0;
    if (sk) return ev(_T2D_SEM[sk][dark ? 0 : 1]);
    if (_wp?.c) {
      const f = (phase - M.floor(phase)) * 4, i = f | 0, u = f - i, a = _wp.c[i], b = _wp.c[(i + 1) & 3];
      const k = !dark && a[0] * .2126 + a[1] * .7152 + a[2] * .0722 > .76 ? 194 : 255;
      for (let j = 0; j < 3; j++) out[j] = (a[j] + (b[j] - a[j]) * u) * k;
      return out;
    }
    if (spectrumCode === 6) return horizonPrismRgb(phase, out, 2);
    if (spectrumCode === 1) return dark ? horizonPrismRgb(phase, out, 3) : ev([194, 89, 52, -28, 16, -22]);
    const st = _T2D_SPC[spectrumCode];
    return st ? ev(st[dark ? 0 : 1]) : horizonPrismRgb(phase, out, dark);
  }
  const _2D_SD = [92, 198, 252], _2D_SL = [37, 99, 235], _2D_CD = [214, 238, 255], _2D_CL = [2, 132, 199], _2D_LB = [46, 92, 235], _2D_DB = [32, 85, 202];
  function createBrandHorizon2DRenderer(canvas) {
    const ctx = canvas?.getContext?.('2d') || null;
    if (!ctx) return null;
    let image = null, pixels = null;
    const prismRgb = [0, 0, 0], surgeRgb = [0, 0, 0], bC = [0, 0, 0], dC = [0, 0, 0];
    const ensureImage = (w, h) => { if (!image || image.width !== w || image.height !== h) { image = ctx.createImageData(w, h); pixels = new Uint32Array(image.data.buffer); } };
    const mx3 = (a, b, t) => { for (let j = 0; j < 3; j++) a[j] += (b[j] - a[j]) * t; };
    return {
      mode: '2d', build() {},
      clear() {
        if (isFn(ctx.clearRect)) ctx.clearRect(0, 0, canvas.width || 0, canvas.height || 0);
        else if (canvas.width > 0 && canvas.height > 0) { ensureImage(canvas.width, canvas.height); pixels.fill(0); ctx.putImageData(image, 0, 0); }
      },
      draw(w, h, dpr, tS, dk, it, pr, rch = DEFAULT_HORIZON_AURA.reach, pm = 0, sg = 0, spd = 1, sC = 0, seC = 0) {
        if (!w || !h) return;
        ensureImage(w, h); pixels.fill(0);
        const { max, min, sin, exp, pow, round, abs, floor, sqrt, log } = M;
        const c255 = (v) => round(min(255, max(0, v))) & 255, sT = (d, p, o) => sampleHorizonTone2D(sC, seC, d, p, o);
        const rE = max(.01, rch), stS = 1 + .08 * (spd - 1), sUp = max(0, sg);
        const eP = sC === 5 ? pm * .28 : pm, hP = eP > 1e-4, hS = abs(sg) > 1e-4, cM = sC > 0 || seC > 0 || !!_wp;
        const dS = max(.5, dpr), cW = w / dS, cH = h / dS, st = max(1, round(dpr));
        const ePL = dk ? pr : pow(_c01(pr), .68), wGL = dk ? 1 : (1.02 + .6 * _c01(it)), dBM = dk ? (.68 + .56 * _c01(it)) : 1;
        const cv = dk && _convMode, foc = cv ? smooth((pr - .06) / .46) : 1, isP = sC === 0 && !_wp, wT = [1.14, .94, .66];
        const sp0 = sg > 1e-4 ? min(1, sg) : 0, cp0 = sg < -1e-4 ? min(1, -sg) : 0;
        const sE = sp0 ? sin(sp0 * M.PI) * (1 - .32 * sp0) : 0, fY0 = sp0 ? 1.15 * (1 - pow(1 - sp0, 1.45)) : 0;
        const cE = cp0 ? sin(cp0 * M.PI) * (1 - .28 * cp0) : 0, p1c = cp0 ? pow(1 - cp0, 1.35) : 1, rR0 = .04 + .43 * (1 - p1c), sY0 = .7 * p1c + .04;
        for (let py = 0; py < h; py += st) {
          const uY = 1 - py / h, yN = uY / rE;
          if (yN > 1.48 + .25 * sUp) continue;
          const ps = 1 / (.55 + uY), gB = cH * log(.55 + uY);
          for (let px = 0; px < w; px += st) {
            const uX = px / w, cX0 = px / dS, wA = sin(uX * 5.2 - tS * .68), wB = sin(uX * 8.6 + tS * .46 + 1.4);
            const ct = .5 + .32 * wA + .18 * wB, jt = (valueNoise(cX0 / 220 + tS * .18, tS * .11) - .5) * .68 + (wA * .65 + wB * .35) * .24;
            const hJ = max(0, yN + .25 * stS * jt), eX = smooth(uX / (cv ? .16 : .3)) * (1 - smooth((uX - (cv ? .84 : .7)) / (cv ? .16 : .3)));
            const xD = (abs(uX - .5) - .33) / .14, eFd = cv ? (.56 + .44 * eX) * (1 + .16 * exp(-xD * xD)) : .35 + .65 * eX;
            const gV = cv ? (.76 * exp(-hJ * hJ * (2.75 + .7 * foc)) + .24 * exp(-hJ * 2.2)) * (.78 + .4 * ct) * eFd : exp(-hJ * hJ * 4) * (.76 + .42 * ct) * eFd;
            let fd = dk ? min(1, gV * 1.12 * dBM * pr) : min(1, gV * 1.12);
            if (!hS && (dk ? fd < .008 : fd * ePL < .008)) continue;
            const mS = .5 + .5 * sin(uX * 3.2 + tS * .48), xEq = uX + .055 * sin(uX * TAU);
            const pP = cv ? xEq * (isP ? .78 : 1.05) - tS * .11 + (isP ? .06 : 0) + .31 * valueNoise(uX * 2.5 + 1.7 + tS * .06, yN * 1.4 - tS * .1) + .24 * yN + .1 * jt : uX * 1.18 - tS * .18 + .28 * valueNoise(uX * 3.1 + 1.7, yN * 1.6 - tS * .12) + .14 * yN;
            if (dk) {
              if (cM) sT(true, (cv ? xEq * .85 : uX * .8) + tS * .12, bC);
              else { bC[0] = 49 + 43 * mS; bC[1] = 134 + 64 * mS; bC[2] = 255 - 3 * mS; }
            } else {
              if (cM) { sT(false, pP, prismRgb); sT(false, uX * .5 + tS * .08, bC); }
              else { horizonPrismRgb(pP, prismRgb, false); bC[0] = 37 - 35 * mS; bC[1] = 99 + 33 * mS; bC[2] = 235 - 36 * mS; }
              const cL = .48 + .52 * smooth((jt + .24) / .5), e2 = cM ? eP : pm, dW = min(.94, (.48 + .46 * e2) * (.58 + .42 * cL)), dm = min(.9, .26 + e2 * .64);
              for (let j = 0; j < 3; j++) { dC[j] = (cM ? bC[j] * .86 : _2D_DB[j]) * (1 - dm) + prismRgb[j] * .92 * dm; bC[j] += (prismRgb[j] - bC[j]) * dW; }
            }
            let dBt = 0;
            if (hP || hS) {
              if (dk && hP) {
                sT(true, cv ? pP : pP + .18, prismRgb);
                if (cv) {
                  const bL = bC[0] * .2126 + bC[1] * .7152 + bC[2] * .0722, pM = smooth(eP);
                  const wC = _c01((prismRgb[0] - max(prismRgb[2], isP ? prismRgb[1] * .82 : 0)) / 155) * smooth((pM - .04) / .48);
                  for (let j = 0; j < 3; j++) bC[j] = (bC[j] + (bL * wT[j] - bC[j]) * wC) * (1 - pM) + prismRgb[j] * pM;
                } else mx3(bC, prismRgb, min(.92, (.35 + .65 * eP) * smooth((fd - .04) / .32) * (1 - .18 * smooth((fd - .72) / .27)) * (.62 + .38 * smooth((jt + .24) / .5))));
              }
              if (sp0) {
                const xR = (uX - .5) * 2, xS = smooth(uX / .22) * (1 - smooth((uX - .78) / .22)), dy = yN - (fY0 - .15 * xR * xR + .06 * jt);
                const ar = (dy >= 0 ? exp(-dy * dy * 24) : exp(-dy * dy * 5.2)) * sE * xS;
                fd = min(1, fd + ar * .52 * (dk ? pr : 1));
                sT(dk, pP + dy * 1.3 - sp0 * .35, surgeRgb);
                const wA0 = min(.88, ar * .82), sb = dk ? _2D_SD : _2D_SL;
                for (let j = 0; j < 3; j++) bC[j] += ((cM ? surgeRgb[j] : sb[j]) * .34 + surgeRgb[j] * .66 - bC[j]) * wA0;
                dBt += ar * .58 * (dk ? pr : 1);
              } else if (cp0) {
                const rx = abs(uX - .5), dr = (rx - rR0) / .135, dsy = yN - sY0;
                const ch = (exp(-dr * dr) + .32 * (1 - cp0) * expClamp(rx * rx * 18)) * exp(-dsy * dsy * 13.5) * (1 - smooth((yN - 1.05) / .3)) * cE;
                fd = min(1, fd + ch * .46 * (dk ? pr : 1));
                sT(dk, uX * 1.5 + rx * 2 - cp0 * .35, surgeRgb);
                const wC0 = min(.88, ch * .84), cb = dk ? _2D_CD : _2D_CL, cw = dk ? .78 : .55;
                for (let j = 0; j < 3; j++) bC[j] += ((cM ? surgeRgb[j] : cb[j] * cw + surgeRgb[j] * (1 - cw)) - bC[j]) * wC0;
                dBt += ch * .42 * (dk ? pr : 1);
              }
            }
            if (dk ? fd < .008 : fd * ePL < .008) continue;
            const gx = (cX0 - cW * .5) * ps, gy = gB + 10 * sin(gx * .007 + tS * .42) - tS * 1.4;
            const cX = gx / 7 - floor(gx / 7) - .5, cY = gy / 7 - floor(gy / 7) - .5, dt0 = sqrt(cX * cX + cY * cY);
            const bd = min(1, smooth((fd - .25) / .25) * (1 - smooth((fd - .72) / .26)) + dBt);
            let fA, dA, R, G, B;
            if (dk) {
              dA = dt0 < .26 ? (1 - smooth((dt0 - .12) / .14)) * bd * .65 : 0; fA = fd * .48;
              const dL = sC === 5 ? 36 : 56;
              R = c255(bC[0] + dA * (sC === 5 ? 36 : 72)); G = c255(bC[1] + dA * dL); B = c255(bC[2] + dA * (sC === 5 ? 38 : 24));
            } else {
              fA = min(.84, fd * .66 * wGL * ePL);
              dA = dt0 < .24 ? min(.88, (1 - smooth((dt0 - .14) / .1)) * bd * (.52 + .44 * sqrt(fA)) * ePL) : 0;
              const hL = .24 * smooth((fd - .65) / .35), cA = fA + dA * (1 - fA);
              if (cA <= .002) continue;
              const wF = (fA * (1 - dA)) / cA, wD = dA / cA, c3 = (j) => c255((bC[j] * (1 - hL) + (cM ? bC[j] * .85 : _2D_LB[j]) * hL) * wF + dC[j] * wD);
              R = c3(0); G = c3(1); B = c3(2);
            }
            const A = round(_c01(fA + dA * (1 - fA)) * 255) & 255;
            if (A === 0) continue;
            const pk = LITTLE_ENDIAN ? ((A << 24) | (B << 16) | (G << 8) | R) >>> 0 : ((R << 24) | (G << 16) | (B << 8) | A) >>> 0;
            for (let sy = 0; sy < st && py + sy < h; sy++) for (let sx = 0, ro = (py + sy) * w + px; sx < st && px + sx < w; sx++) pixels[ro + sx] = pk;
          }
        }
        ctx.putImageData(image, 0, 0);
      },
      dispose() {},
    };
  }
