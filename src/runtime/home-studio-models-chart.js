// Obsidian Prism -- Home Studio Models Chart & Click-to-Focus Highlight Module (<= 450 lines)
(function (G) {
  'use strict';
  if (!G) return;

  const MODELS_CHART_CSS =
    '.ag-cs-home-panel' + '-body{display:flex;flex-direction:column;gap:12px;box-sizing:border-box;flex:auto;min-height:0;padding:14px;overflow:hidden auto}.' +
    'ag-cs-home-panel' + '-head{flex-wrap:wrap;row-gap:8px}.ag-cs-home-tab,.ag-cs-home-range{white-space:nowrap}' +
    '.ag-cs-home-ws-select{color-scheme:inherit}.ag-cs-home-ws-select option{background:var(--card,#141418);color:var(--foreground,#F2F2F5);}' +
    '.agy-home{--_a:var(--ag-cs-accent);--_b:1px solid var(--_kb)}' +
    '.ag-cs-hs-tg,.ag-cs-home-focus-reset{font:500 11px var(--font-sans);padding:0 8px;border:var(--_b);border-radius:6px;background:var(--_tb);cursor:pointer;&:hover{background:var(--ag-cs-hover-wash)}}.ag-cs-hs-tg{display:inline-flex;align-items:center;gap:4px;height:24px;color:var(--foreground);white-space:nowrap;&[aria-pressed="true"]{color:var(--_a);border-color:color-mix(in srgb,currentColor 32%,#0000);background:color-mix(in srgb,currentColor 11%,#0000)}& svg{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}}' +
    ':is(.ag-cs-home-ws-select,.ag-cs-hs-tg,.ag-cs-quota-refresh,.ag-cs-home-metric,.ag-cs-home-focus-reset):focus-visible{outline:2px solid var(--_a);outline-offset:1px}' +
    '[data-ag-mc]{background-color:var(--_mc-d);fill:var(--_mc-d);&[data-ag-ramp="1"]{background-color:oklch(from var(--_mc-d) calc(.5 + .34*var(--ag-mc-s)) min(c,.12) h)}}' +
    'html[data-ag-cs-theme="light"] [data-ag-mc]{background-color:var(--_mc-l);fill:var(--_mc-l);&[data-ag-ramp="1"]{background-color:oklch(from var(--_mc-l) calc(.66 - .3*var(--ag-mc-s)) min(c,.12) h)}}' +
    '.ag-cs-home-head-left{min-width:0}.ag-cs-home-tabs,.ag-cs-home-ranges,.ag-cs-home-metrics{display:flex;align-items:center;gap:2px;padding:2px;border-radius:999px;background:var(--_k1);border:1px solid var(--_kb);box-shadow:var(--_kw)}' +
    '.ag-cs-home-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}@media (max-width:540px){.ag-cs-home-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}' +
    '.ag-cs-home-stat-label{color:var(--muted-foreground);font-size:10.5px;font-weight:500;line-height:15px;letter-spacing:.02em;opacity:.88;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ag-cs-home-fun{color:var(--secondary-foreground);font-size:12px;line-height:16px}' +
    '.ag-cs-home-chart-plot{position:relative;height:152px;margin-left:var(--_ax);border-bottom:1px solid var(--_kd)}.ag-cs-home-chart-label,.ag-cs-home-chart-tick{position:absolute;color:var(--muted-foreground);font:10.5px/14px var(--ag-cs-mono-stack);font-variant-numeric:tabular-nums}.ag-cs-home-chart-tick{left:calc(-1 * var(--_ax));width:calc(var(--_ax) - 6px);transform:translateY(50%);text-align:right}' +
    '.ag-cs-home-chart-bars{position:absolute;inset:0;z-index:2;display:flex;align-items:flex-end;gap:2px}.ag-cs-home-chart-col{display:flex;flex:1;flex-direction:column;justify-content:flex-end;min-width:0;border-radius:2px 2px 0 0;overflow:hidden;opacity:.92;transition:opacity .14s ease;transform-origin:50% 100%;animation:ag-b-gr .26s cubic-bezier(.22,1,.36,1) both;&:hover{opacity:1}}@keyframes ag-b-gr{0%{transform:scaleY(0)}to{transform:scaleY(1)}}' +
    '.ag-cs-home-chart-dot{pointer-events:auto}' +
    '.ag-cs-home-models-wrap [data-model-id]{cursor:pointer;transition:opacity .15s,background-color .15s}' +
    '.ag-cs-home-chart-col:not(:empty){min-height:1px}' +
    '.ag-cs-home-chart-seg{box-sizing:border-box;background-clip:padding-box;&[data-ag-ramp]{order:1}&[data-gap="model"]:not([data-focus="dim"]),&[data-gap][data-ag-ramp]{border-top:1px solid transparent}}' +
    '.ag-cs-home-model[aria-expanded]::after{content:"";order:1;width:5px;height:5px;border:solid var(--muted-foreground);border-width:1px 1px 0 0;transform:rotate(45deg)}' +
    '.ag-cs-home-model[aria-expanded="true"]::after{transform:rotate(135deg)}' +
    '.ag-cs-home-model-name{min-width:0;overflow:hidden;color:var(--foreground);font:500 12.5px/18px var(--font-sans);white-space:nowrap;text-overflow:ellipsis}' +
    '.ag-cs-home-model-split,.ag-cs-home-model-share{order:2;font:11px/18px var(--ag-cs-mono-stack);text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.ag-cs-home-model-split{margin-left:auto;color:var(--muted-foreground)}' +
    '.ag-cs-home-model-share{flex:none;width:46px;color:var(--foreground);font-size:11.5px;font-weight:600}' +
    '.ag-cs-home-models-more{align-self:flex-start;padding:4px 4px 0;&:hover{color:var(--foreground)}}' +
    '.ag-cs-home-model-tier{padding:3px 4px 3px 20px;& span{font-size:11.5px;font-weight:400}& .ag-cs-home-model-name{width:8em;text-align:left}& .ag-cs-home-model-split{min-width:5em}}' +
    '.ag-cs-home-model-track{flex:1;& span{display:block;min-width:8px}}' +
    '.ag-cs-home-model,.ag-cs-home-model-tier{appearance:none;width:100%;border:0;background:none;font:inherit;&[hidden]{display:none}&:focus-visible{outline:2px solid var(--ag-cs-accent)}}' +
    '.ag-cs-home-model-tier{display:flex;align-items:center;gap:8px;border-radius:var(--ag-cs-r-sm)}' +
    '.ag-cs-home-chart-axis{position:relative;height:14px;margin-left:var(--_ax)}.ag-cs-home-chart-label{top:0;white-space:nowrap}' +
    '.ag-cs-home-models-wrap[data-has-focus="1"] .ag-cs-home-chart-col{opacity:1}.ag-cs-home-models-wrap [data-focus="dim"]{opacity:.24}' +
    '.ag-cs-home-models button[data-focus="dim"]{opacity:.6}.ag-cs-home-models button[data-focus="active"]:not([aria-pressed="false"]){background:color-mix(in srgb,var(--ag-cs-accent) 12%,transparent)}' +
    '.ag-cs-home-focus-bar:not([hidden]){display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 9px;border-radius:6px;background:var(--_k1);border:1px solid var(--_kb);font-size:11px;color:var(--foreground)}.ag-cs-home-focus-info{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
    '.ag-cs-home-focus-swatch{flex:none;width:8px;height:8px;border-radius:2px}.ag-cs-home-focus-reset{flex:none;height:22px;color:var(--_a)}.ag-cs-home-metric{padding:2px 8px;font-size:11.5px}';

  // Columns after resetAll follow descending strength, then the unspecified label.
  const MODELS_CHART_I18N = Object.freeze(Object.fromEntries(
    `zh-CN|聚焦模型|恢复全览|思考|最高|超高|极高|高|中|低|最低|未标注
zh-TW|聚焦模型|恢復全覽|思考|最高|超高|極高|高|中|低|最低|未標註
en|Focused|Reset View|Thinking|Max|Ultra|XHigh|High|Medium|Low|Minimal|Unspecified
ja|フォーカス中|全体に戻す|思考|最大|ウルトラ|極高|高|中|低|最小|未指定
ko|포커스|전체 보기|사고|최대|울트라|매우 높음|높음|중간|낮음|최소|미지정
es|Enfocado|Ver todo|Razonamiento|Máximo|Ultra|Muy alto|Alto|Medio|Bajo|Mínimo|Sin indicar
fr|Ciblé|Tout afficher|Réflexion|Max|Ultra|Très élevé|Élevé|Moyen|Faible|Minimal|Non précisé
de|Fokussiert|Alle zeigen|Denken|Maximal|Ultra|Sehr hoch|Hoch|Mittel|Niedrig|Minimal|Ohne Angabe
tr|Odak|Tümünü göster|Düşünme|Maksimum|Ultra|Çok yüksek|Yüksek|Orta|Düşük|Minimum|Belirtilmedi
vi|Tập trung|Xem tất cả|Suy luận|Tối đa|Siêu cao|Rất cao|Cao|Trung bình|Thấp|Tối thiểu|Chưa rõ
pt-BR|Em foco|Ver tudo|Raciocínio|Máximo|Ultra|Muito alto|Alto|Médio|Baixo|Mínimo|Não informado
ru|Фокус|Сбросить вид|Размышление|Макс.|Ультра|Очень высокий|Высокий|Средний|Низкий|Минимум|Не указано`.split('\n').map(row => {
      const [lang, focusLabel, resetAll, ...labels] = row.split('|');
      return [lang, { focusLabel, resetAll, labels }];
    })
  ));

  const normalizeChartLang = G.__agCsUsageCore?.resolveLang ||
    (typeof module === 'object' && module.exports ? require('../../usage-core.js').resolveLang : lang => lang);
  const getChartStrings = lang => MODELS_CHART_I18N[normalizeChartLang(lang)] || MODELS_CHART_I18N.en;

  const parsePaletteGroups = (s) => s.split(' ').map((p) => p.split('/').map((x) => '#' + x));
  const [P_GM, P_CL, P_GP, P_DS, P_OV] =
    '4E85E8/0642A5 59DB8D/0DAC60 D096FF/9051BE 8CD7FE/019FD5 AE59B4/6C0A73 0CA59A/00776F|E9A800/7E5900 E86868/810018 FEBFC3/C23B53 A07D00/B38C02|84CC16/4D7C0F A3E635/65A30D 4ADE80/16A34A 5EEAD4/0F766E|A78BFA/7C3AED E879F9/C026D3 C084FC/9333EA F472B6/DB2777|94A3B8/475569 C4B5FD/6D28D9 38BDF8/0284C7 EC4899/BE185D FB923C/EA580C FACC15/CA8A04 14B8A6/115E59 D1D5DB/6B7280'
      .split('|')
      .map(parsePaletteGroups);
  const MODEL_CAMP_PALETTES = { gemini: P_GM, claude: P_CL, gpt: P_GP, deepseek: P_DS };
  const MODEL_ALL_FALLBACKS = [...P_OV, ...P_GM, ...P_CL, ...P_GP, ...P_DS];

  const detectModelCamp = (id) => {
    const s = String(id || '').toLowerCase();
    if (/gemini|neon|carbon|hydrogen|argon|helium|palm|bard/.test(s)) return 'gemini';
    if (/claude|anthropic|opus|sonnet|haiku/.test(s)) return 'claude';
    if (/gpt|openai|codex|chatgpt|\bo[134](?:-|\b)/.test(s)) return 'gpt';
    if (/deepseek/.test(s)) return 'deepseek';
    return 'other';
  };

  // HSL channels at a golden-angle hue for models beyond the fixed palette.
  const hslToHex = (hue, lightness) => {
    const channel = offset => {
      const k = (offset + hue / 30) % 12;
      const value = lightness - .26 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(value * 255).toString(16).padStart(2, '0');
    };
    return ('#' + [0, 8, 4].map(channel).join('')).toUpperCase();
  };

  const resolveHomeModelColours = (ids) => {
    const used = new Set(), out = Object.create(null);
    const free = ([dark, light]) => !used.has(dark) && !used.has(light);
    let hue = 0;
    for (const id of [...new Set(ids)].sort()) {
      const camp = detectModelCamp(id);
      const palette = /\bhelium\b/i.test(id) ? [['#2DD4BF', '#0D9488']] : MODEL_CAMP_PALETTES[camp] || [];
      let pair = palette.find(free) || MODEL_ALL_FALLBACKS.find(free);
      // A very long custom-model list can exhaust distinct rounded RGB values.
      for (let tries = 0; !pair && tries < 32; tries++) {
        hue = (hue + 137.508) % 360;
        const candidate = [hslToHex(hue, .64), hslToHex(hue, .4)];
        if (free(candidate)) pair = candidate;
      }
      const [dark, light] = pair || P_OV[0];
      used.add(dark).add(light);
      out[id] = { dark, light, camp };
    }
    return out;
  };

  const applyModelSwatchColor = (el, spec, step) => {
    if (!el.style.setProperty) { el.style.background = spec.dark; return el; }
    el.setAttribute('data-ag-mc', '1');
    el.style.setProperty('--_mc-d', spec.dark);
    el.style.setProperty('--_mc-l', spec.light);
    if (step != null) el.style.setProperty('--ag-mc-s', step);
    return el;
  };

  // Rollup has already selected the metric for tokens and daily totals.
  // Cache hit rate always includes reads, even when displayed input excludes them.
  const groupHomeModels = (models = [], days = [], metricMode, lang) => {
    const groups = new Map(), refs = new Map();
    const labels = getChartStrings(lang).labels;
    const tiers = MODELS_CHART_I18N.en.labels.slice(0, -1);
    for (const model of models) {
      const raw = model.id;
      const [, id, suffix] = /^(.+?) \(([^()]+)\)$/.exec(raw) || [null, raw, ''];
      const name = suffix.trim().replace(/^extra( high)?$/i, 'XHigh');
      const rank = tiers.findIndex(t => t.toLowerCase() === name.toLowerCase());
      const tier = tiers[rank] || name;
      const group = groups.get(id) || { id, subs: [] };
      groups.set(id, group);
      let sub = group.subs.find(s => s.tier === tier);
      if (!sub) {
        // A symbol keeps tier keys separate from every possible literal model ID.
        sub = { id: Symbol(tier), tier, rank: rank < 0 ? (tier ? 8 : 9) : rank, label: labels[rank] || tier || labels[8] };
        group.subs.push(sub);
      }
      const pair = [group, sub];
      refs.set(raw, pair);
      for (const item of pair) {
        for (const key of ['tokens', 'input', 'output', 'cacheRead', 'cacheWrite', 'subagentTokens', 'sessions']) {
          item[key] = (item[key] || 0) + (model[key] || 0);
        }
        const input = item.input + item.cacheWrite + item.cacheRead;
        item.cacheHitRate = input ? item.cacheRead / input : null;
        item.inp = metricMode === 'billable' ? input - item.cacheRead : input;
      }
    }
    const list = [...groups.values()].sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id));
    for (const group of list) {
      const subs = group.subs;
      group.multi = subs.length > 1;
      subs.sort((a, b) => a.rank - b.rank || a.tier.localeCompare(b.tier));
      subs.forEach((sub, i) => { sub.step = 1 - i / (subs.length - 1 || 1); });
    }
    const cols = days.map(({ date, models }) => {
      const by = new Map();
      let total = 0;
      for (const [raw, value] of Object.entries(models)) {
        total += value;
        for (const item of refs.get(raw) || []) by.set(item.id, (by.get(item.id) || 0) + value);
      }
      return { date, total, by };
    });
    return { groups: list, cols };
  };

  const buildSplinePaths = (series, top) => {
    const count = series.length;
    const pts = series.map((v, i) => [(i + .5) * 1000 / count, Math.max(2, 160 - v * 160 / top)]);
    // Horizontal tangents keep the cubic between adjacent totals, including zero days.
    let lineD = 'M' + pts[0].join(' ');
    if (count === 1) lineD = 'M0 ' + pts[0][1] + 'h1000';
    for (let i = 1; i < count; i++) {
      const [x, y] = pts[i], [lastX, lastY] = pts[i - 1];
      const mid = (lastX + x) / 2;
      lineD += `C${mid} ${lastY} ${mid} ${y} ${x} ${y}`;
    }
    const left = count === 1 ? 0 : pts[0][0];
    return { pts, lineD, areaD: `${lineD}V160H${left}Z` };
  };

  const renderModelsView = ({
    panel, doc, data, ui, fb, lang, modelsExpanded, focusedModelId, focusedTier, emptyModelsText, mk, sp, dv, bt, ap, mkSv,
    onToggleExpanded, onFocusChange, fmtTok, fmtD, fmt, usageCore, runGuardedMut, isDestroyed,
  }) => {
    const HC = 'ag-cs-home-', chart = HC + 'chart-', model = HC + 'model';
    const { groups, cols } = data;
    if (!groups.length) {
      if (focusedModelId) onFocusChange('');
      return ap(panel, dv(model + 's-empty', emptyModelsText));
    }
    const strings = getChartStrings(lang);
    const colours = resolveHomeModelColours(groups.map(g => g.id));
    const total = groups.reduce((sum, g) => sum + g.tokens, 0);
    const share = value => total ? (value * 100 / total).toFixed(1) + '%' : '—';
    const ratio = (value, group) => Math.round(value * 100 / (group.tokens || 1)) + '%';
    const wrap = dv(model + 's-wrap', { 'data-metric-mode': data.metricMode || 'all' });
    const list = dv(model + 's');
    const focusBar = dv(HC + 'focus-bar', { 'data-ag-hs-focus-bar': '1' });
    const focusSwatch = sp(HC + 'focus-swatch'), focusText = sp();
    const reset = bt(HC + 'focus-reset', strings.resetAll, () => select(), { 'data-ag-hs-focus-reset': '1' });
    ap(focusBar, ap(sp(HC + 'focus-info'), focusSwatch, focusText), reset);

    const limit = usageCore.HOME_MODEL_ROWS;
    // The panel caches rollups across tabs. Keep DOM references local to this render.
    const rows = new Map(), targets = [];
    let active, selected, more, trend;
    const highlight = (group, sub) => {
      for (const [el, owner, part] of targets) {
        const hit = group === owner && (!sub || !part || part === sub);
        const state = !group ? 'none' : hit ? 'active' : 'dim';
        if (el.getAttribute('data-focus') !== state) el.setAttribute('data-focus', state);
      }
    };
    const select = (group, sub) => {
      active = group;
      selected = sub;
      const id = group?.id || '';
      wrap.setAttribute('data-has-focus', group ? '1' : '0');
      wrap.setAttribute('data-focused-model', id);
      focusBar.hidden = !group;
      const item = sub || group;
      if (group) {
        if (rows.get(group).hidden) showAll(true);
        applyModelSwatchColor(focusSwatch, colours[id], sub?.step);
        focusSwatch.setAttribute('data-ag-ramp', sub ? '1' : '0');
        focusText.textContent = strings.focusLabel + ': ' + id + (sub ? ' · ' + sub.label : '') + ' (' + fmtTok(item.tokens) + ' · ' + share(item.tokens) + ')';
      }
      for (const g of groups) {
        const open = g === group;
        rows.get(g).setAttribute(g.multi ? 'aria-expanded' : 'aria-pressed', String(open));
        if (g.multi) {
          rows.get(g).nextSibling.hidden = !open;
          for (const s of g.subs) rows.get(s).setAttribute('aria-pressed', String(s === sub));
        }
      }
      for (const [el, owner, part] of targets) {
        if (!part || el === rows.get(part)) continue;
        if (owner === group) el.setAttribute('data-ag-ramp', '1');
        else el.removeAttribute('data-ag-ramp');
      }
      highlight(group, sub);
      trend?.(item);
      onFocusChange(id, sub?.tier);
    };
    const bind = (el, owner, part) => {
      el.setAttribute('data-model-id', owner.id);
      targets.push([el, owner, part]);
      el.addEventListener('click', ev => {
        ev.stopPropagation();
        if (active !== owner) select(owner);
        else if (part) select(owner, selected === part ? undefined : part);
        else select();
      });
      el.addEventListener('mouseenter', () => {
        if (!active || (owner === active && el === rows.get(part))) highlight(owner, active && part);
      });
      el.addEventListener('mouseleave', () => highlight(active, selected));
      return el;
    };

    if (cols.length) {
      const totals = cols.map(c => c.total);
      const top = usageCore.axisMax(Math.max(...totals));
      const plot = dv(chart + 'plot'), bars = dv(chart + 'bars'), axis = dv(chart + 'axis');
      for (const at of [1, .75, .5, .25, 0]) {
        const tick = sp(chart + 'tick', top ? fmtTok(top * at) : '');
        tick.style.bottom = at * 100 + '%';
        ap(plot, tick);
      }
      const stack = [...groups].reverse();
      const labels = cols.map(c => fmtD(fmt, c.date));
      const leaders = [];
      for (const [i, { total, by }] of cols.entries()) {
        const col = sp(chart + 'col');
        col.title = labels[i] + ' · ' + fmtTok(total);
        let peak = 0;
        col.style.height = total * 100 / (top || 1) + '%';
        for (const g of stack) {
          const amount = by.get(g.id);
          if (!amount) continue;
          if (amount >= peak) {
            peak = amount;
            leaders[i] = g;
          }
          const parts = g.subs.filter(s => by.get(s.id));
          const detail = g.multi ? '\n' + parts.map(s => s.label + ' ' + fmtTok(by.get(s.id))).join(' · ') : '';
          for (const s of parts) {
            const value = by.get(s.id);
            const seg = bind(sp(chart + 'seg'), g, g.multi ? s : null);
            applyModelSwatchColor(seg, colours[g.id], s.step);
            seg.title = col.title + '\n' + g.id + ': ' + fmtTok(amount) + ' / ' + fmtTok(total) + detail;
            seg.style.height = value * 100 / total + '%';
            if (value * 152 >= top * 4) seg.setAttribute('data-gap', s === parts[0] ? 'model' : 'tier');
            ap(col, seg);
          }
        }
        ap(bars, col);
      }
      ap(plot, bars);
      if (top && doc.createElementNS) {
        const svgNode = (tag, attrs) => mkSv(doc, tag, attrs);
        const svg = svgNode('svg', ['class', chart + 'svg', 'viewBox', '0 0 1000 160', 'preserveAspectRatio', 'none', 'aria-hidden', 'true']);
        const gradient = svgNode('linearGradient', ['id', 'ag-cs-ag', 'x1', 0, 'y1', 0, 'x2', 0, 'y2', 1]);
        for (const [offset, opacity] of [[0, .22], [62, .05], [100, 0]]) {
          ap(gradient, svgNode('stop', ['offset', offset + '%', 'stop-color', 'currentColor', 'stop-opacity', opacity]));
        }
        ap(svg, ap(svgNode('defs', []), gradient));
        for (const y of [0, 40, 80, 120]) {
          ap(svg, svgNode('line', ['class', chart + 'grid', 'x1', 0, 'y1', y, 'x2', 1000, 'y2', y, 'vector-effect', 'non-scaling-stroke']));
        }
        const area = svgNode('path', ['class', chart + 'area', 'fill', 'url(#ag-cs-ag)']);
        const line = svgNode('path', ['class', chart + 'line', 'fill', 'none', 'vector-effect', 'non-scaling-stroke']);
        const peak = sp(chart + 'peak', { 'aria-hidden': 'true' });
        ap(plot, ap(svg, area, line), peak);
        const dots = leaders.map(g => {
          const dot = bind(svgNode('circle', ['class', chart + 'dot', 'r', 3]), g);
          applyModelSwatchColor(dot, colours[g.id]);
          ap(svg, dot);
          return dot;
        });
        trend = item => {
          const series = item ? cols.map(c => c.by.get(item.id) || 0) : totals;
          const { pts, lineD, areaD } = buildSplinePaths(series, top);
          line.setAttribute('d', lineD);
          area.setAttribute('d', areaD);
          const max = Math.max(...series);
          peak.style.left = pts[series.indexOf(max)][0] / 10 + '%';
          peak.style.bottom = Math.min(99, max * 100 / top) + '%';
          dots.forEach((dot, i) => {
            dot.setAttribute('cx', pts[i][0]);
            dot.setAttribute('cy', pts[i][1]);
          });
        };
      }
      ap(wrap, ap(dv(HC + 'chart'), plot, axis));
      G.requestAnimationFrame?.(() => {
        if (isDestroyed?.() || !axis.isConnected) return;
        const ticks = usageCore.homeChartTicks(labels.map(l => Math.max(32, l.length * 6.5)), plot.clientWidth || 420);
        runGuardedMut(() => {
          for (const tk of ticks) {
            const lb = sp(chart + 'label', labels[tk.index]);
            lb.style.left = tk.left + 'px';
            ap(axis, lb);
          }
        });
      });
    }

    const rowFor = (g, name, sub) => {
      const item = sub || g;
      const row = bind(mk('button', sub ? model + '-tier' : model), g, sub);
      row.type = 'button';
      const sessions = item.multi ? '' : ' · ' + item.sessions + ' ' + (ui.sessionsUnit || 'sessions');
      const swarm = item.subagentTokens ? ' · ' + (ui.swarmBadge || fb[2]) + ' ' + ratio(item.subagentTokens, item) : '';
      row.title = name + sessions + swarm;
      rows.set(item, row);
      return row;
    };
    for (const g of groups) {
      const name = !g.multi && g.subs[0].tier ? g.id + ' · ' + g.subs[0].label : g.id;
      const row = rowFor(g, name);
      const cache = g.cacheHitRate == null ? '' : ' · ' + Math.round(g.cacheHitRate * 100) + '% ' + (ui.cacheShort || 'Cache');
      const split = fmtTok(g.inp) + ' ' + (ui.tokensInShort || fb[3]) + ' · ' + fmtTok(g.output) + ' ' + (ui.tokensOutShort || fb[4]) + cache;
      ap(list, ap(row, applyModelSwatchColor(sp(model + '-swatch'), colours[g.id]), sp(model + '-name', name),
        sp(model + '-split', split), sp(model + '-share', share(g.tokens))));
      if (!g.multi) continue;
      const box = dv(model + '-tiers', { role: 'group', 'aria-label': g.id });
      ap(list, box);
      for (const sub of g.subs) {
        const bar = applyModelSwatchColor(sp(model + '-swatch'), colours[g.id], sub.step);
        bar.setAttribute('data-ag-ramp', '1');
        bar.style.width = sub.tokens * 100 / (g.tokens || 1) + '%';
        const tierRow = rowFor(g, g.id + ' · ' + sub.label + ' ' + ratio(sub.tokens, g), sub);
        ap(box, ap(tierRow, sp(model + '-name', sub.label), ap(sp(model + '-track'), bar),
          sp(model + '-split', fmtTok(sub.tokens)), sp(model + '-share', share(sub.tokens))));
      }
    }
    const count = groups.length - limit;
    const showAll = expanded => {
      for (const g of groups.slice(limit)) rows.get(g).hidden = !expanded;
      more.textContent = expanded ? ui.showLess || 'Show less' : ui.showMoreN?.(count) || (ui.showMoreFmt || 'Show {0} more').replace('{0}', count);
      if (modelsExpanded !== expanded) onToggleExpanded(expanded);
      modelsExpanded = expanded;
    };
    if (count > 0) {
      more = bt(model + 's-more', '', ev => {
        ev.stopPropagation();
        showAll(!modelsExpanded);
        if (rows.get(active)?.hidden) select();
      });
      ap(list, more);
      showAll(modelsExpanded);
    }
    wrap.addEventListener('click', () => { if (active) select(); });
    const setFocus = id => select(groups.find(g => g.id === id));
    const restored = groups.find(g => g.id === focusedModelId);
    select(restored, restored?.multi ? restored.subs.find(s => s.tier === focusedTier) : undefined);
    ap(panel, ap(wrap, focusBar, list));
    return {
      setFocus,
      getFocus: () => active?.id || '',
      escape: () => {
        rows.get(active)?.focus?.();
        select(selected ? active : undefined);
      },
    };
  };

  const api = {
    MODELS_CHART_CSS,
    MODELS_CHART_I18N,
    normalizeChartLang,
    getChartStrings,
    resolveHomeModelColours,
    applyModelSwatchColor,
    groupHomeModels,
    renderModelsView,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  G.__agPrismHomeModelsChart = api;
})(typeof globalThis < 'u' ? globalThis : window);
