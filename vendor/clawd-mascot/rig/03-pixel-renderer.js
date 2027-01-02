(function (root, mod) {
  if (typeof module === 'object' && module.exports) {
    module.exports = mod;
  } else {
    (root.__agDualMascotRigParts || (root.__agDualMascotRigParts = {})).render = mod;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function buildPixelRenderer(B, A) {
  'use strict';

  const { max, min, round, abs, PI, clamp, isFn } = B;
  const { RIGID_LAYERS, SYM_LAYERS, shiftFrame } = A;

  function drawLayerSet(ctx, oxGrid, oyGrid, pxSize, palette, layers, colorResolver = null, d = 0) {
    let lf = '';
    const m = isFn(ctx?.getTransform) ? ctx.getTransform() : null,
      ax = !!(m && !m.b && !m.c && m.a && m.d),
      d0 = d > 0 && d % 1 ? d : 0;
    const axis = (s, t) => (m ? (ax && (s % 1 || t % 1) ? s : 0) : d0);
    const sx = axis(m?.a, m?.e),
      sy = axis(m?.d, m?.f),
      ex = ax ? m.e : 0,
      ey = ax ? m.f : 0;
    const q = (v, s, e) => (s ? (round(v * s + e) - e) / s : v);
    for (const part of layers) {
      if (!part || !part.rows || !part.rows.length) continue;
      for (let ry = 0; ry < part.rows.length; ry++) {
        const row = part.rows[ry],
          py = (oyGrid + part.oy + ry) * pxSize,
          gy = part.oy + ry,
          y0 = q(py, sy, ey),
          rh = sy ? q(py + pxSize, sy, ey) - y0 : pxSize;
        for (let rx = 0; rx < row.length; rx++) {
          const ch = row[rx];
          if (ch === '.' || ch === ' ') continue;
          const gx = part.ox + rx;
          const color = colorResolver ? colorResolver(ch, gx, gy, palette) : palette[ch];
          if (!color) continue;
          let r = 1;
          while (rx + r < row.length) {
            const nc = row[rx + r];
            if (nc === '.' || nc === ' ') break;
            if ((colorResolver ? colorResolver(nc, gx + r, gy, palette) : palette[nc]) !== color) break;
            r++;
          }
          if (color !== lf) ctx.fillStyle = lf = color;
          const x0 = q((oxGrid + gx) * pxSize, sx, ex);
          ctx.fillRect(x0, y0, sx ? q((oxGrid + gx + r) * pxSize, sx, ex) - x0 : pxSize * r, rh);
          rx += r - 1;
        }
      }
    }
  }

  function compositeGrid(layers) {
    const scan = (fn) => {
      for (const part of layers) {
        if (!part?.rows) continue;
        part.rows.forEach((row, ry) => {
          for (let rx = 0; rx < row.length; rx++) {
            const ch = row[rx];
            if (ch !== '.' && ch !== ' ') fn(part.ox + rx, part.oy + ry, ch);
          }
        });
      }
    };
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    scan((x, y) => {
      minX = min(minX, x);
      maxX = max(maxX, x);
      minY = min(minY, y);
      maxY = max(maxY, y);
    });
    if (minX === Infinity) return null;
    const W = maxX - minX + 1,
      H = maxY - minY + 1,
      g = Array.from({ length: H }, () => Array(W).fill('.'));
    scan((x, y, ch) => {
      g[y - minY][x - minX] = ch;
    });
    return { g, minX, minY, W, H };
  }

  function pickSeams(lines, count, remove, protectTail) {
    const n = lines.length;
    if (!count || n < 3) return new Set();
    const center = (n - 1) / 2;
    const cand = [];
    for (let i = 0; i < n; i++) {
      const line = lines[i];
      const blank = !/[^.]/.test(line);
      const pure = !blank && /^[#.]+$/.test(line);
      const same = (i > 0 && lines[i - 1] === line) || (i < n - 1 && lines[i + 1] === line);
      let score = abs(i - center) + (pure ? 0 : same ? 2 : 20);
      if (blank) score += 40;
      if (protectTail && i >= n - protectTail) score += 30;
      if (i === 0 || i === n - 1) score += 8;
      cand.push({ i, score, pure });
    }
    cand.sort((a, b) => a.score - b.score || a.i - b.i);
    const chosen = new Set();
    const limit = min(count, n - 2);
    for (const c of cand) {
      if (chosen.size >= limit) break;
      if (remove && !c.pure) {
        const ok = (j) => j >= 0 && j < n && !chosen.has(j) && lines[j] === lines[c.i];
        if (!ok(c.i - 1) && !ok(c.i + 1)) continue;
      }
      chosen.add(c.i);
    }
    for (const c of cand) {
      if (chosen.size >= limit) break;
      chosen.add(c.i);
    }
    return chosen;
  }

  function buildSeamMap(n, removeSet, dupSet) {
    const map = [];
    for (let i = 0; i < n; i++) {
      if (removeSet.has(i)) continue;
      map.push(i);
      if (dupSet.has(i)) map.push(i);
    }
    return map;
  }

  // 弹性部件整数格挤压（正=拉宽/高，负=压窄/扁）
  function squashLayersToGrid(layers, sqW, sqH) {
    const comp = compositeGrid(layers);
    if (!comp) return null;
    const { g, minX, minY, W, H } = comp;
    const rowsStr = g.map((r) => r.join(''));
    const colsStr = Array.from({ length: W }, (_, x) => g.map((r) => r[x]).join(''));
    const dw = max(-(W - 2), round(sqW || 0));
    const dh = max(-(H - 2), round(sqH || 0));
    const colPick = pickSeams(colsStr, abs(dw), dw < 0, 0);
    const rowPick = pickSeams(rowsStr, abs(dh), dh < 0, 2);
    const colMap = buildSeamMap(W, dw < 0 ? colPick : new Set(), dw > 0 ? colPick : new Set());
    const rowMap = buildSeamMap(H, dh < 0 ? rowPick : new Set(), dh > 0 ? rowPick : new Set());
    const newW = colMap.length;
    const newH = rowMap.length;
    const left = minX + round((W - newW) / 2); // 水平中心锚定
    const top = minY + (H - newH); // 底边锚定
    const rows = rowMap.map((ry) => colMap.map((cx) => g[ry][cx]).join(''));
    const targetOf = (map, src, n) => {
      for (let s = src; s < n; s++) {
        const t = map.indexOf(s);
        if (t >= 0) return t;
      }
      return map.length;
    };
    const shiftY = (y) => {
      if (y > minY + H - 1) return 0;
      const src = max(0, y - minY);
      return top + targetOf(rowMap, src, H) - (minY + src);
    };
    const shiftX = (x) => {
      const src = clamp(x - minX, 0, W - 1);
      return left + targetOf(colMap, src, W) - (minX + src);
    };
    return { layer: { rows, ox: left, oy: top }, shiftX, shiftY };
  }

  const LAYER_SIG_MAP = new WeakMap();

  function computeLayersFrameIdx(layers) {
    let key = '';
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      if (!l) continue;
      let sig = LAYER_SIG_MAP.get(l);
      if (sig === undefined) {
        sig = Array.isArray(l.rows)
          ? `${l.ox || 0},${l.oy || 0},${l.grounded ? 1 : 0}:${l.rows.join('/')}`
          : String(i);
        LAYER_SIG_MAP.set(l, sig);
      }
      key += (key ? '|' : '') + sig;
    }
    return key;
  }

  function renderPixelLayers(canvas, dpr, oxGrid, oyGrid, pxSize, palette, layers, options = {}) {
    const ctx = options.ctx || canvas._ctx || (canvas._ctx = canvas.getContext('2d'));
    if (!ctx) return;
    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.imageSmoothingEnabled = false;

    const mirror = !!options.mirror,
      rTy = round(Number(options.tyPx || 0) / pxSize) * pxSize,
      tyPx = dpr > 0 && dpr % 1 ? round(rTy * dpr) / dpr : rTy;
    const rotDeg = Number(options.rotDeg || 0);
    const clipBottomY = options.clipBottomY;
    const sqW = options.sqW !== undefined ? round(options.sqW) : round(16 * (Number(options.sxScale || 1) - 1));
    const sqH = options.sqH !== undefined ? round(options.sqH) : round(10 * (Number(options.syScale || 1) - 1));

    const anchorX = (oxGrid + 8) * pxSize;
    const anchorY = (oyGrid + 10) * pxSize;

    const groundedLayers = [];
    const bodyLayers = [];
    const rigidLayers = [];
    for (const layer of layers) {
      if (!layer) continue;
      if (layer.grounded) groundedLayers.push(layer);
      else if (RIGID_LAYERS.has(layer)) rigidLayers.push(layer);
      else bodyLayers.push(layer);
    }

    let elasticLayers;
    if ((sqW || sqH) && bodyLayers.length) {
      const sq = squashLayersToGrid(bodyLayers, sqW, sqH);
      if (sq) {
        elasticLayers = [sq.layer];
        for (const r of rigidLayers) {
          const w = max(1, ...r.rows.map((row) => row.length));
          const dx = round((sq.shiftX(r.ox) + sq.shiftX(r.ox + w - 1)) / 2);
          const dy = sq.shiftY(r.oy + r.rows.length - 1);
          elasticLayers.push(shiftFrame(r, dx, dy));
        }
      }
    }
    if (!elasticLayers) elasticLayers = [...bodyLayers, ...rigidLayers];

    ctx.save();
    if (typeof clipBottomY === 'number' && isFn(ctx.clip)) {
      ctx.beginPath();
      if (isFn(ctx.rect)) ctx.rect(0, 0, cssW, clipBottomY);
      else {
        ctx.moveTo(0, 0);
        ctx.lineTo(cssW, 0);
        ctx.lineTo(cssW, clipBottomY);
        ctx.lineTo(0, clipBottomY);
        ctx.closePath();
      }
      ctx.clip();
    }
    const flipX = (c) => {
      c.translate(anchorX, 0);
      c.scale(-1, 1);
      c.translate(-anchorX, 0);
    };
    const res = options.colorResolver || null,
      draw = (c, ls, cr = res) => drawLayerSet(c, oxGrid, oyGrid, pxSize, palette, ls, cr, dpr);
    if (groundedLayers.length) {
      ctx.save();
      if (mirror) flipX(ctx);
      draw(ctx, groundedLayers, null);
      ctx.restore();
    }
    const paintElastic = (c2) => {
      c2.save();
      c2.translate(0, tyPx);
      if (mirror) {
        const flipSet = [],
          symSet = [];
        for (const l of elasticLayers) (SYM_LAYERS.has(l) ? symSet : flipSet).push(l);
        c2.save();
        flipX(c2);
        draw(c2, flipSet);
        if (isFn(options.overlayPainter)) options.overlayPainter(c2, oxGrid, oyGrid, pxSize);
        c2.restore();
        if (symSet.length) {
          draw(
            c2,
            symSet.map((s) => ({ ...s, ox: 16 - (s.ox + max(1, ...s.rows.map((r) => r.length))) }))
          );
        }
      } else {
        draw(c2, elasticLayers);
        if (isFn(options.overlayPainter)) options.overlayPainter(c2, oxGrid, oyGrid, pxSize);
      }
      if (isFn(options.rimPainter)) options.rimPainter(c2, cssW, oxGrid, oyGrid, pxSize);
      c2.restore();
    };
    if (!rotDeg) {
      paintElastic(ctx);
    } else {
      const rotC = (c2) => {
        c2.translate(anchorX, anchorY);
        c2.rotate((rotDeg * PI) / 180);
        c2.translate(-anchorX, -anchorY);
      };
      let off = canvas.__agRotOff;
      const docRef = canvas.ownerDocument;
      if (!off && docRef && isFn(docRef.createElement)) off = canvas.__agRotOff = docRef.createElement('canvas');
      const offCtx = off ? off._ctx || (off._ctx = off.getContext('2d')) : null;
      if (!offCtx) {
        rotC(ctx);
        paintElastic(ctx);
      } else {
        if (off.width !== canvas.width || off.height !== canvas.height) {
          off.width = canvas.width;
          off.height = canvas.height;
        }
        offCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        offCtx.clearRect(0, 0, cssW, cssH);
        offCtx.imageSmoothingEnabled = false;
        paintElastic(offCtx);
        ctx.imageSmoothingEnabled = false;
        rotC(ctx);
        ctx.drawImage(off, 0, 0, cssW, cssH);
      }
    }
    ctx.restore();
  }

  return { drawLayerSet, compositeGrid, squashLayersToGrid, computeLayersFrameIdx, renderPixelLayers };
});
