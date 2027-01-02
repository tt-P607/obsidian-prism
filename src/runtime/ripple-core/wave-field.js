// Wave field simulation state, sources, impulses, and spatial grid
  function createWaveField(columns, rows, random = M.random) {
    columns = clampDim(columns);
    rows = clampDim(rows);
    const cells = columns * rows, height = f32(cells), velocity = f32(cells), speedSquared = f32(cells), speedFactor = f32(cells), damping = f32(cells);
    const seed = random() * 1000;
    const { cellWidth, cellHeight } = RIPPLE;
    const widthSquared = cellWidth * cellWidth;
    const heightSquared = cellHeight * cellHeight;
    const invW2 = 1 / widthSquared;
    const invH2 = 1 / heightSquared;
    const loadDecay = M.exp(-WAVE_STEP / RIPPLE.injectLoadDecay);
    const wakeLoadDecay = M.exp(-WAVE_STEP / 0.2);
    const knee = RIPPLE.heightKnee;
    const span = M.max(0.01, RIPPLE.heightCap - RIPPLE.heightKnee);
    const sources = [];
    let moving = false;
    let behind = 0;
    let load = 0;
    let wakeLoad = 0;
    let baseSpeedPrimed = false;
    let actC0 = columns;
    let actC1 = -1;
    let actR0 = rows, actR1 = -1, rExp = new Float64Array(32), cExp = new Float64Array(64);
    const setCell = (cell, col, row, noise) => {
      speedFactor[cell] = M.min(1.4, M.max(0.3, 1 + RIPPLE.turbulence * (noise - 0.5) * 3.2));
      const edge = M.min(col, row, columns - 1 - col, rows - 1 - row);
      const border = M.max(0, 1 - edge / RIPPLE.borderCells);
      damping[cell] = RIPPLE.damping + border * border * 12;
    };
    if (columns >= 32 && rows >= 16) {
      const gCols = M.ceil(columns / 2) + 1;
      const gRows = M.ceil(rows / 2) + 1;
      const coarse = f32(gCols * gRows);
      for (let gr = 0; gr < gRows; gr++) {
        const r = M.min(rows - 1, gr * 2);
        const ny = (r * cellHeight) / RIPPLE.turbulenceScale + seed;
        for (let gc = 0; gc < gCols; gc++) {
          const c = M.min(columns - 1, gc * 2);
          coarse[gr * gCols + gc] = fractalNoise((c * cellWidth) / RIPPLE.turbulenceScale + seed, ny);
        }
      }
      for (let row = 0; row < rows; row++) {
        const gr = row >> 1;
        const ty = (row & 1) * 0.5;
        const rowOff0 = gr * gCols;
        const rowOff1 = M.min(gRows - 1, gr + 1) * gCols;
        for (let column = 0; column < columns; column++) {
          const gc = column >> 1;
          const gc1 = M.min(gCols - 1, gc + 1);
          const tx = (column & 1) * 0.5;
          const n0 = coarse[rowOff0 + gc] + (coarse[rowOff0 + gc1] - coarse[rowOff0 + gc]) * tx;
          const n1 = coarse[rowOff1 + gc] + (coarse[rowOff1 + gc1] - coarse[rowOff1 + gc]) * tx;
          setCell(row * columns + column, column, row, n0 + (n1 - n0) * ty);
        }
      }
    } else {
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          setCell(
            row * columns + column,
            column,
            row,
            fractalNoise((column * cellWidth) / RIPPLE.turbulenceScale + seed, (row * cellHeight) / RIPPLE.turbulenceScale + seed)
          );
        }
      }
    }
    function primeFarBaseline() {
      if (baseSpeedPrimed) return;
      const far = RIPPLE.speedFar;
      for (let i = 0; i < cells; i++) {
        const s = far * speedFactor[i];
        const sq = s * s;
        if (sq > speedSquared[i]) speedSquared[i] = sq;
      }
      baseSpeedPrimed = true;
    }
    function boostSpeeds(column, row, reachPx, boost, falloff) {
      primeFarBaseline();
      const maxSq = reachPx * reachPx, rC = M.ceil(reachPx / cellWidth), rR = M.ceil(reachPx / cellHeight);
      const r0 = M.max(0, row - rR), r1 = M.min(rows - 1, row + rR), c0 = M.max(0, column - rC), c1 = M.min(columns - 1, column + rC);
      for (let r = r0; r <= r1; r++) {
        const dy = (r - row) * cellHeight, dy2 = dy * dy, rB = r * columns;
        for (let c = c0; c <= c1; c++) {
          const dx = (c - column) * cellWidth, d2 = dx * dx + dy2;
          if (d2 > maxSq) continue;
          const cell = rB + c, sp = (RIPPLE.speedFar + boost * M.exp(-M.sqrt(d2) / falloff)) * speedFactor[cell], sq = sp * sp;
          if (sq > speedSquared[cell]) speedSquared[cell] = sq;
        }
      }
    }
    const raiseSpeeds = (c, r) => boostSpeeds(c, r, RIPPLE.speedFalloff * 4.6, RIPPLE.speedNear - RIPPLE.speedFar, RIPPLE.speedFalloff);
    const raiseWakeSpeeds = (c, r, sn) => boostSpeeds(c, r, RIPPLE.speedFalloff * 0.65, (RIPPLE.speedNear - RIPPLE.speedFar) * (0.14 + 0.14 * sn), RIPPLE.speedFalloff * 0.55);
    const softGain = (k, ld) => { const n = 1 + ld; return M.tanh(k * n) / (M.tanh(k) * n); };
    const injectGain = () => softGain(RIPPLE.injectSoftness, load);
    const skimmerGain = () => softGain(0.85, wakeLoad);
    function drive() {
      let keep = 0;
      for (let s = 0; s < sources.length; s++) {
        const source = sources[s];
        if (source.delay > 0) {
          source.delay -= WAVE_STEP;
          sources[keep++] = source;
          continue;
        }
        const freq = source.frequency || RIPPLE.sourceFrequency;
        const envelope = M.sin((M.PI * source.time) / source.duration);
        const rate = M.cos(TAU * freq * source.time) * TAU * RIPPLE.sourceFrequency;
        const radius = RIPPLE.sourceRadius * source.radiusScale;
        const inv2r2 = 1 / (2 * radius * radius);
        const gain = RIPPLE.sourceAmplitude * source.amplitudeScale * envelope * rate * WAVE_STEP;
        const reachColumns = M.ceil((radius * 3) / cellWidth);
        const reachRows = M.ceil((radius * 3) / cellHeight);
        const r0 = M.max(0, source.row - reachRows);
        const r1 = M.min(rows - 1, source.row + reachRows);
        const c0 = M.max(0, source.column - reachColumns);
        const c1 = M.min(columns - 1, source.column + reachColumns);
        if (r0 < actR0) actR0 = r0;
        if (r1 > actR1) actR1 = r1;
        if (c0 < actC0) actC0 = c0;
        if (c1 > actC1) actC1 = c1;
        const rL = r1 - r0 + 1, cL = c1 - c0 + 1;
        if (rL > rExp.length) rExp = new Float64Array(rL);
        if (cL > cExp.length) cExp = new Float64Array(cL);
        for (let r = r0; r <= r1; r++) { const dy = (r - source.row) * cellHeight; rExp[r - r0] = M.exp(-(dy * dy) * inv2r2); }
        for (let c = c0; c <= c1; c++) { const dx = (c - source.column) * cellWidth; cExp[c - c0] = M.exp(-(dx * dx) * inv2r2); }
        for (let r = r0; r <= r1; r++) {
          const rG = gain * rExp[r - r0], rB = r * columns;
          for (let c = c0; c <= c1; c++) {
            const i = rB + c; let v = height[i] + rG * cExp[c - c0], av = v < 0 ? -v : v;
            if (av > knee) v = (v < 0 ? -1 : 1) * (knee + span * fTanh((av - knee) / span));
            height[i] = v;
          }
        }
        source.time += WAVE_STEP;
        if (source.time < source.duration) sources[keep++] = source;
      }
      sources.length = keep;
    }
    function step() {
      let peak = 0;
      if (actC0 <= actC1 && actR0 <= actR1) {
        const rStart = M.max(0, actR0 - 1);
        const rEnd = M.min(rows - 1, actR1 + 1);
        const cStart = M.max(0, actC0 - 1);
        const cEnd = M.min(columns - 1, actC1 + 1);
        const decayMul = 1 - 0.35 * WAVE_STEP;
        for (let r = rStart; r <= rEnd; r++) {
          const rowBase = r * columns;
          const hasAbove = r > 0;
          const hasBelow = r < rows - 1;
          for (let c = cStart; c <= cEnd; c++) {
            const cell = rowBase + c;
            const here = height[cell];
            const left = c > 0 ? height[cell - 1] : here;
            const right = c < columns - 1 ? height[cell + 1] : here;
            const above = hasAbove ? height[cell - columns] : here;
            const below = hasBelow ? height[cell + columns] : here;
            const laplacian = (left + right - 2 * here) * invW2 + (above + below - 2 * here) * invH2;
            velocity[cell] += (speedSquared[cell] * laplacian - damping[cell] * velocity[cell]) * WAVE_STEP;
          }
        }
        let nC0 = columns;
        let nC1 = -1;
        let nR0 = rows;
        let nR1 = -1;
        for (let r = rStart; r <= rEnd; r++) {
          const rowBase = r * columns;
          for (let c = cStart; c <= cEnd; c++) {
            const cell = rowBase + c;
            const vel = velocity[cell];
            let h = (height[cell] + vel * WAVE_STEP) * decayMul;
            const a = h < 0 ? -h : h;
            const av = vel < 0 ? -vel : vel;
            if (a > peak) peak = a;
            if (a > 1e-5 || av > 5e-5) {
              height[cell] = h;
              if (c < nC0) nC0 = c;
              if (c > nC1) nC1 = c;
              if (r < nR0) nR0 = r;
              if (r > nR1) nR1 = r;
            } else if (h !== 0 || vel !== 0) {
              height[cell] = 0;
              velocity[cell] = 0;
            }
          }
        }
        actC0 = nC0;
        actC1 = nC1;
        actR0 = nR0;
        actR1 = nR1;
      }
      drive();
      if (peak === 0 && actC0 <= actC1) {
        for (let r = actR0; r <= actR1; r++) {
          const rowBase = r * columns;
          for (let c = actC0; c <= actC1; c++) {
            const a = M.abs(height[rowBase + c]);
            if (a > peak) peak = a;
          }
        }
      }
      load *= loadDecay;
      wakeLoad *= wakeLoadDecay;
      moving = sources.length > 0 || peak > REST_HEIGHT;
      if (!moving) {
        if (actC0 <= actC1 && actR0 <= actR1) {
          for (let r = actR0; r <= actR1; r++) {
            const s = r * columns + actC0;
            const e = r * columns + actC1 + 1;
            height.fill(0, s, e);
            velocity.fill(0, s, e);
          }
        } else {
          height.fill(0);
          velocity.fill(0);
        }
        speedSquared.fill(0);
        load = 0;
        wakeLoad = 0;
        baseSpeedPrimed = false;
        actC0 = columns;
        actC1 = -1;
        actR0 = rows;
        actR1 = -1;
      }
    }
    const clampCoord = (column, row) => {
      if (columns <= 0 || rows <= 0 || !isFin(column) || !isFin(row)) return null;
      return {
        c: clamp(M.floor(column), 0, columns - 1),
        r: clamp(M.floor(row), 0, rows - 1),
      };
    };
    return {
      height,
      active: () => moving,
      disturb(column, row, opts) {
        const pt = clampCoord(column, row);
        if (!pt) return;
        const { c, r } = pt;
        const o = opts && typeof opts === 'object' ? opts : null;
        if (o?.wake) {
          raiseWakeSpeeds(c, r, isFin(o.speedNorm) ? _c01(o.speedNorm) : 0.5);
        } else {
          raiseSpeeds(c, r);
        }
        const nP = (v, fb) => (isFin(v) && v > 0 ? v : fb);
        const nZ = (v, fb) => (isFin(v) ? M.max(0, v) : fb);
        const duration = nP(o?.duration, (2 + M.floor(random() * 2)) / RIPPLE.sourceFrequency);
        const radiusScale = nP(o?.radiusScale, 0.78 + random() * 0.92);
        const baseAmp = nZ(o?.amplitudeScale, 0.78 + random() * 0.72);
        const frequency = nP(o?.frequency, RIPPLE.sourceFrequency);
        const loadWeight = nZ(o?.loadWeight, 1);
        const delay = nP(o?.delay, 0);
        sources.push({
          column: c,
          row: r,
          time: 0,
          delay,
          duration,
          radiusScale,
          amplitudeScale: baseAmp * injectGain(),
          frequency,
          skimmer: false,
        });
        load += loadWeight;
        moving = true;
      },
      skimmer(column, row, speedNorm = 0.5) {
        const pt = clampCoord(column, row);
        if (!pt) return;
        const { c, r } = pt;
        const s = clampFinite(speedNorm, 0.5, 0, 1);
        raiseWakeSpeeds(c, r, s);
        const amp = (0.048 + 0.088 * s) * skimmerGain();
        const last = sources.length > 0 ? sources[sources.length - 1] : null;
        if (last && last.skimmer && M.abs(last.column - c) <= 2 && M.abs(last.row - r) <= 2 && last.time < 0.036) {
          last.column = c;
          last.row = r;
          last.amplitudeScale = M.min(0.145, M.max(last.amplitudeScale, amp));
          moving = true;
          return;
        }
        if (sources.length >= 24) {
          const dropIdx = sources.findIndex((src) => src.skimmer);
          if (dropIdx >= 0) sources.splice(dropIdx, 1);
        }
        const duration = 0.105;
        sources.push({
          column: c,
          row: r,
          time: 0,
          duration,
          radiusScale: 0.52,
          amplitudeScale: amp,
          frequency: 1.5 / duration,
          skimmer: true,
        });
        wakeLoad = M.min(2.4, wakeLoad + 0.28);
        moving = true;
      },
      advance(s, m = 0) { const d = M.min(s, MAX_ADVANCE); behind = m > 0 ? M.min(behind + d, MAX_ADVANCE * 2) : behind + d; let n = 0; while (behind >= WAVE_STEP && (!(m > 0) || n < m)) { step(); behind -= WAVE_STEP; n += 1; } },
    };
  }
