// Ch32 Holiday Snow Coverage Sampler & Offscreen Mist/Dust Shed Particle Engine.
// Loaded alongside src/runtime/holiday-snow-enhancer.js (Ch32 bundle or Node CJS fallback).
(function (globalScope) {
  'use strict';

  const isFn = (value) => typeof value === 'function';
  const isObj = (value) => Boolean(value && typeof value === 'object');
  const isFiniteNum = Number.isFinite;

  const SHED_HEIGHT = 112;
  const SHED_RIDGE_Y = 16;
  const MAX_PARTICLES = 128;
  const TYPING_COOLDOWN_MS = 85;
  const BURST_COOLDOWN_MS = 260;
  const MIN_SNOW_LOAD = 0.04;
  const SAMPLE_COLUMNS = 64;

  const clamp01 = (value) => (isFiniteNum(value) ? Math.max(0, Math.min(1, value)) : 0);
  const weightSnowLoad = (globalCov, heightFactor) => clamp01(globalCov * (0.15 + 0.85 * heightFactor));

  const ZERO_COVERAGE = Object.freeze({
    globalLoad: 0,
    localLoad: 0,
    heightFactor: 0,
    effectiveLoad: 0,
    burstLoad: 0,
    activeXs: Object.freeze([]),
  });

  function measureSnowCoverage(overlayEl, caretRatio, customSampler) {
    if (isFn(customSampler)) {
      const res = customSampler(overlayEl, caretRatio);
      if (!isObj(res)) return ZERO_COVERAGE;
      const globalLoad = clamp01(Number(res.globalLoad));
      const heightFactor = clamp01(res.heightFactor !== undefined ? Number(res.heightFactor) : globalLoad);
      const weighted = weightSnowLoad(globalLoad, heightFactor);
      const localLoad = res.localLoad !== undefined ? clamp01(Number(res.localLoad)) : weighted;
      const effectiveLoad =
        res.effectiveLoad !== undefined
          ? clamp01(Number(res.effectiveLoad))
          : Math.max(localLoad * 0.55 + weighted * 0.45, weighted * 0.65);
      const burstLoad = res.burstLoad !== undefined ? clamp01(Number(res.burstLoad)) : weighted;
      return {
        globalLoad,
        localLoad,
        heightFactor,
        effectiveLoad,
        burstLoad,
        activeXs: Array.isArray(res.activeXs) ? res.activeXs : [],
      };
    }

    const hostCanvas = overlayEl?.querySelector?.('canvas');
    const canvasWidth = hostCanvas?.width | 0;
    const canvasHeight = hostCanvas?.height | 0;
    const hostCtx = canvasWidth >= 8 && canvasHeight >= 8 ? hostCanvas.getContext?.('2d') : null;
    if (!isFn(hostCtx?.getImageData)) return ZERO_COVERAGE;

    const bandStartY = Math.max(0, Math.floor(canvasHeight * 0.64));
    const bandEndY = Math.min(canvasHeight, Math.max(bandStartY + 1, Math.ceil(canvasHeight * 0.8)));
    const bandHeight = bandEndY - bandStartY;

    let pixelData;
    try {
      pixelData = hostCtx.getImageData(0, bandStartY, canvasWidth, bandHeight)?.data;
    } catch {
      return ZERO_COVERAGE;
    }
    if (!pixelData || pixelData.length < canvasWidth * bandHeight * 4) return ZERO_COVERAGE;

    const hasCaret = isFiniteNum(caretRatio);
    const caretU = hasCaret ? Math.max(0.05, Math.min(0.95, caretRatio)) : 0.5;
    const cols = Math.min(SAMPLE_COLUMNS, canvasWidth);
    const rowStep = bandHeight > 12 ? 2 : 1;
    const sampledRows = Math.max(1, Math.ceil(bandHeight / rowStep));

    let coveredCols = 0;
    let heightSum = 0;
    let localTotalCols = 0;
    let localCoveredCols = 0;
    let localHeightSum = 0;
    const activeXs = [];

    for (let col = 0; col < cols; col += 1) {
      const normX = (col + 0.5) / cols;
      const sampleX = Math.min(canvasWidth - 1, Math.floor(normX * canvasWidth));
      let brightPixels = 0;
      for (let row = 0; row < bandHeight; row += rowStep) {
        const offset = (row * canvasWidth + sampleX) * 4;
        if (pixelData[offset + 3] >= 28 && pixelData[offset] + pixelData[offset + 1] + pixelData[offset + 2] >= 420) {
          brightPixels += 1;
        }
      }
      const fillFrac = brightPixels / sampledRows;
      if (fillFrac > 0) {
        coveredCols += 1;
        heightSum += fillFrac;
        activeXs.push(normX);
      }
      if (hasCaret && Math.abs(normX - caretU) <= 0.12) {
        localTotalCols += 1;
        if (fillFrac > 0) {
          localCoveredCols += 1;
          localHeightSum += fillFrac;
        }
      }
    }

    if (!coveredCols) return ZERO_COVERAGE;

    const globalLoad = coveredCols / cols;
    const heightFactor = clamp01(heightSum / coveredCols);
    const weighted = weightSnowLoad(globalLoad, heightFactor);
    const localLoad =
      hasCaret && localTotalCols > 0
        ? weightSnowLoad(localCoveredCols / localTotalCols, localCoveredCols > 0 ? clamp01(localHeightSum / localCoveredCols) : 0)
        : weighted;

    return {
      globalLoad,
      localLoad,
      heightFactor,
      effectiveLoad: Math.max(localLoad * 0.55 + weighted * 0.45, weighted * 0.65),
      burstLoad: weighted,
      activeXs,
    };
  }

  function createSnowShedEngine({
    doc,
    rootEl,
    nowMs,
    getClampedDpr,
    isDestroyed,
    isSuspended,
    hasRawRaf,
    runRawRaf,
    cancelRawRaf,
    markInteraction,
    customSampler,
    getOverlayKeys,
    isOverlayVisible,
  }) {
    const particles = [];
    let canvas = null;
    let ctx = null;
    let activeShell = null;
    let width = 0;
    let dpr = 1;
    let rafId = 0;
    let prevTs = 0;
    let lastTypingMs = 0;
    let lastBurstMs = 0;
    let lastLoad = 0;
    let writeCursor = 0;
    let spriteThemeKey = '';
    let mistSprite = null;
    let dustSprite = null;

    function clear() {
      if (rafId && hasRawRaf()) cancelRawRaf(rafId);
      rafId = 0;
      canvas?.remove?.();
      canvas = null;
      ctx = null;
      activeShell = null;
      width = 0;
      prevTs = 0;
      writeCursor = 0;
      particles.length = 0;
    }

    function bakeRadialSprite(size, rgbCsv, stops) {
      const spriteCanvas = doc.createElement?.('canvas');
      if (!spriteCanvas) return null;
      spriteCanvas.width = size;
      spriteCanvas.height = size;
      const ctx2d = spriteCanvas.getContext?.('2d');
      if (ctx2d && isFn(ctx2d.createRadialGradient) && isFn(ctx2d.fillRect)) {
        const half = size / 2;
        const grad = ctx2d.createRadialGradient(half, half, 0, half, half, half);
        for (const [offset, alpha] of stops) grad.addColorStop(offset, `rgba(${rgbCsv},${alpha})`);
        ctx2d.fillStyle = grad;
        ctx2d.fillRect(0, 0, size, size);
      }
      return spriteCanvas;
    }

    function ensureSprites(isLight) {
      const nextKey = isLight ? 'light' : 'dark';
      if (spriteThemeKey === nextKey && mistSprite && dustSprite) return;
      spriteThemeKey = nextKey;
      mistSprite = bakeRadialSprite(32, isLight ? '164,196,228' : '220,236,255', [
        [0, 0.92],
        [0.28, 0.6],
        [0.58, 0.21],
        [0.82, 0.05],
        [1, 0],
      ]);
      dustSprite = bakeRadialSprite(12, isLight ? '148,184,220' : '236,244,255', [
        [0, 0.95],
        [0.45, 0.45],
        [1, 0],
      ]);
    }

    function pushParticle(particle) {
      if (particles.length < MAX_PARTICLES) {
        particles.push(particle);
      } else {
        particles[writeCursor] = particle;
        writeCursor = (writeCursor + 1) % MAX_PARTICLES;
      }
    }

    function pickSpawnX(targetWidth, isTyping, caretRatio, activeXs) {
      const clampX = (x) => Math.max(12, Math.min(targetWidth - 12, x));
      const hasCaret = isTyping && isFiniteNum(caretRatio);
      const targetU = hasCaret ? Math.max(0.05, Math.min(0.95, caretRatio)) : 0.5;
      if (activeXs?.length) {
        const nearbyXs = hasCaret && Math.random() < 0.8 ? activeXs.filter((u) => Math.abs(u - targetU) <= 0.16) : null;
        const candidates = nearbyXs?.length ? nearbyXs : activeXs;
        const pickedU = candidates[(Math.random() * candidates.length) | 0];
        return clampX(pickedU * targetWidth + (Math.random() - 0.5) * (targetWidth / SAMPLE_COLUMNS) * 1.6);
      }
      if (hasCaret && Math.random() < 0.78) {
        return clampX(targetU * targetWidth + (Math.random() + Math.random() - 1) * 90);
      }
      return 12 + Math.random() * Math.max(20, targetWidth - 24);
    }

    function spawnParticles(targetWidth, isTyping, caretRatio, coverage) {
      const load = isTyping ? coverage.effectiveLoad : coverage.burstLoad;
      const normLoad = clamp01((load - MIN_SNOW_LOAD) / (1 - MIN_SNOW_LOAD));
      const spreadScale = 0.72 + normLoad * 0.55;
      const sizeScale = 0.8 + normLoad * 0.55;
      const mistAlpha = 0.055 + normLoad * 0.115;

      let mistCount = 0;
      let dustCount = 0;
      let flakeCount = 0;
      if (isTyping) {
        if (load < 0.3) {
          mistCount = 2 + Math.round(normLoad * 5);
          dustCount = 3 + Math.round(normLoad * 8);
        } else if (load < 0.65) {
          const mid = (load - 0.3) / 0.35;
          mistCount = 4 + Math.round(mid * 4);
          dustCount = 6 + Math.round(mid * 6);
          flakeCount = 1 + (mid > 0.5 ? 1 : 0);
        } else {
          const high = Math.min(1, (load - 0.65) / 0.35);
          mistCount = 7 + Math.round(high * 5);
          dustCount = 10 + Math.round(high * 6);
          flakeCount = 2 + Math.round(high * 2);
        }
      } else {
        mistCount = Math.max(6, Math.round(6 + normLoad * 24));
        dustCount = Math.max(10, Math.round(10 + normLoad * 34));
        flakeCount = load >= 0.3 ? Math.round(3 + normLoad * 7) : 0;
      }

      const emitBatch = (count, kind, spec) => {
        for (let i = 0; i < count; i += 1) {
          pushParticle({
            x: pickSpawnX(targetWidth, isTyping, caretRatio, coverage.activeXs),
            y: SHED_RIDGE_Y + (Math.random() - 0.5) * (kind === 2 ? 3 : 4),
            kind,
            age: 0,
            phase: Math.random() * 6.283,
            vx: (Math.random() - 0.5) * spec[0] * spreadScale,
            vy: spec[1] + Math.random() * spec[2],
            radius: (spec[3] + Math.random() * spec[4]) * (kind ? 1 : sizeScale),
            alpha: (kind ? spec[5] + normLoad * spec[6] : mistAlpha * spec[5]) + Math.random() * spec[7],
            life: spec[8] + Math.random() * spec[9],
            sway: spec[10] + Math.random() * spec[11],
            freq: spec[12] + Math.random() * spec[13],
            drag: spec[14] + Math.random() * spec[15],
            gravity: spec[16] + Math.random() * spec[17],
          });
        }
      };

      emitBatch(mistCount, 0, [34, -6, 20, 10, 10, 0.78, 0, mistAlpha * 0.42, 0.52, 0.28, 6, 8, 2.8, 2.2, 1.9, 0.7, 18, 24]);
      emitBatch(dustCount, 1, [58, -8, 26, 0.6, 0.8, 0.32, 0.34, 0.18, 0.46, 0.32, 8, 10, 4.2, 3.3, 2.2, 1.2, 35, 40]);
      emitBatch(flakeCount, 2, [42, -12, 28, 1.4, 0.7, 0.45, 0.32, 0.12, 0.52, 0.3, 10, 10, 4, 2.6, 1.6, 0.7, 55, 40]);
    }

    function step(ts) {
      rafId = 0;
      if (isDestroyed() || isSuspended() || !hasRawRaf() || !canvas || !ctx || canvas.isConnected === false) {
        clear();
        return;
      }

      const dt = prevTs ? Math.min(0.05, Math.max(0.004, (ts - prevTs) / 1000)) : 0.016;
      const isLight = rootEl?.getAttribute?.('data-ag-cs-theme') === 'light';
      prevTs = ts;

      if (isFn(ctx.setTransform)) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, SHED_HEIGHT);
      ensureSprites(isLight);

      const canDrawSprites = Boolean(isFn(ctx.drawImage) && mistSprite && dustSprite);
      let aliveCount = 0;
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.life) continue;
        const damping = Math.exp(-p.drag * dt);
        p.vx *= damping;
        p.vy = p.vy * damping + p.gravity * dt;
        p.x += (p.vx + (p.sway ? Math.sin(p.age * p.freq + p.phase) * p.sway : 0)) * dt;
        p.y += p.vy * dt;
        if (p.y > SHED_HEIGHT + 24 || p.x < -32 || p.x > width + 32) continue;

        const progress = p.age / p.life;
        const remain = 1 - progress;
        const alpha = p.alpha * (p.age < 0.06 ? p.age / 0.06 : 1) * remain * remain;
        if (alpha > 0.005) {
          ctx.globalAlpha = alpha;
          if (canDrawSprites) {
            const isMist = p.kind === 0;
            const drawRadius = isMist ? p.radius * (0.7 + 0.9 * progress) : p.radius * (p.kind === 2 ? 2.1 : 1.9);
            ctx.drawImage(isMist ? mistSprite : dustSprite, p.x - drawRadius, p.y - drawRadius, drawRadius * 2, drawRadius * 2);
          } else if (isFn(ctx.beginPath) && isFn(ctx.arc) && isFn(ctx.fill)) {
            ctx.fillStyle = isLight ? '#94b8dc' : '#dcecff';
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.kind ? p.radius : p.radius * 0.4, 0, 6.2832);
            ctx.fill();
          }
        }
        particles[aliveCount++] = p;
      }

      particles.length = aliveCount;
      if (writeCursor >= aliveCount) writeCursor = 0;
      if (aliveCount > 0) rafId = runRawRaf(step);
      else clear();
    }

    function ensureCanvas(shellEl, nextWidth) {
      const nextDpr = getClampedDpr();
      if (canvas && ctx && activeShell === shellEl && canvas.isConnected !== false) {
        if (width !== nextWidth || dpr !== nextDpr) {
          width = nextWidth;
          dpr = nextDpr;
          canvas.width = Math.round(nextWidth * nextDpr);
          canvas.height = Math.round(SHED_HEIGHT * nextDpr);
          if (!isFn(ctx.setTransform) && nextDpr !== 1) ctx.scale?.(nextDpr, nextDpr);
        }
        return true;
      }
      canvas?.remove?.();
      canvas = null;
      ctx = null;
      const nextCanvas = doc.createElement('canvas');
      const nextCtx = nextCanvas?.getContext?.('2d');
      if (!nextCtx) return false;
      nextCanvas.className = 'ag-cs-snow-shed-cv';
      nextCanvas.width = Math.round(nextWidth * nextDpr);
      nextCanvas.height = Math.round(SHED_HEIGHT * nextDpr);
      if (!isFn(nextCtx.setTransform) && nextDpr !== 1) nextCtx.scale?.(nextDpr, nextDpr);
      shellEl.appendChild(nextCanvas);
      canvas = nextCanvas;
      ctx = nextCtx;
      activeShell = shellEl;
      width = nextWidth;
      dpr = nextDpr;
      return true;
    }

    function nodeContains(parent, child) {
      if (!parent || !child) return false;
      if (isFn(parent.contains)) return parent.contains(child);
      for (let node = child; node; node = node.parentElement || node.parentNode) {
        if (node === parent) return true;
      }
      return false;
    }

    function handleResize() {
      if (!canvas || !activeShell) return;
      const nextDpr = getClampedDpr();
      for (const overlayEl of getOverlayKeys()) {
        if (overlayEl.parentElement !== activeShell) continue;
        const nextWidth = overlayEl.getBoundingClientRect().width | 0;
        if (nextWidth >= 80 && (nextWidth !== width || nextDpr !== dpr)) ensureCanvas(activeShell, nextWidth);
        break;
      }
    }

    function trigger(scopeNode, shedOpts = null) {
      const now = nowMs();
      const isTyping = shedOpts?.mode === 'type';
      const inCooldown = isTyping ? now - lastTypingMs < TYPING_COOLDOWN_MS : now - lastBurstMs < BURST_COOLDOWN_MS;
      if (isDestroyed() || isSuspended() || !hasRawRaf() || inCooldown) return false;

      let targetOverlay = null;
      for (const overlayEl of getOverlayKeys()) {
        if (isOverlayVisible(overlayEl) && (!scopeNode || nodeContains(overlayEl.parentElement, scopeNode))) {
          targetOverlay = overlayEl;
          break;
        }
      }
      const shellEl = targetOverlay?.parentElement;
      if (!shellEl) return false;

      const coverage = measureSnowCoverage(targetOverlay, shedOpts?.caretRatio, customSampler);
      const load = isTyping ? coverage.effectiveLoad : coverage.burstLoad;
      lastLoad = load;
      if (load < MIN_SNOW_LOAD) return false;

      const targetWidth = targetOverlay.getBoundingClientRect().width | 0;
      if (targetWidth < 80 || !ensureCanvas(shellEl, targetWidth)) return false;

      markInteraction();
      if (isTyping) lastTypingMs = now;
      else lastBurstMs = now;
      spawnParticles(targetWidth, isTyping, shedOpts?.caretRatio, coverage);
      if (!rafId) {
        prevTs = 0;
        rafId = runRawRaf(step);
      }
      return true;
    }

    function dispose() {
      clear();
      mistSprite = null;
      dustSprite = null;
    }

    return {
      clear,
      handleResize,
      trigger,
      dispose,
      getMetrics() {
        return { shedActive: Boolean(canvas), particleCount: particles.length, snowLoad: lastLoad };
      },
    };
  }

  const api = { measureSnowCoverage, createSnowShedEngine };
  if (typeof module !== 'undefined') module.exports = api;
  globalScope.__agPrismSnowShedFx = api;
})(globalThis);
