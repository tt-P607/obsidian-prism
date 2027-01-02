// High-level glyph field controller, DPR/sleep gating, and zone lifecycle
  function createGlyphField(canvas, columns, rows, waves, options) {
    columns = clampDim(columns);
    rows = clampDim(rows);
    const renderer = (columns > 0 && rows > 0)
      ? pickRen(canvas, options, () => createWebGL2Renderer(canvas, columns, rows), () => create2DRenderer(canvas, columns, rows))
      : null;
    const isGpuMod = !!(renderer && (renderer.gpuIdleMod || renderer.mode === 'webgl2' || renderer.mode === 'worker-webgl2'));
    const { cellWidth, cellHeight } = RIPPLE;
    let cells = 0, glow, patch, glyphs, edge, mask, breathSin, breathCos, wasLit, colClouds;
    let lastIdleRefreshMs = -Infinity, lastIdleDark = null, lastIdleAlphaScale = -1;
    const cloudColumns = new Map();
    const nebulaState = [0, 1, 2].map(() => ({ x: 0, y: 0, radius: 1, strength: 0, hue: 0 }));
    const effective = { dark: true, ink: [0, 0, 0], wave: [0, 0, 0], fontFamily: 'monospace', aura: null, nebula: nebulaState, prismStrength: 1, auraPhase: 0, ambientIntensity: 1, spectrumCode: 0, alphaScale: 1, nebulaLiftScale: 1, auraLiftScale: 1, cloudDriftPx: 0, breathSinW: 0, breathCosW: 1 };
    let lastNebulaEnabled = true, instanceZones = normalizeZones(options && options.calmZones);
    let appliedKey = null, lastZonesRef = null, lastZonesNormalized = [];
    let lastTick = -1, lastDrift = -1, lastDraw = -Infinity, glowing = false, prismBurst = 0, stale = true;
    function initGrid(cN, rN) {
      columns = clampDim(cN); rows = clampDim(rN); cells = columns * rows;
      glow = f32(cells); patch = f32(cells); glyphs = u8(cells);
      edge = f32(cells); mask = f32(cells);
      breathSin = f32(cells); breathCos = f32(cells); wasLit = u8(cells);
      colClouds = new Array(M.max(0, columns));
      cloudColumns.clear();
      appliedKey = null; lastTick = -1; lastDrift = -1; lastIdleRefreshMs = -Infinity; glowing = false; stale = true;
      const featherCols = M.max(1, columns * RIPPLE.edgeFeather), featherRows = M.max(1, rows * RIPPLE.edgeFeather);
      for (let row = 0; row < rows; row++) {
        const y = row * cellHeight + cellHeight / 2;
        const ey = smooth((M.min(row, rows - 1 - row) + 0.5) / featherRows);
        const rowBase = row * columns;
        for (let column = 0; column < columns; column++) {
          const cell = rowBase + column, x = column * cellWidth + cellWidth / 2;
          patch[cell] = patchClear(x, y);
          const ex = smooth((M.min(column, columns - 1 - column) + 0.5) / featherCols);
          edge[cell] = mask[cell] = ex * ey;
          const phase = fractalNoise(x / RIPPLE.breathScale + 53, y / RIPPLE.breathScale + 71) * TAU * 1.7;
          breathSin[cell] = M.sin(phase); breathCos[cell] = M.cos(phase);
        }
      }
    }
    initGrid(columns, rows);
    function applyZones(list) {
      const key = zonesKey(list);
      if (key === appliedKey) return;
      appliedKey = key;
      for (let row = 0; row < rows; row++) {
        const y = row * cellHeight + cellHeight / 2;
        for (let column = 0; column < columns; column++) {
          const cell = row * columns + column;
          const x = column * cellWidth + cellWidth / 2;
          let calm = 1;
          for (let i = 0; i < list.length; i++) {
            const z = list[i];
            const dx = M.max(z.x - x, 0, x - (z.x + z.w));
            const dy = M.max(z.y - y, 0, y - (z.y + z.h));
            const signed = dx > 0 || dy > 0
              ? M.sqrt(dx * dx + dy * dy)
              : -M.min(x - z.x, z.x + z.w - x, y - z.y, z.y + z.h - y);
            if (signed >= z.feather) continue;
            const inset = z.feather * 0.35;
            const t = smooth((signed + inset) / (z.feather + inset));
            const f = z.alpha + (1 - z.alpha) * t;
            if (f < calm) calm = f;
          }
          mask[cell] = edge[cell] * calm;
        }
      }
      stale = true;
    }
    function resolveZones(palette) {
      const source = palette && isA(palette.calmZones) ? palette.calmZones : null;
      if (!source) return instanceZones;
      if (source !== lastZonesRef) {
        lastZonesRef = source;
        lastZonesNormalized = normalizeZones(source);
      }
      return lastZonesNormalized;
    }
    const unbindCtx = bindCtxEv(canvas, (e) => { e?.preventDefault?.(); try { options?.onContextLost?.(e); } catch {} }, () => { try { renderer?.build?.(); } catch {} stale = true; });
    function tickAt(now, still) {
      return still ? 0 : M.floor((now / 1000) * RIPPLE.changeRate);
    }
    function cloudColumn(absolute) {
      let col = cloudColumns.get(absolute);
      if (!col) {
        col = f32(rows);
        for (let row = 0; row < rows; row++) {
          col[row] = cloudClear(absolute * cellWidth + cellWidth / 2, row * cellHeight + cellHeight / 2);
        }
        cloudColumns.set(absolute, col);
      }
      return col;
    }
    function prepareEffective(palette, seconds, still) {
      const dark = palette.dark !== false;
      const rawSpec = palette.spectrum ?? palette.accentTone ?? palette.accent;
      const specCode =
        rawSpec !== undefined && rawSpec !== null
          ? resolveHorizonSpectrumCode(rawSpec)
          : detectHostSpectrumCode(canvas, dark);
      const cl01 = (v, d) => (v !== undefined ? clampFinite(v, 1, 0, 1) : d);
      const ambient = cl01(palette.ambientIntensity, 1);
      const ink = palette.ink || [146, 148, 156];
      const wave = palette.wave || [214, 218, 228];
      const useCoolLightMix = !dark && (specCode === 0 || specCode === 2);
      const mix = useCoolLightMix ? RIPPLE.lightCoolMix : 0;
      for (let i = 0; i < 3; i++) {
        effective.ink[i] = M.round(ink[i] + (RIPPLE.lightInkCool[i] - ink[i]) * mix);
        effective.wave[i] = M.round(wave[i] + (RIPPLE.lightWaveCool[i] - wave[i]) * mix * 0.65);
      }
      const c = palette.conv === true;
      effective.dark = dark;
      effective.fontFamily = palette.fontFamily || 'monospace';
      effective.aura = ambient <= 0.001 ? null : (palette.aura || null);
      effective.ambientIntensity = ambient;
      effective.spectrumCode = specCode;
      effective.alphaScale = cl01(palette.alphaScale, c ? (ambient <= 0.001 ? 0 : 0.85) : 1);
      effective.nebulaLiftScale = cl01(palette.nebulaLiftScale, c ? 0.75 : 1);
      effective.auraLiftScale = cl01(palette.auraLiftScale, c ? 0.75 : 1);
      if (palette.nebula === false || ambient <= 0.001) {
        effective.nebula = null;
        lastNebulaEnabled = false;
      } else {
        effective.nebula = computeNebulaLobes(seconds, columns * cellWidth, rows * cellHeight, !!still, nebulaState);
        lastNebulaEnabled = true;
      }
      effective.prismStrength = clampFinite(palette.prismStrength ?? (palette.aura?.active ? palette.aura.strength : 1), 1, 0, 1) * ambient;
      const ph = isFin(Number(palette.auraPhase)) ? Number(palette.auraPhase) : seconds * 0.12;
      effective.auraPhase = ph - M.floor(ph);
      return effective;
    }
    const isFieldBusy = () => !!(waves?.active()) || glowing || prismBurst > 0;
    return {
      mode: renderer ? renderer.mode : 'none',
      isContextLost: () => !!(renderer?.isContextLost?.()),
      getBufferSize: () => (renderer?.getBufferSize ? renderer.getBufferSize() : { width: canvas?.width || 0, height: canvas?.height || 0 }),
      releaseBackingStore() { renderer?.releaseBackingStore?.(); },
      invalidate() { stale = true; },
      resize(nextCols, nextRows, nextWaves, nextDpr) {
        if (nextWaves) waves = nextWaves;
        const nc = clampDim(nextCols), nr = clampDim(nextRows);
        if (!isFn(renderer?.resize) || nc <= 0 || nr <= 0) return false;
        if (nc === columns && nr === rows) {
          if (renderer.mode === 'worker-webgl2' && nextDpr) renderer.resize(nc, nr, nextDpr);
          stale = true;
          return true;
        }
        if (!renderer.resize(nc, nr, nextDpr)) return false;
        initGrid(nc, nr);
        return true;
      },
      setCalmZones(zones) {
        instanceZones = normalizeZones(zones);
        stale = true;
      },
      busy: isFieldBusy,
      isSettled: () => !isFieldBusy(),
      triggerLiftoffBurst(normX = 0.5, normY = 0.62) {
        if (!isFn(waves?.disturb) || columns <= 0 || rows <= 0) return false;
        const col = clamp(M.round(clampFinite(normX, 0.5, 0, 1) * (columns - 1)), 0, columns - 1);
        const row = clamp(M.round(clampFinite(normY, 0.62, 0, 1) * (rows - 1)), 0, rows - 1);
        for (const [r, amplitudeScale, radiusScale, duration, frequency, delay] of [
          [row, 1.55, 1.45, 0.42, 6.4, 0],
          [M.max(0, row - 1), 1.28, 2.35, 0.56, 4.5, 0.035],
        ]) waves.disturb(col, r, { amplitudeScale, radiusScale, duration, frequency, ...(delay ? { delay } : null), loadWeight: 0.22 });
        prismBurst = 1;
        stale = true;
        return true;
      },
      triggerTideSwell() {
        if (!isFn(waves?.disturb) || columns <= 0 || rows <= 0) return false;
        const baseRow = M.max(0, rows - 1 - M.min(2, M.floor(rows * 0.06)));
        for (const [nx, delay, amplitudeScale, radiusScale, duration, frequency] of [
          [0.5, 0, 0.78, 1.32, 0.62, 3.2],
          [0.22, 0.07, 0.66, 1.18, 0.6, 3.1],
          [0.78, 0.14, 0.66, 1.18, 0.6, 3.1],
        ]) {
          waves.disturb(clamp(M.round(nx * (columns - 1)), 0, columns - 1), baseRow, {
            amplitudeScale, radiusScale, duration, frequency, delay, loadWeight: 0.16,
          });
        }
        stale = true;
        return true;
      },
      needsDraw(now, still) {
        if (isCanvasDocHidden(canvas)) return false;
        if (stale || isFieldBusy() || tickAt(now, still) !== lastTick) return true;
        if (still || !lastNebulaEnabled) return false;
        return M.abs(now - lastDraw) >= RIPPLE.nebulaFrameMs;
      },
      draw(now, palette, still) {
        if (columns <= 0 || rows <= 0 || isCanvasDocHidden(canvas)) return;
        const rawDt = lastDraw > -Infinity ? M.max(0, (now - lastDraw) / 1000) : 0;
        const stepBurst = () => {
          if (prismBurst > 0) {
            prismBurst = still ? 0 : prismBurst * M.exp(-M.max(0.016, rawDt) / 0.38);
            if (prismBurst < 0.015) prismBurst = 0;
          }
        };
        if (!renderer) {
          // 无渲染上下文时依然准确推进尾迹与爆发增益衰减，防止 busy() 永久卡 true
          if (!waves.active()) {
            glowing = false;
            prismBurst = 0;
          } else stepBurst();
          lastDraw = now;
          stale = false;
          return;
        }
        applyZones(resolveZones(palette || {}));
        const seconds = still ? 0 : now / 1000;
        const eff = prepareEffective(palette || {}, seconds, still);
        const burst = prismBurst;
        if (burst > 0) {
          eff.prismStrength = M.min(1.35, M.max(eff.prismStrength, 0.96) + 0.34 * burst);
        }
        const tick = tickAt(now, still);
        const waveActive = waves.active();
        const omega = (TAU / RIPPLE.breathPeriod) * seconds;
        const bs = M.sin(omega);
        const bc = M.cos(omega);
        eff.cloudDriftPx = seconds * RIPPLE.cloudDrift;
        eff.breathSinW = bs;
        eff.breathCosW = bc;
        const idleUploadGap = isGpuMod ? (RIPPLE.idleUploadMs || 500) : RIPPLE.nebulaFrameMs;
        const needIdleRefresh =
          stale ||
          tick !== lastTick ||
          eff.dark !== lastIdleDark ||
          eff.alphaScale !== lastIdleAlphaScale ||
          !isGpuMod ||
          M.abs(now - lastIdleRefreshMs) >= idleUploadGap;
        const curDpr = renderer.mode === 'worker-webgl2'
          ? (renderer.getBufferSize?.().dpr || 1)
          : canvas.width / (columns * cellWidth);

        if (isGpuMod && !needIdleRefresh && !waveActive && !glowing && burst <= 0) {
          renderer.draw(eff, curDpr, false);
          lastDraw = now;
          return;
        }

        if (tick !== lastTick) {
          for (let row = 0; row < rows; row++) {
            for (let column = 0; column < columns; column++) {
              glyphs[row * columns + column] = glyphIndex(column, row, tick);
            }
          }
        }
        const needCpuCloud = !isGpuMod || waveActive || glowing || burst > 0;
        const drift = needCpuCloud ? M.floor((seconds * RIPPLE.cloudDrift) / cellWidth) : 0;
        if (needIdleRefresh) {
          if (needCpuCloud) for (const abs of cloudColumns.keys()) if (abs < drift) cloudColumns.delete(abs);
          lastIdleRefreshMs = now;
          lastIdleDark = eff.dark;
          lastIdleAlphaScale = eff.alphaScale;
        }
        const decay = still
          ? 0
          : (rawDt > 0 ? M.exp(-rawDt / RIPPLE.glowDecay) : (waveActive ? 1 : 0.88));
        const idleAlpha = eff.dark ? RIPPLE.idleAlphaDark : RIPPLE.idleAlphaLight;
        const themeScale = (eff.dark ? 1 : RIPPLE.lightAlphaScale) * eff.alphaScale;
        const breathHalf = RIPPLE.breathDepth * 0.5;
        const cap = RIPPLE.waveAlphaCap;
        const slopeScaleSq = RIPPLE.prismSlopeScale * RIPPLE.prismSlopeScale;
        const prismThreshold = M.min(0.95, M.max(0, RIPPLE.prismThreshold * (1 - 0.38 * burst)));
        const prismThSq = prismThreshold * prismThreshold;
        const crestScale = 0.78 + 0.34 * burst;
        const bandScale = RIPPLE.prismBands / TAU;
        const invCap = 1 / cap;
        const inv2CellW = 1 / (2 * cellWidth);
        const inv2CellH = 1 / (2 * cellHeight);
        const invPrismSpan = 1 / M.max(1e-4, 1 - prismThreshold);
        const idleThemeScale = idleAlpha * themeScale;
        const height = waves.height;
        const { data } = renderer;
        if (needCpuCloud) {
          if (!isGpuMod) {
            for (let c = 0; c < columns; c++) colClouds[c] = cloudColumn(c + drift);
            lastDrift = drift;
          } else if (drift !== lastDrift) {
            colClouds.fill(null);
            lastDrift = drift;
          }
        }
        let brightest = 0;
        const qA = (a, t) => (a < t ? 0 : a >= 1 ? 255 : (a * 255 + 0.5) | 0);
        for (let row = 0; row < rows; row++) {
          const rowBase = row * columns;
          const hasAbove = row > 0;
          const hasBelow = row < rows - 1;
          for (let column = 0; column < columns; column++) {
            const cell = rowBase + column;
            const here = height[cell];
            const prevG = glow[cell];
            if (here === 0 && prevG === 0) {
              if (!needIdleRefresh && wasLit[cell] === 0) continue;
              wasLit[cell] = 0;
              let alpha;
              if (isGpuMod) {
                alpha = idleThemeScale * mask[cell];
              } else {
                const breath = 1 - breathHalf * (1 + bs * breathCos[cell] + bc * breathSin[cell]);
                alpha = idleThemeScale * colClouds[column][row] * breath * mask[cell];
              }
              const at = cell << 2;
              data[at] = glyphs[cell];
              data[at + 1] = qA(alpha, isGpuMod ? 0.001 : INVISIBLE_ALPHA);
              data[at + 2] = 0;
              data[at + 3] = 0;
              continue;
            }
            const breath = 1 - breathHalf * (1 + bs * breathCos[cell] + bc * breathSin[cell]);
            const strength = here === 0 ? 0 : fTanh(RIPPLE.waveGain * (here < 0 ? -here : here));
            const decayed = prevG * decay;
            const shown = decayed > strength ? decayed : strength;
            const lit = shown < 0.01 ? 0 : shown;
            glow[cell] = lit;
            wasLit[cell] = lit > 0 ? 1 : 0;
            let alpha = isGpuMod && lit === 0 ? idleAlpha : idleAlpha * (colClouds[column] || (colClouds[column] = cloudColumn(column + drift)))[row] * breath;
            let packed = 0;
            let waveMix = strength;
            if (lit > 0) {
              if (lit > brightest) brightest = lit;
              const rawRatio = (patch[cell] * (lit * RIPPLE.glowAlpha + strength * RIPPLE.waveAlpha)) * invCap;
              alpha += cap * fTanh(rawRatio);
              const sBoost = strength * 1.15;
              const lBoost = lit * 0.42;
              const mixRaw = sBoost > lBoost ? sBoost : lBoost;
              waveMix = mixRaw > 1 ? 1 : mixRaw;
              const left = column > 0 ? height[cell - 1] : here;
              const right = column < columns - 1 ? height[cell + 1] : here;
              const above = hasAbove ? height[cell - columns] : here;
              const below = hasBelow ? height[cell + columns] : here;
              const gx = (right - left) * inv2CellW;
              const gy = (below - above) * inv2CellH;
              const s2 = (gx * gx + gy * gy) * slopeScaleSq;
              let g = strength * crestScale;
              if (s2 > g * g && s2 > prismThSq) g = M.sqrt(s2);
              if (g > prismThreshold) {
                const amt = smooth((g - prismThreshold) * invPrismSpan);
                const level = M.round(amt * PRISM_LEVELS);
                if (level > 0) {
                  let hue = M.atan2(gy, gx + 1e-6) * bandScale + fTanh(here * 2.4) * 0.3;
                  hue -= M.floor(hue);
                  packed = (level << 5) | (M.floor(hue * HUE_LEVELS) & 31);
                }
              }
            }
            alpha *= mask[cell] * themeScale;
            const at = cell << 2;
            data[at] = glyphs[cell];
            data[at + 1] = qA(alpha, isGpuMod && lit === 0 ? 0.001 : INVISIBLE_ALPHA);
            data[at + 2] = lit > 0 ? M.max(1, (waveMix * 255 + 0.5) | 0) : 0;
            data[at + 3] = packed;
          }
        }
        renderer.draw(eff, curDpr, true);
        stepBurst();
        glowing = brightest > 0;
        if (!glowing && !waves.active()) {
          glow.fill(0);
          prismBurst = 0;
        }
        lastTick = tick;
        lastDraw = now;
        stale = false;
      },
      dispose(keep) {
        unbindCtx();
        if (renderer) renderer.dispose(keep);
      },
    };
  }
