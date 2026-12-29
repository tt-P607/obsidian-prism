// Host Workbench Enhancer (host-workbench-enhancer.js)

(function (root) {
'use strict';
const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
if (!G) return;

const MIN_CODE_FOLD_LINES = 48;
const SONAR_DURATION_MS = 720;
const OUTLINE_HIDE_DELAY_MS = 220;

function markNoTr(e) {
if (e && e.setAttribute) {
for (const s of 'translate=no,data-no-translate=true,data-ag-localization-skip=true,data-agy-no-translate=true,data-antigravity-zh-skip=1'.split(',')) {
const p = s.split('=');
e.setAttribute(p[0], p[1]);
}
}
return e;
}

const SIDECAR_THEME_VARS =
'--background,--content,--shell,--body-background,--sidebar,--sidebar-muted,--sidebar-secondary,--card,--card-border,--border,--secondary,--secondary-foreground,--muted,--muted-foreground,--foreground,--placeholder,--primary,--primary-foreground,--accent,--link,--error,--warning,--success,--scrim,--ag-cs-tonal-0,--ag-cs-tonal-1,--ag-cs-tonal-2,--ag-cs-tonal-3,--ag-cs-tonal-4,--font-sans'.split(',');
/* @host-compat host-selectors.cjs#autoscrollViewport */
const S_VP = '[data-testid="autoscroll-viewport"]';
const S_CV = '[data-testid="conversation-view"]';
const S_RUN_BTN = '[data-testid="agent-input-box"] [data-testid="input-cancel-button"], [data-testid="agent-input-box"] [data-testid="stop-button"]';
/* @host-compat host-selectors.cjs#HOST_INTERACTION_SELECTORS */
const S_PANE_STOP = '[data-testid="aux-pane-split"],[data-tiling-pane],[data-split-panes],[data-testid="sidebar-split"]';
const S_SUB_SC = '[data-testid="subagent-tab-conversation"],[data-testid="side-question-tab-conversation"],[data-testid="side-question-panel"]';
const S_PANE_SCOPE = `${S_CV},${S_SUB_SC},[data-side-panel-body]`;
const S_NT = '[data-testid="conversation-navigator-turn"]';
const S_NG = '[data-testid="conversation-navigator-group"]';
const S_TRIG = '.ag-cs-nav-outline-trigger';
const A_OVC = 'data-ag-ov-sec-closing';

const UI_RAW = Object.fromEntries('zh-CN:折叠|展开|行|提问导航| 轮|收起步骤|已收起 | 项|已是最简|过滤本会话提问...|无匹配提问|章节|~zh-TW:摺疊|展開|行|提問導覽| 輪|收起步驟|已收起 | 項|已是最簡|過濾本會話提問...|無匹配提問|章節|~en:Fold|Expand|L|Outline| turns|Fold Steps|Folded ||All clean|Filter prompts...|No matching prompts|Chapter|Prompts~ja:折りたたむ|展開|行|プロンプト目次||手順を畳む||件畳みました|完了|質問を絞り込む...|一致なし|章|~ko:접기|펼치기|줄|질문 목차| 턴|단계 접기||개 접힘|완료|질문 검색...|일치 항목 없음|챕터|~es:Contraer|Expandir|L|Esquema| turnos|Contraer pasos|Contraído ||Todo limpio|Filtrar preguntas...|Sin coincidencias|Capítulo|Preguntas~fr:Replier|Déplier|L|Plan| tours|Replier étapes|Replié ||Tout est clair|Filtrer les requêtes...|Aucun résultat|Chapitre|Requêtes~de:Einklappen|Ausklappen|Z|Gliederung| Runden|Schritte einklappen|Eingeklappt ||Bereinigt|Prompts filtern...|Keine Treffer|Kapitel|Prompts~tr:Katla|Genişlet| satır|Anahat| tur|Adımları katla|Katlanan | adım|Katlanacak yok|İstemleri filtrele...|Eşleşen istem yok|Bölüm|İstemler~vi:Thu gọn|Mở rộng| dòng|Mục lục| lượt|Thu gọn bước|Đã thu gọn | bước|Đã gọn nhất|Lọc câu hỏi...|Không có kết quả|Chương|Câu hỏi~pt-BR:Recolher|Expandir| linhas|Sumário| turnos|Recolher etapas|Recolhidas | etapas|Nada para recolher|Filtrar prompts...|Nenhum prompt encontrado|Seção|Prompts~ru:Свернуть|Развернуть| стр.|Оглавление| ход.|Свернуть шаги|Свёрнуто | шаг.|Всё чисто|Фильтр запросов...|Нет совпадений|Глава|Запросы'.split('~').map((r) => { const i = r.indexOf(':'); return [r.slice(0, i), r.slice(i + 1)]; }));
const UI_STRINGS = {};
for (const k in UI_RAW) {
const a = UI_RAW[k].split('|');
UI_STRINGS[k] = { foldCode: (n) => `${a[0]} (${n}${a[2]})`, expandCode: (n) => `${a[1]} (${n}${a[2]})`, outlineBtn: a[3], outlineTitle: (n) => `${a[12] || a[3]} · ${n}${a[4]}`, foldSteps: a[5], foldedFeedback: (n) => (n > 0 ? `${a[6]}${n}${a[7]}` : a[8]), searchPlaceholder: a[9], emptyMatch: a[10], chapterBadge: a[11] };
}
UI_STRINGS.zh = UI_STRINGS['zh-CN'];
const isElementLike = (n) => !!(n && (n.nodeType === 1 || (n.nodeType === void 0 && typeof n.tagName === 'string')));

const L_MAP = [[/^(?:yue(?:$|[-])|zh-yue)|cantonese/, 'zh-CN'], [/^(?:zh-(?:tw|hant|hk|mo)|tw$|hant$)/, 'zh-TW'], [/^zh/, 'zh-CN'], [/^(?:ja|jp|japanese$)/, 'ja'], [/^(?:ko|kr|korean$)/, 'ko'], [/^(?:es|spanish$)/, 'es'], [/^(?:fr|french$)/, 'fr'], [/^(?:de|german$)/, 'de'], [/^(?:tr|turkish$|türkçe$|turkce$)/, 'tr'], [/^(?:vi|vietnamese$|tiếng việt$|tieng viet$)/, 'vi'], [/^(?:pt(?:-|$)|portuguese$|português$|portugues$)/, 'pt-BR'], [/^(?:ru(?:-|$)|russian$|русский$)/, 'ru']];
function normEnhLang(r) {
const l = String(r || '').trim().toLowerCase().replace(/_/g, '-');
if (!l || l === 'auto') return 'en';
for (const [re, c] of L_MAP) if (re.test(l)) return c;
return 'en';
}

const resolveLocalePack = (l) => UI_STRINGS[normEnhLang(l)] || UI_STRINGS.en;

function isEditableElement(el) {
const t = el && String(el.tagName || '').toUpperCase();
return !!(el && (t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || ga(el, 'contenteditable') === 'true' || el.isContentEditable || cl(el, '[contenteditable="true"],input,textarea,select,[role="textbox"]')));
}

const ga = (e, k) => e?.getAttribute?.(k);
const sa = (e, k, v) => e?.setAttribute?.(k, String(v));
const ha = (e, k) => !!e?.hasAttribute?.(k);
const ra = (e, k) => e?.removeAttribute?.(k);
const qs = (e, s) => e?.querySelector?.(s) || null;
const qa = (e, s) => e?.querySelectorAll?.(s) || [];
const cl = (e, s) => e?.closest?.(s) || null;
const isM = (e, s) => !!(e && (typeof e.matches === 'function' ? e.matches(s) : cl(e, s) === e));
const tagU = (e) => String(e?.tagName || '').toUpperCase();
const isFn = (f) => typeof f === 'function';
const hc = (e, c) => !!e?.classList?.contains?.(c);
const gR = (e) => e?.getBoundingClientRect?.();
const af = Array.from, mX = Math.max, mN = Math.min;

const A_DLG = 'data-ag-cs-settings-dlg',
A_NAV = 'data-ag-cs-settings-nav',
A_ACT = 'data-ag-cs-nav-active';
const S_NAV_KW =
/\b(?:general|appearance|shortcuts?|keybindings?|account|models?|agent|browser|mcp|notifications?|about|theme|editor|privacy|extensions?|plugins?|rules|workflows?|customiz|keyboard|billing|usage|terminal|voice|audio|skills?|language)\b|通用|常规|常規|一般|外观|外觀|外観|快捷键|快捷鍵|ショートカット|账户|帳戶|模型|智能体|浏览器|瀏覽器|通知|关于|關於|主题|主題|编辑器|編輯器|隐私|隱私|扩展|擴展|插件|规则|規則|工作流|键盘|鍵盤|用量|终端|終端|语音|語音|技能|语言|語言/i;
const S_ACT_BG = /^(?:(?:dark|light):)?(?:bg-secondary|bg-sidebar-secondary|bg-sidebar-accent|bg-accent|bg-muted)(?:\/\d+)?$/;
const S_ACT_BG2 = /^(?:(?:dark|light):)?(?:bg-secondary|bg-sidebar-secondary|bg-sidebar-accent)(?:\/\d+)?$/;
const normLbl = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const hasSCls = (el, re) => String(el.className || '').split(/\s+/).some((t) => re.test(t));
const R_PATHS = {
c0: ['M6.5 17.5H17.5A4 4 0 0 0 18.2 9.6A5.2 5.2 0 0 0 8.1 8.1A3.7 3.7 0 0 0 6.5 17.5Z'],
c1: ['M3.1 17.6V11.2C3.1 9.1 4.6 7.8 6.5 8.1C7.4 5.4 10.1 4.2 12.6 5C14.3 5.5 15.4 6.8 15.8 8.3C17.6 8.2 19.1 9.4 19.1 11.4', 'M5.4 11.4H21.2L18.9 18.2A1.4 1.4 0 0 1 17.5 19.2H4.2A1.2 1.2 0 0 1 3.1 17.7Z'],
r0: ['M3 7.5A2 2 0 0 1 5 5.5H9.6L11.4 7.5H19A2 2 0 0 1 21 9.5V17A2 2 0 0 1 19 19H5A2 2 0 0 1 3 17Z', 'M8.5 12.8A4.6 4.6 0 0 1 15.5 12.8', 'M10.4 14.8A2.3 2.3 0 0 1 13.6 14.8', 'M12 16.6H12.01'],
r1: ['M3 7.5A2 2 0 0 1 5 5.5H9.4L11.2 7.5H18.5A1.5 1.5 0 0 1 20 9V10.5H5.5L3 17.5Z', 'M5.5 10.5H21L18.8 18A1.5 1.5 0 0 1 17.4 19H4.2A1.2 1.2 0 0 1 3.1 17.4Z', 'M9.3 14.4A3.8 3.8 0 0 1 15.3 14.4', 'M12.3 16.4H12.31'],
};
const isTpOwned = (e) => !!(e && (ga(e, 'data-ag-prism-theme-pack-owned') === '1' || ga(e, 'data-ag-owned') === '1'));
const isLive = (e) => !!(e && e.isConnected !== false);
const findScrollFloorBox = (vp) => { for (let c = vp?.firstElementChild?.firstElementChild; c; c = c.nextElementSibling) if (isElementLike(c) && tagU(c) === 'DIV' && !isTpOwned(c)) return c; return null; };
const isDescOf = (a, n) => { for (let p = n; p; p = p.parentElement) if (p === a) return true; return false; };
let latestFiberProbe = null;

function syncSettingsDialogChrome(d, runMut, setA) {
if (!d?.querySelectorAll) return;
const dlgs = qa(d, '[role="dialog"]');
if (!dlgs.length) return;
const run = isFn(runMut) ? runMut : (f) => f();
const put = isFn(setA) ? setA : (e, k, v) => { if (e && ga(e, k) !== v) sa(e, k, v); };
const clr = (r, a, keep) => qa(r, `[${a}]`).forEach((e) => { if (e !== keep && ha(e, a)) ra(e, a); });
const navBtnsOf = (c) => {
const out = [];
for (const b of qa(c, 'button, [role="tab"], [role="menuitem"]')) {
if (!b || b.hidden || ga(b, 'aria-hidden') === 'true' || ga(b, 'role') === 'switch' || hc(b, 'agy-select-trigger') || cl(b, '[data-slot="toggle-group"], .agy-card, #ag-cs-settings-sec')) continue;
if (/\b(?:close|dismiss)\b|关闭|關閉|閉じる/i.test(`${ga(b, 'aria-label') || ''} ${ga(b, 'data-testid') || ''}`)) continue;
const t = normLbl(b.textContent);
if (t.length >= 1 && t.length <= 48) out.push(b);
}
return out;
};
run(() => {
for (const dlg of dlgs) {
if (!dlg || tagU(dlg) !== 'DIV' || hc(dlg, 'agy-overlay') || ha(dlg, 'data-hover-card-popup')) continue;
const cards = af(qa(dlg, '.agy-card')).filter((c) => hc(c, 'divide-y')), pSec = qs(dlg, '#ag-cs-settings-sec');
let panel = null;
for (const p of qa(dlg, 'div.p-6')) {
if (p.hidden) continue;
if (qs(p, '#ag-cs-settings-sec') || qs(p, '.agy-card') || qs(p, 'h2') || qs(p, 'div.space-y-2')) { panel = p; if (qs(p, '#ag-cs-settings-sec') || qs(p, '.agy-card')) break; }
}
if (!panel && cards.length) panel = cl(cards[0], 'div.p-6') || cards[0].parentElement;
if (!panel && pSec) panel = cl(pSec, 'div.p-6') || pSec.parentElement;
if (!panel) { const hs = qa(dlg, 'h2'); for (let j = hs.length - 1; j >= 0; j--) if (!hs[j].hidden && !cl(hs[j], 'nav, aside, #ag-cs-settings-sec')) { panel = hs[j].parentElement; break; } }
let navCol = null, navBtns = [], rBranch = panel;
const tryNav = (c) => {
if (!c || c === dlg || c === panel || (panel && isDescOf(c, panel)) || tagU(c) === 'BUTTON') return false;
if (hc(c, 'p-6') && qs(c, 'div.space-y-2')) return false;
const bs = navBtnsOf(c);
if (bs.length < 2) return false;
if (!/^(?:NAV|ASIDE)$/.test(tagU(c)) && bs.length < 3 && !bs.some((b) => S_NAV_KW.test(b.textContent || ''))) return false;
navCol = c; navBtns = bs; return true;
};
for (let cur = panel; cur && cur !== dlg && !navCol; cur = cur.parentElement) {
const ks = cur.parentElement?.children || [];
for (let k = 0; k < ks.length && ks[k] !== cur; k++) if (tryNav(ks[k])) { rBranch = cur; break; }
}
if (!navCol) for (const c of qa(dlg, 'nav, aside')) if (tryNav(c)) break;
const hs = af(qa(rBranch || panel || dlg, 'h2')).filter((h) => !h.hidden && !cl(h, '#ag-cs-settings-sec') && (!navCol || !isDescOf(navCol, h)));
const hTxt = normLbl(hs[0]?.textContent);
const isSet = !!((panel && navCol) || pSec || cards.length || (panel && hs.some((h) => S_NAV_KW.test(h.textContent || '')) && qs(panel, 'div.space-y-2')));
if (!isSet) { if (ha(dlg, A_DLG)) ra(dlg, A_DLG); clr(dlg, A_NAV, null); clr(dlg, A_ACT, null); continue; }
put(dlg, A_DLG, '1'); if (navCol) put(navCol, A_NAV, '1'); clr(dlg, A_NAV, navCol);

let act = null;
if (navBtns.length) {
const ah = navBtns.filter((b) => {
const ac = ga(b, 'aria-current'), ds = ga(b, 'data-state'), da = ga(b, 'data-active');
return (ac && ac !== 'false') || ds === 'active' || ds === 'selected' || (da != null && da !== 'false' && da !== '0') || ['aria-selected', 'aria-pressed', 'data-selected'].some((k) => ga(b, k) === 'true');
});
if (ah.length) act = (ah.length > 1 && hTxt && ah.find((b) => normLbl(b.textContent) === hTxt)) || ah[0];
if (!act && hTxt) act = navBtns.find((b) => normLbl(b.textContent) === hTxt) || null;
if (!act) {
const ch = navBtns.filter((b) => hasSCls(b, S_ACT_BG));
if (ch.length) act = ch.length === 1 ? ch[0] : ch.find((b) => hasSCls(b, S_ACT_BG2)) || ch[0];
}
if (!act && hTxt.length >= 2) {
act = navBtns.find((b) => { const bt = normLbl(b.textContent); return bt.length >= 2 && (hTxt.includes(bt) || bt.includes(hTxt)); }) || null;
}
}
if (act) put(act, A_ACT, '1');
clr(dlg, A_ACT, act);
}
});
}

function createHostEnhancerController(options = {}) {
const doc = options.doc || (typeof document !== 'undefined' ? document : null);
const win = options.win || (typeof window !== 'undefined' ? window : null);
const optFn = (k, d) => (isFn(options[k]) ? options[k] : d);
const getLang = optFn('getLang', () => {
const raw = doc?.documentElement?.getAttribute?.('data-ag-cs-lang');
return normEnhLang((raw && raw !== 'auto' ? raw : '') || win?.navigator?.language || 'en');
});
const getConfig = optFn('getConfig', () => ({}));
const extIsDestroyed = optFn('isDestroyed', () => false);
const extIsConvRunning = optFn('isConvRunning', null);
const mut = optFn('runGuardedMut', (fn) => fn());
const setA = optFn('setAttrIfChanged', (el, name, val) => {
if (el && ga(el, name) !== val) sa(el, name, val);
});
const tFn = optFn('t', null);
const getNow = optFn('now', Date.now);

const mk = (t, c, x, ...ks) => {
const e = doc.createElement(t);
if (c) e.className = c;
if (x != null) e.textContent = x;
for (const k of ks) if (k) e.appendChild(k);
return e;
};
const mkBtn = (c, x, ...ks) => { const b = mk('button', c, x, ...ks); b.type = 'button'; sa(b, 'data-no-press-spring', '1'); return b; };
const markOwn = (el, noI18n = true) => { if (noI18n) sa(el, 'data-ag-no-i18n', ''); sa(el, 'data-ag-owned', '1'); return markNoTr(el); };
const stopEv = (ev) => { ev?.preventDefault?.(); ev?.stopPropagation?.(); };
const cAF = (id) => { if (id && win?.cancelAnimationFrame) try { win.cancelAnimationFrame(id); } catch {} return 0; };
const cTO = (id) => { if (id) clearTimeout(id); return 0; };

let localDestroyed = false;
const isDead = () => localDestroyed || extIsDestroyed();
const dE = () => doc?.documentElement;

// ── Internal State & Cleanups ──────────────────────────────────────────
let cachedAttrKey = '';
let thSmp = null;
let lastSyncedLang = '';
let ifSig = new WeakMap();
let ifSz = new WeakMap();
const bFrames = new WeakSet();
const ifUns = [];
const bFloors = new WeakSet();
const flUns = [];
let iframeRo = null;

const pruneUnsubs = (list, all, boundSet) => {
for (let i = list.length - 1; i >= 0; i--) {
const rec = list[i];
if (all || (rec && rec.el && rec.el.isConnected === false)) {
list.splice(i, 1);
if (rec?.el && boundSet) boundSet.delete(rec.el);
try { (isFn(rec) ? rec : rec?.unsub)?.(); } catch {}
}
}
};

const codeLineCache = new WeakMap(), preSyncCache = new WeakMap(), hPr = new Set();
let cConv, cvC, cVp = [], cPm = [], cAm = [], cLr, cLc, lastOlStreamAt = 0;

const bRails = new WeakSet(), nrUns = [];
let actRail = null, olPop = null, olInp = null, olLst = null, olTit = null, olFold = null;
let olQ = '', outlineOpen = false, olSig = '', olActI = -1, olActB = null;
const olBtns = new Map();
let lastCascadeId = '', hoT = 0, ooR = 0, pendRail = null, ffT = 0, defT = null;
const sonarT = new Set(), ndT = new Set(), ovR = new Set();
let sgR = 0, sgC = null, lastAmbAt = 0, lAO = 0, ambT = 0;
let sidebarMoreExpanded = false, sbBtn = null;
const hostStyleIndex = (win?.__agPrismHostStyleIndex || G.__agPrismHostStyleIndex)?.create?.(doc) || null;
const middleAutoscroll = (win?.__agPrismMiddleAutoscroll || G.__agPrismMiddleAutoscroll)?.createMiddleAutoscrollController?.({ doc, win, isDestroyed: isDead }) || null;
const sidebarMotion = (win?.__agPrismSidebarMotion || G.__agPrismSidebarMotion)?.create?.(doc, win, getConfig) || null;

const clrA = (e, k) => { if (ha(e, k)) ra(e, k); };
const togA = (e, k, on) => { if (on) setA(e, k, '1'); else clrA(e, k); };
const clrT = (tid) => { if (tid) { clearTimeout(tid); ndT.delete(tid); } return 0; };
const inNavHov = (rel) => !!(rel && ((olPop && isDescOf(olPop, rel)) || (actRail && isDescOf(actRail, rel))));

const stats = {
postMessageCount: 0,
themeSampleCount: 0,
foldedCodeBlocks: 0,
jumpCount: 0,
foldedStepsLastRun: 0,
scrollGlideCount: 0,
healedScrollFloors: 0,
};

function getStrings() {
return resolveLocalePack(getLang());
}

const SB_M_K = 'zh-CN|zh-TW|en|ja|ko|es|fr|de|tr|vi|pt-BR|ru'.split('|');
const SB_M_V = { sidebarMoreLabel: '更多|更多|More|その他|더보기|Más|Plus|Mehr|Daha fazla|Thêm|Mais|Ещё'.split('|'), sidebarLessLabel: '收起|收起|Less|折りたたむ|접기|Menos|Moins|Weniger|Daha az|Thu gọn|Menos|Свернуть'.split('|') };
function getUiText(k, fb) {
if (tFn) { const v = tFn(k); if (typeof v === 'string' && v && v !== k) return v; }
const a = SB_M_V[k], i = a ? SB_M_K.indexOf(normEnhLang(getLang())) : -1;
return (a && (a[i] || a[2])) || fb || k;
}

function mkSvgIcon(k, sz = 14) {
const NS = 'http://www.w3.org/2000/svg';
if (!doc?.createElementNS) { const sp = doc.createElement('span'); sa(sp, 'aria-hidden', 'true'); return sp; }
const mkN = (t, a) => { const n = doc.createElementNS(NS, t); for (const [x, v] of Object.entries(a)) sa(n, x, v); return n; };
const svg = mkN('svg', { width: sz, height: sz, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': R_PATHS[k] ? '1.65' : '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
if (k === 'chevDown') svg.appendChild(mkN('polyline', { points: '6 9 12 15 18 9' }));
else if (k === 'moreDots') for (const cx of [6, 12, 18]) svg.appendChild(mkN('circle', { cx, cy: 12, r: 1.2, fill: 'currentColor', stroke: 'none' }));
else if (R_PATHS[k]) { sa(svg, 'data-ag-remote-dual-svg', k); for (const d of R_PATHS[k]) svg.appendChild(mkN('path', { d })); return markOwn(svg); }
return svg;
}

function checkConvRunning(scope = null) {
if (scope?.querySelector) {
if (extIsConvRunning && findAllConvViews().length <= 1) return !!extIsConvRunning();
if (scope.querySelector(S_RUN_BTN)) return true;
if (findAllConvViews().length > 1) return false;
}
if (extIsConvRunning) return !!extIsConvRunning();
return !!qs(doc, S_RUN_BTN);
}

function isFormalConv(cv) {
return !!(
isLive(cv) &&
cv.hidden !== true &&
cv.style?.display !== 'none' &&
!cv.closest?.('[data-testid="subagent-tab-conversation"]') &&
!cv.closest?.('.agy-home') &&
!cv.querySelector?.('.agy-home')
);
}

function findAllConvViews() {
if (!doc?.querySelectorAll) return [];
if (cvC?.length && cvC.every(isLive)) return cvC;
const views = doc.querySelectorAll(S_CV), out = [];
for (let i = 0; i < views.length; i++) if (isFormalConv(views[i])) out.push(views[i]);
return (cvC = out);
}

function findPrimaryConvView(hintEl = null) {
for (const c of [hintEl?.matches?.(S_CV) ? hintEl : cl(hintEl, S_CV), cl(doc?.activeElement, S_CV), cConv]) {
if (isFormalConv(c)) return (cConv = c);
}
const formal = findAllConvViews();
if (formal.length > 0) return (cConv = formal[0]);
const views = qa(doc, S_CV);
return (cConv = views[0] || null);
}

function findScrollViewport(startEl) {
if (startEl?.closest) {
const vp = startEl.closest(S_VP) || qs(startEl.closest(S_CV), S_VP);
if (vp) return vp;
}
return qs(findPrimaryConvView(startEl), S_VP) || qs(doc, S_VP);
}

// ── 1. Sidecar (`plugin://*`) 4-Theme PostMessage Bridge ───────────────
function readRootAttrKey() {
const html = dE();
if (!html) return '';
const cfg = getConfig() || {};
return [
...'style|theme|palette|light-preset|accent|corners|code-font'.split('|').map((s) => ga(html, 'data-ag-cs-' + s) || ''),
String(ga(html, 'style') || '').slice(0, 180),
String(doc?.body?.className || ''),
cfg.palette || '',
cfg.lightPreset || '',
cfg.accentTone || '',
].join('|');
}

function sampleRootTheme(force = false) {
const html = dE();
if (!html || !win?.getComputedStyle) return null;
const nextAttrKey = readRootAttrKey();
if (!force && thSmp && cachedAttrKey === nextAttrKey) return thSmp;
stats.themeSampleCount += 1;
const cs = win.getComputedStyle(html), vars = {}, sigParts = [];
for (const key of SIDECAR_THEME_VARS) {
const val = String(cs.getPropertyValue(key) || '').trim();
if (val) { vars[key] = val; sigParts.push(`${key}:${val}`); }
}
if (!vars['--accent'] && vars['--primary']) { vars['--accent'] = vars['--primary']; sigParts.push(`--accent:${vars['--accent']}`); }
const exp = ga(html, 'data-ag-cs-theme'), bCls = String(doc?.body?.className || ''), sch = String(cs.getPropertyValue('color-scheme') || '').toLowerCase();
const isLight = exp === 'light' || /\b(?:theme-light|light-theme|light)\b/.test(bCls) || (exp !== 'dark' && sch.includes('light') && !sch.includes('dark'));
const pal = ga(html, 'data-ag-cs-palette') || 'obsidian', lp = ga(html, 'data-ag-cs-light-preset') || 'crystal';
const themeType = isLight ? 'light' : 'dark';
const themeLabel = isLight ? (pal === 'host' ? 'prism-host-light' : `prism-${pal === 'warm' || pal === 'claude' ? 'alabaster' : lp}`) : `prism-${pal}`;
cachedAttrKey = nextAttrKey;
return (thSmp = { themeType, themeLabel, vars, sig: `${themeType}|${themeLabel}|${sigParts.join(';')}` });
}

function resolveIframeTargetOrigin(iframe) {
const raw = String(iframe?.getAttribute?.('src') ?? iframe?.src ?? '').trim();
if (!raw) return null;
const low = raw.toLowerCase();
if (low.startsWith('plugin://') || low.startsWith('vscode-webview://')) return '*';
if (/^https?:\/\//i.test(raw)) {
const m = /^(https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?)(?:[/?#]|$)/i.exec(raw);
if (!m) return null;
if (typeof URL === 'function') {
try { const u = new URL(raw), h = u.hostname.toLowerCase(); return h === '127.0.0.1' || h === 'localhost' ? u.origin : null; } catch { return null; }
}
return m[1].toLowerCase();
}
if (raw.startsWith('//') || raw.startsWith('\\') || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
const lo = win?.location?.origin;
return lo && /^https?:\/\//i.test(lo) ? lo : '*';
}

function pushThemeToIframe(iframe, sample, force = false) {
if (!iframe || !sample || (!force && ifSig.get(iframe) === sample.sig)) return false;
const targetOrigin = resolveIframeTargetOrigin(iframe), cw = iframe.contentWindow;
if (!targetOrigin || typeof cw?.postMessage !== 'function') return false;
try {
cw.postMessage({ type: 'theme-change', payload: { theme: sample.themeLabel, themeType: sample.themeType, cssVariables: { ...sample.vars } } }, targetOrigin);
ifSig.set(iframe, sample.sig);
stats.postMessageCount += 1;
return true;
} catch { return false; }
}

function querySidecarIframes() {
if (!doc?.querySelectorAll) return [];
const list = doc.querySelectorAll('iframe[data-testid="sidecar-iframe"], [data-testid="sidecar-iframe-slot"] iframe');
return list?.length ? af(list) : [];
}

function isIframeHidden(f, rectHint = null) {
if (!f || f.hidden === true || ga(f, 'aria-hidden') === 'true') return true;
const cached = rectHint && (rectHint.width !== undefined || rectHint.height !== undefined) ? rectHint : ifSz.get(f);
const r = cached || gR(f);
return !!(r && r.width <= 0 && r.height <= 0);
}

function pushIfVis(f, force, rectHint = null) {
const h = dE();
if (isDead() || hc(h, 'ag-th-sw') || ga(h, 'data-ag-br-vt-freeze') === '1' || isIframeHidden(f, rectHint)) return;
const s = sampleRootTheme(false);
if (s) pushThemeToIframe(f, s, force);
}

const getDomBus = () => (win && (win.__agDomBus || win.__agPrismDomBus)) || null;
const readRoSize = (e) => {
const bb = Array.isArray(e?.borderBoxSize) ? e.borderBoxSize[0] : e?.borderBoxSize;
if (bb && Number.isFinite(bb.inlineSize) && Number.isFinite(bb.blockSize)) return { width: bb.inlineSize, height: bb.blockSize };
const cb = Array.isArray(e?.contentBoxSize) ? e.contentBoxSize[0] : e?.contentBoxSize;
if (cb && Number.isFinite(cb.inlineSize) && Number.isFinite(cb.blockSize)) return { width: cb.inlineSize, height: cb.blockSize };
const cr = e?.contentRect;
return cr && (cr.width !== undefined || cr.height !== undefined) ? { width: cr.width, height: cr.height } : null;
};
const onIframeResizeEntry = (f, sz) => {
if (isDead() || !f) return;
if (sz) { ifSz.set(f, sz); if (sz.width > 0 || sz.height > 0) pushIfVis(f, false, sz); }
else { ifSz.delete(f); pushIfVis(f, false); }
};

const ensureSharedRo = () => {
if (!iframeRo && win?.ResizeObserver) {
iframeRo = new win.ResizeObserver((es) => {
if (isDead()) return;
for (const e of es || []) {
const t = e?.target;
if (!t) continue;
if (bFloors.has(t)) {
if (t.isConnected === false || isTpOwned(t) || tagU(t) !== 'DIV') continue;
const p2 = t.parentElement?.parentElement, vpQ = p2 && ga(p2, 'data-testid') === 'autoscroll-viewport' ? p2 : null;
const p3 = vpQ ? null : p2?.parentElement, vpIn = p3 && ga(p3, 'data-testid') === 'autoscroll-viewport' ? p3 : null;
if (vpIn && findScrollFloorBox(vpIn) === t.parentElement) { const sz = readRoSize(e); healFloor(vpIn, sz && sz.height > 0 ? sz.height : -1); }
else if (vpQ && findScrollFloorBox(vpQ) === t) healFloor(vpQ);
} else onIframeResizeEntry(t, readRoSize(e));
}
});
}
return iframeRo;
};

function syncSidecar(forceSample = false, addSc = null, inc = false) {
const h = dE();
if (isDead() || hc(h, 'ag-th-sw') || hc(h, 'no-transitions') || ga(h, 'data-ag-br-vt-freeze') === '1') return;
pruneUnsubs(ifUns, false, bFrames);
const iframes = inc && !forceSample ? scAdd(ifUns.map((r) => r.el), addSc, 'iframe[data-testid="sidecar-iframe"], [data-testid="sidecar-iframe-slot"] iframe') : querySidecarIframes();
if (!iframes.length) { if (forceSample) cachedAttrKey = ''; return; }
const bus = getDomBus();
if (!bus?.observeSize) ensureSharedRo();
const vis = [];
for (const frame of iframes) {
if (!bFrames.has(frame) && frame.addEventListener) {
bFrames.add(frame);
const onLoad = () => { ifSig.delete(frame); pushIfVis(frame, true); };
frame.addEventListener('load', onLoad);
let offSize = null;
if (bus?.observeSize) { try { offSize = bus.observeSize(frame, (sz) => onIframeResizeEntry(frame, { width: sz.width, height: sz.height })); } catch {} }
else { try { iframeRo?.observe?.(frame); } catch {} }
ifUns.push({ el: frame, unsub: () => { ifSz.delete(frame); try { frame.removeEventListener('load', onLoad); } catch {} try { if (offSize) offSize(); else iframeRo?.unobserve?.(frame); } catch {} } });
}
if (!isIframeHidden(frame)) vis.push(frame);
}
if (!vis.length) { if (forceSample) cachedAttrKey = ''; return; }
const need = forceSample || !thSmp || cachedAttrKey !== readRootAttrKey() || vis.some((f) => ifSig.get(f) !== thSmp.sig);
const sample = need ? sampleRootTheme(forceSample) : thSmp;
if (sample) for (const f of vis) pushThemeToIframe(f, sample, false);
}

function refOlLoc() {
const ui = getStrings();
mut(() => {
if (olInp) olInp.placeholder = ui.searchPlaceholder;
if (olFold && !ffT) olFold.textContent = ui.foldSteps;
qa(doc, S_TRIG).forEach((b) => setA(b, 'aria-label', ui.outlineBtn || 'Outline'));
});
if (outlineOpen) rndOlPop();
else if (olPop && olLst) rndOlList();
}

function flushTh(force) {
if (isDead()) return;
lastSyncedLang = String(getLang() || '');
if (force) ifSig = new WeakMap();
syncSidecar(Boolean(force));
refCfLbl();
refOlLoc();
syncSidebarOverflowTools();
try { win?.__agPrismInlineDiff?.sync?.(getConfig(), { t: tFn, getLang, runGuardedMut: mut, setAttrIfChanged: setA }); } catch {}
}

function onThemeChange(force = true) {
if (isDead()) return;
defT = cTO(defT);
if (hc(dE(), 'ag-th-sw') || hc(dE(), 'no-transitions')) {
defT = setTimeout(() => { defT = 0; if (!isDead()) (win?.requestIdleCallback ? win.requestIdleCallback(() => flushTh(force), { timeout: 240 }) : flushTh(force)); }, 380);
return;
}
flushTh(force);
}

// ── 2. Code Block Sticky Header & Manual Fold (>= 48 Lines) ────────────
function resolveCodeCardParts(pre) {
if (!isElementLike(pre)) return null;
const card = pre.firstElementChild;
if (!isElementLike(card) || tagU(card) !== 'DIV') return null;
const kids = card.children;
if (!kids || kids.length < 2) return null;
const header = kids[0], body = kids[1];
if (!isElementLike(header) || !isElementLike(body)) return null;
const hc = String(header.className || '');
if (!hc.includes('border-b') && !hc.includes('justify-between') && !header.querySelector?.('button')) return null;
return { card, header, body };
}

function countCodeLines(bodyEl) {
if (!bodyEl) return 0;
const ln = bodyEl.querySelectorAll?.('.code-line');
if (ln?.length > 0) return ln.length;
const rawText = String(bodyEl.textContent || ''), len = rawText.length, cached = codeLineCache.get(bodyEl);
if (cached && cached.textLen === len) return cached.lineCount;
let count = 0;
const end = len > 0 && rawText.charCodeAt(len - 1) === 10 ? len - 1 : len;
if (end > 0) {
count = 1;
for (let pos = 0; (pos = rawText.indexOf('\n', pos)) !== -1 && pos < end; pos += 1) count += 1;
}
codeLineCache.set(bodyEl, { textLen: len, lineCount: count });
return count;
}

function fmtFoldLbl(folded, n) { const ui = getStrings(); return folded ? ui.expandCode(n) : ui.foldCode(n); }
function togCodeFold(card, btn) {
if (!card || !btn) return;
const n = parseInt(ga(btn, 'data-lines') || '0', 10) || MIN_CODE_FOLD_LINES;
if (ga(card, 'data-ag-cs-code-folded') !== '1') {
const vp = findScrollViewport(card), cr = gR(card), vr = gR(vp);
mut(() => { sa(card, 'data-ag-cs-code-folded', '1'); sa(btn, 'aria-expanded', 'false'); btn.textContent = fmtFoldLbl(true, n); });
stats.foldedCodeBlocks += 1;
if (vp && cr && vr && cr.top < vr.top) vp.scrollTop = mX(0, (vp.scrollTop || 0) + Math.round(cr.top - vr.top - 12));
} else mut(() => { ra(card, 'data-ag-cs-code-folded'); sa(btn, 'aria-expanded', 'true'); btn.textContent = fmtFoldLbl(false, n); });
}
const leafLen = (n) => {
if (!n) return 0;
if (n.nodeType === 3) return (n.data ?? n.nodeValue ?? '').length;
const cns = n.childNodes;
if (cns && cns.length === 1 && cns[0]?.nodeType === 3) return (cns[0].data ?? cns[0].nodeValue ?? '').length;
return cns && cns.length > 1 ? cns.length : String(n.textContent || '').length;
};
function getPreBodyStamp(body) {
if (!body) return '';
const ch = body.children, cLen = ch ? ch.length : 0;
if (cLen > 1) { const f = ch[0], fSub = f?.children; return `c:${cLen}:${fSub?.length > 0 ? `n${fSub.length}` : leafLen(f)}:${leafLen(ch[cLen - 1])}`; }
const target = cLen === 1 ? ch[0] : body, sub = target.children;
return sub && sub.length > 1 ? `s:${sub.length}:${leafLen(sub[sub.length - 1])}` : `t:${leafLen(target)}`;
}
function hasFollowingSiblingInResp(pre, resp) {
if (!pre || !resp) return false;
for (let cur = pre; cur && cur !== resp; cur = cur.parentElement) if (cur.nextElementSibling) return true;
return false;
}
const collectScoped = (scopes, sel, upSel = null) => {
const out = [], seen = new Set();
const add = (el) => { if (el && !seen.has(el) && (!upSel || cl(el, upSel))) { seen.add(el); out.push(el); } };
for (const sc of scopes) {
if (!isLive(sc)) continue;
if (isM(sc, sel)) { add(sc); continue; }
const up = cl(sc, sel);
if (up) { add(up); continue; }
if (isFn(sc.querySelectorAll)) for (const el of qa(sc, sel)) add(el);
}
return out;
};
const scAdd = (a, sc, sel) => {
const o = a.filter(isLive);
if (sc) for (const x of collectScoped(sc, sel)) if (!o.includes(x)) o.push(x);
return o;
};
const S_PRE_HOST = '[data-testid="planner-response-text"],[data-testid="agent-response"],[data-testid="artifact-view"]';
function syncCodeBlocks(scanScopes = null, activeConv = null, addSc = null, inc = false) {
if (isDead() || !doc?.querySelectorAll) return;
for (const p of hPr) if (!isLive(p)) hPr.delete(p);
let pres = inc && !addSc && activeConv && cLc === activeConv && isLive(cLr)
? af(new Set([...hPr, ...qa(cLr, 'pre')]))
: scanScopes?.length
? scAdd([...hPr], scanScopes, 'pre').filter((el) => cl(el, S_PRE_HOST))
: qa(doc, '[data-testid="planner-response-text"] pre,[data-testid="agent-response"] pre,[data-testid="artifact-view"] pre');
if (!pres.length) return;
const convScopes = isLive(activeConv) ? [activeConv] : (() => { const vs = findAllConvViews(); return vs.length > 0 ? vs : [findPrimaryConvView()].filter(Boolean); })();
const streamingPres = new Set(), lastRespByConv = new Map();
let defaultLastResp = null, anyConvRunning = false;
for (let v = 0; v < convScopes.length; v++) {
const cv = convScopes[v];
let lr;
if (cv === activeConv && inc && cLc === cv && isLive(cLr)) {
lr = cLr;
if (addSc) { const nr = collectScoped(addSc, '[data-testid="planner-response-text"],[data-testid="agent-response"]'); if (nr.length) lr = nr[nr.length - 1]; }
} else {
const rs = qa(cv, '[data-testid="planner-response-text"],[data-testid="agent-response"]');
lr = rs[rs.length - 1] || null;
}
if (cv === activeConv || convScopes.length === 1) { cLc = cv; cLr = lr; }
if (lr) {
lastRespByConv.set(cv, lr);
if (!defaultLastResp) defaultLastResp = lr;
if (checkConvRunning(cv)) {
anyConvRunning = true;
const rPres = qa(lr, 'pre'), tailPre = rPres.length > 0 ? rPres[rPres.length - 1] : null;
if (tailPre && !hasFollowingSiblingInResp(tailPre, lr)) streamingPres.add(tailPre);
}
}
}
const curLang = lastSyncedLang || String(getLang() || ''), isHot = anyConvRunning || !!getDomBus()?.isBusy?.();
const AF = 'data-ag-cs-code-folded', AS = 'data-ag-cs-code-sticky', AR = 'data-ag-cs-rich-pre';
mut(() => {
for (let i = 0; i < pres.length; i++) {
const pre = pres[i];
if (streamingPres.has(pre)) { hPr.add(pre); if (ga(pre, AR) !== '1' && tagU(pre.firstElementChild) === 'DIV') setA(pre, AR, '1'); continue; }
const prevRec = preSyncCache.get(pre);
const recValid = prevRec && prevRec.lang === curLang && ga(prevRec.header, AS) === '1' && (prevRec.lineCount < MIN_CODE_FOLD_LINES || (isLive(prevRec.btn) && prevRec.btn.parentElement));
if (recValid && prevRec.sealed) { hPr.delete(pre); continue; }
const prevBody = prevRec?.body, curCn = prevBody?.childNodes?.length || 0;
if (recValid && prevBody && prevRec.cn === curCn && isHot && prevRec.stamp === getPreBodyStamp(prevBody)) { hPr.add(pre); continue; }
let hasDirectDiv = false;
for (const c of pre.children || []) { if (tagU(c) === 'DIV') { hasDirectDiv = true; break; } }
if (hasDirectDiv) setA(pre, AR, '1'); else clrA(pre, AR);
const ownCv = cl(pre, S_CV), lastResp = (ownCv && lastRespByConv.get(ownCv)) || defaultLastResp;
const canSeal = !!(lastResp && !cl(pre, '[data-testid="artifact-view"]') && (!lastResp.contains?.(pre) || hasFollowingSiblingInResp(pre, lastResp)));
if (canSeal) hPr.delete(pre); else hPr.add(pre);
if (recValid && prevBody && prevRec.cn === curCn && prevRec.stamp === getPreBodyStamp(prevBody)) { if (canSeal) prevRec.sealed = true; continue; }
const parts = resolveCodeCardParts(pre);
if (!parts) continue;
const { card, header, body } = parts;
setA(header, AS, '1');
const lineCount = countCodeLines(body);
let btn = prevRec?.btn?.parentElement ? prevRec.btn : qs(header, '.ag-cs-code-fold-btn');
if (lineCount < MIN_CODE_FOLD_LINES) {
btn?.remove(); clrA(card, AF);
preSyncCache.set(pre, { header, body, btn: null, lineCount, lang: curLang, cn: body.childNodes?.length || 0, stamp: getPreBodyStamp(body), sealed: canSeal });
continue;
}
const folded = ga(card, AF) === '1', lbl = fmtFoldLbl(folded, lineCount);
if (btn) {
setA(btn, 'data-lines', String(lineCount));
setA(btn, 'aria-expanded', folded ? 'false' : 'true');
if (btn.textContent !== lbl) btn.textContent = lbl;
} else {
btn = markOwn(mkBtn('ag-cs-code-fold-btn', lbl));
sa(btn, 'data-lines', lineCount); sa(btn, 'aria-expanded', folded ? 'false' : 'true');
btn.addEventListener('click', (ev) => { stopEv(ev); togCodeFold(card, btn); });
const lc = header.lastElementChild;
if (lc && lc !== header.firstElementChild && tagU(lc) === 'DIV') lc.insertBefore(btn, lc.firstChild); else header.appendChild(btn);
}
preSyncCache.set(pre, { header, body, btn, lineCount, lang: curLang, cn: body.childNodes?.length || 0, stamp: getPreBodyStamp(body), sealed: canSeal });
}
});
}
function refCfLbl() {
const btns = qa(doc, '.ag-cs-code-fold-btn');
if (btns.length) mut(() => { for (const b of btns) b.textContent = fmtFoldLbl(ga(b, 'aria-expanded') === 'false', parseInt(ga(b, 'data-lines') || '0', 10) || MIN_CODE_FOLD_LINES); });
}
function pSonar(target) {
if (!target) return;
mut(() => sa(target, 'data-ag-cs-sonar', '1'));
const tid = setTimeout(() => { sonarT.delete(tid); if (!isDead() && target.isConnected !== false) mut(() => ra(target, 'data-ag-cs-sonar')); }, SONAR_DURATION_MS);
sonarT.add(tid);
}
function scrToTop(target) {
if (!target) return;
const vp = findScrollViewport(target), tr = gR(target), vr = gR(vp);
if (vp && tr && vr && vr.height > 0) {
const top = mX(0, Math.round((vp.scrollTop || 0) + (tr.top - vr.top) - 16));
if (isFn(vp.scrollTo)) vp.scrollTo({ top, behavior: 'smooth' }); else vp.scrollTop = top;
return;
}
target.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
}
function getMountedUserTurns(convView) {
const root = convView || findPrimaryConvView();
if (!root?.querySelectorAll) return [];
const steps = af(qa(root, '[data-testid="user-input-step"]'));
return steps.length ? steps : af(qa(root, '[data-testid="user-message-bubble"]'));
}
function pickJumpTarget(conv, turns, delta) {
const vr = gR(findScrollViewport(conv)), ay = vr && vr.height > 0 ? vr.top + 36 : 80;
let idx = -1;
if (delta < 0) {
for (let i = turns.length - 1; i >= 0; i--) { const r = gR(turns[i]); if (r && r.top < ay - 8) { idx = i; break; } }
if (idx < 0) idx = 0;
} else {
for (let i = 0; i < turns.length; i++) { const r = gR(turns[i]); if (r && r.top > ay + 8) { idx = i; break; } }
if (idx < 0) idx = turns.length - 1;
}
return turns[idx] || null;
}
function jumpUserTurn(delta, targetEl = null) {
if (isDead() || !delta) return false;
const conv = findPrimaryConvView(targetEl), turns = getMountedUserTurns(conv);
if (!turns.length) return false;
const bus = getDomBus();
if (bus?.measure && bus?.mutate) {
let target = null;
bus.measure('wb:jump-r', () => { if (!isDead()) target = pickJumpTarget(conv, turns, delta); });
bus.mutate('wb:jump-w', () => { if (isDead() || !target) return; scrToTop(target); pSonar(target); stats.jumpCount++; });
return true;
}
const target = pickJumpTarget(conv, turns, delta);
if (!target) return false;
scrToTop(target); pSonar(target); stats.jumpCount++;
return true;
}

let foldRafId = 0;
const cancelFoldRaf = () => { foldRafId = cAF(foldRafId); };

function foldHistoricalSteps(convOverride = null) {
if (isDead() || !doc) return 0;
cancelFoldRaf();
const conv = convOverride || cl(actRail, S_CV) || findPrimaryConvView();
if (!conv?.querySelectorAll) return 0;
const uSteps = getMountedUserTurns(conv), lastU = uSteps[uSteps.length - 1] || null;
const aResps = af(qa(conv, '[data-testid="agent-response"]')), lastA = aResps[aResps.length - 1] || null;
const multi = aResps.length >= 2 || uSteps.length >= 2;
const cols = af(qa(conv, '[data-testid="worked-for-collapsible"][aria-expanded="true"], [data-testid="thinking-collapsible-trigger"][aria-expanded="true"]'));
const tgts = [];
for (let i = 0; i < cols.length; i++) {
const b = cols[i];
if (multi ? (lastA?.contains?.(b) || (lastU?.compareDocumentPosition?.(b) & 4)) : i === cols.length - 1) continue;
if (ga(b, 'aria-expanded') === 'true' && isFn(b.click)) tgts.push(b);
}
const clickPair = (s) => {
for (let k = s; k < mN(tgts.length, s + 2); k++) {
const b = tgts[k];
if (isLive(b) && ga(b, 'aria-expanded') === 'true') try { b.click(); } catch {}
}
};
const total = tgts.length;
stats.foldedStepsLastRun = total;
if (total <= 4 || !isFn(requestAnimationFrame)) {
for (let i = 0; i < total; i += 2) clickPair(i);
return total;
}
clickPair(0);
let cur = 2;
const step = () => { foldRafId = 0; if (isDead()) return; clickPair(cur); cur += 2; if (cur < tgts.length) foldRafId = requestAnimationFrame(step); };
foldRafId = requestAnimationFrame(step);
return total;
}

function extractPromptSnippet(stepEl) {
if (!stepEl) return '';
const contentEl = qs(stepEl, '[data-testid="user-message-content"]') || qs(stepEl, '[data-testid="user-message-bubble"]') || stepEl;
const raw = String(contentEl.textContent || '').replace(/\s+/g, ' ').trim();
return raw.length > 68 ? `${raw.slice(0, 66)}…` : raw || '(Prompt)';
}

function parseTurnDotMeta(dot) {
const a = String(ga(dot, 'aria-label') || ''), ns = a.match(/\d+/g);
if (!ns) return { turn: 0, total: 0 };
if (ns.length >= 2) return { turn: +ns[0] || 0, total: +ns[1] || 0 };
return /(?:of|\/|共)\s*\d+/i.test(a) ? { turn: 0, total: +ns[0] || 0 } : { turn: +ns[0] || 0, total: 0 };
}

function isTurnDotActive(dot) {
if (!dot) return false;
return ['aria-current', 'data-active', 'data-selected'].some((k) => ga(dot, k) === 'true') || ga(dot, 'data-state') === 'active' || !!qs(dot, '[data-active="true"], .bg-primary, .bg-foreground');
}

function isGrpCardVis() {
for (const c of qa(doc, '[data-testid="conversation-navigator-group-card"]')) {
if (!isLive(c) || c.hidden) continue;
const d = c.style?.getPropertyValue ? c.style.getPropertyValue('display') : c.style?.display;
if (d !== 'none') return true;
}
return false;
}

let lastOutModAt = 0, lastOutModRail = null, lastOutModCid = '', lastOutModCnt = -1, lastOutModRes = null;
function colOlMod(navRail) {
const conv = cl(navRail, S_CV) || findPrimaryConvView(), steps = getMountedUserTurns(conv), now = getNow();
const hit = !!(lastOutModRes && lastOutModRail === navRail && lastOutModCid === lastCascadeId && lastOutModCnt === steps.length && now - lastOutModAt < 100);
const chapters = hit ? lastOutModRes.chapters : (navRail ? af(qa(navRail, S_NG)).map((btn) => ({ btn, label: String(ga(btn, 'aria-label') || ga(btn, 'data-group-key') || '').trim() })) : []);
const dots = hit ? lastOutModRes._d : (navRail ? af(qa(navRail, S_NT)) : []), pd = hit ? lastOutModRes._p : dots.map(parseTurnDotMeta);
let total = hit ? lastOutModRes.totalTurns : 0, actTurn = 0;
for (let i = 0; i < dots.length; i++) {
if (!hit && pd[i].total > total) total = pd[i].total;
if (!actTurn && pd[i].turn > 0 && isTurnDotActive(dots[i])) actTurn = pd[i].turn;
}
if (!total) total = steps.length;
const exact = hit ? lastOutModRes._e : (steps.length > 0 && pd.length === steps.length && pd.every((d) => d.turn > 0));
let actIdx = steps.length - 1;
if (exact && actTurn > 0) { const di = pd.findIndex((d) => d.turn === actTurn); if (di >= 0) actIdx = di; }
else if (steps.length > 0) {
const vr = gR(findScrollViewport(conv)), midY = vr && vr.height > 0 ? vr.top + vr.height * 0.35 : 240, bus = getDomBus();
for (let i = 0; i < steps.length; i++) {
if (bus?.isSkipped?.(steps[i])) continue;
const r = gR(steps[i]);
if (r) { if (r.top <= midY) actIdx = i; else break; }
}
}
if (hit) { for (let i = 0; i < lastOutModRes.items.length; i++) lastOutModRes.items[i].active = i === actIdx; return lastOutModRes; }
let start = mX(1, total - steps.length + 1);
if (!exact && actTurn > 0 && actIdx >= 0 && steps.length > 0) start = mX(1, mN(start, actTurn - actIdx));
const items = steps.map((el, i) => ({ el, turnNum: exact ? pd[i].turn : start + i, text: extractPromptSnippet(el), active: i === actIdx }));
lastOutModRail = navRail; lastOutModCid = lastCascadeId; lastOutModCnt = steps.length; lastOutModAt = now;
return (lastOutModRes = { totalTurns: mX(total, items.length), chapters, items, _d: dots, _p: pd, _e: exact });
}

const cOOR = () => { ooR = cAF(ooR); pendRail = null; };
const cHOT = () => { hoT = cTO(hoT); };
function schOO(rail) {
if (isDead() || !doc) return;
cHOT();
if (!isFn(win?.requestAnimationFrame)) { openNavOutline(rail); return; }
pendRail = rail;
if (!ooR) ooR = win.requestAnimationFrame(() => { const r = pendRail; ooR = 0; pendRail = null; if (!isDead()) openNavOutline(r); });
}
function schHO() { cOOR(); cHOT(); hoT = setTimeout(() => { hoT = 0; closeNavOutline(); }, OUTLINE_HIDE_DELAY_MS); }

function ensOlPop(hp) {
if (olPop && olPop.parentElement === hp) return olPop;
if (olPop) olPop.remove();
if (!doc || !hp) return null;
const ui = getStrings(), title = mk('span', 'ag-cs-nav-outline-title'), foldBtn = mkBtn('ag-cs-nav-fold-steps-btn', ui.foldSteps);
foldBtn.addEventListener('click', (ev) => {
stopEv(ev);
foldBtn.textContent = getStrings().foldedFeedback(foldHistoricalSteps());
ffT = cTO(ffT);
ffT = setTimeout(() => { ffT = 0; if (!isDead() && olFold) olFold.textContent = getStrings().foldSteps; }, 1200);
});
const search = mk('input', 'ag-cs-nav-outline-search');
search.type = 'search'; search.placeholder = ui.searchPlaceholder;
search.addEventListener('input', () => { olQ = String(search.value || '').trim().toLowerCase(); rndOlList(); });
search.addEventListener('keydown', (ev) => {
if (ev.key === 'Escape') { ev.stopPropagation(); closeNavOutline(); }
else if (ev.key === 'Enter') qs(olLst, 'button.ag-cs-nav-outline-item, button.ag-cs-nav-outline-chapter')?.click?.();
});
const list = mk('div', 'ag-cs-nav-outline-list');
const pop = markOwn(mk('div', 'ag-cs-nav-outline-popover', null, mk('div', 'ag-cs-nav-outline-head', null, title, foldBtn), mk('div', 'ag-cs-nav-outline-search-wrap', null, search), list));
sa(pop, 'role', 'region'); pop.hidden = true;
pop.addEventListener('pointerenter', cHOT);
pop.addEventListener('pointerleave', (ev) => { if (doc.activeElement === search || inNavHov(ev?.relatedTarget)) return; schHO(); });
hp.appendChild(pop);
olPop = pop; olTit = title; olFold = foldBtn; olInp = search; olLst = list;
olSig = ''; olActI = -1; olActB = null; olBtns.clear();
return pop;
}
function readCurrentCascadeId(convOverride = null) {
const cv = convOverride || cl(actRail, S_CV) || findPrimaryConvView();
return String(ga(cv, 'data-cascade-id') || ga(cl(cv, '[data-cascade-id]'), 'data-cascade-id') || ga(qs(cv, '[data-cascade-id]'), 'data-cascade-id') || ga(qs(doc, '[data-cascade-id]'), 'data-cascade-id') || '').trim();
}
function syncCascadeChange(closeIfOpen = true, convOverride = null) {
const nextCid = readCurrentCascadeId(convOverride);
if (nextCid === lastCascadeId) return false;
const hadPrev = Boolean(lastCascadeId); lastCascadeId = nextCid;
if (!hadPrev && !nextCid) return false;
olSig = ''; olActI = -1; olActB = null; olBtns.clear(); olQ = ''; lastOutModRes = null;
if (olInp?.value) olInp.value = '';
if (closeIfOpen && outlineOpen) closeNavOutline();
return true;
}
function rndOlList(forceRebuild = false, preModel = null) {
if (!olLst || !doc) return;
const cc = syncCascadeChange(false), ui = getStrings(), model = preModel || colOlMod(actRail), q = olQ;
const sp = [lastCascadeId, lastSyncedLang, model.totalTurns, q, model.chapters.length, model.items.length];
for (let i = 0; i < model.chapters.length; i++) sp.push(model.chapters[i].label);
let actIdx = -1;
for (let i = 0; i < model.items.length; i++) { const it = model.items[i]; if (it.active) actIdx = i; sp.push(`${it.turnNum}:${it.text}`); }
const ns = sp.join('\x1f');
if (!forceRebuild && !cc && ns === olSig && olLst.firstChild) {
for (let i = 0; i < model.items.length; i++) { const btn = olBtns.get(i); if (btn) btn.__agTurnEl = model.items[i].el; }
if (actIdx !== olActI) {
const nb = actIdx >= 0 ? olBtns.get(actIdx) || null : null;
mut(() => { if (olActB && olActB !== nb) ra(olActB, 'data-active'); if (nb) setA(nb, 'data-active', '1'); });
olActB = nb; olActI = actIdx;
}
return;
}
olSig = ns; olActI = actIdx; olActB = null; olBtns.clear();
mut(() => {
if (olTit) olTit.textContent = ui.outlineTitle(model.totalTurns);
while (olLst.firstChild) olLst.removeChild(olLst.firstChild);
let cnt = 0;
for (let i = 0; i < model.chapters.length; i++) {
const ch = model.chapters[i];
if (q && !ch.label.toLowerCase().includes(q)) continue;
const row = mkBtn('ag-cs-nav-outline-chapter', null, mk('span', 'ag-cs-nav-outline-badge', ui.chapterBadge), mk('span', 'ag-cs-nav-outline-text', ch.label));
row.addEventListener('click', (ev) => { stopEv(ev); try { ch.btn.click?.(); } catch {} });
olLst.appendChild(row); cnt++;
}
for (let i = 0; i < model.items.length; i++) {
const it = model.items[i], numStr = `#${it.turnNum}`;
if (q && !it.text.toLowerCase().includes(q) && !numStr.includes(q)) continue;
const row = mkBtn('ag-cs-nav-outline-item', null, mk('span', 'ag-cs-nav-outline-num', numStr), mk('span', 'ag-cs-nav-outline-text', it.text));
sa(row, 'data-turn-num', it.turnNum); row.__agTurnEl = it.el;
if (it.active) { sa(row, 'data-active', '1'); olActB = row; }
olBtns.set(i, row);
row.addEventListener('click', (ev) => { stopEv(ev); const t = row.__agTurnEl || it.el; scrToTop(t); pSonar(t); stats.jumpCount++; });
olLst.appendChild(row); cnt++;
}
if (!cnt) olLst.appendChild(mk('div', 'ag-cs-nav-outline-empty', ui.emptyMatch));
});
}
function rndOlPop() {
const rail = actRail || qs(doc, '[data-testid="conversation-navigator"]');
if (!rail) return null;
actRail = rail;
const hp = cl(rail, S_CV) || rail.parentElement || doc?.body;
if (!hp) return null;
const preModel = colOlMod(rail);
let pop = null;
mut(() => {
pop = ensOlPop(hp);
if (!pop) return;
const ui = getStrings();
if (olInp) olInp.placeholder = ui.searchPlaceholder;
if (olFold && !ffT) olFold.textContent = ui.foldSteps;
});
if (!pop) return null;
rndOlList(false, preModel);
return pop;
}
function openNavOutline(railOverride = null) {
cOOR();
if (isDead() || !doc || isGrpCardVis()) return false;
cHOT();
const rail = railOverride || qs(doc, '[data-testid="conversation-navigator"]');
if (!rail) return false;
actRail = rail;
const pop = rndOlPop();
if (!pop) return false;
outlineOpen = true;
mut(() => { pop.hidden = false; sa(pop, 'data-open', '1'); });
return true;
}
function closeNavOutline() {
cOOR(); cHOT(); outlineOpen = false;
if (olPop) mut(() => { ra(olPop, 'data-open'); olPop.hidden = true; });
}
const MIN_OUTLINE_TURNS = 4;
const hasBaseAttr = (el) => !!(el && (ha(el, 'data-base-ui-tooltip-trigger') || ha(el, 'data-trigger-disabled') || ha(el, 'data-turn-index')));
function countNavTurns(rail) {
if (!rail) return 0;
const dots = af(qa(rail, S_NT));
let n = dots.length;
for (let i = 0; i < dots.length; i++) {
const m = parseTurnDotMeta(dots[i]);
if (m.total > n) n = m.total;
if (m.turn > n) n = m.turn;
}
if (n >= MIN_OUTLINE_TURNS) return n;
const conv = cl(rail, S_CV) || findPrimaryConvView();
return mX(n, getMountedUserTurns(conv).length);
}
function syncRailTrig(rail) {
if (!rail || !isLive(rail)) return null;
let trigBtn = qs(rail, S_TRIG) || null;
if (countNavTurns(rail) < MIN_OUTLINE_TURNS) {
if (trigBtn) mut(() => trigBtn.remove());
if (outlineOpen && (!actRail || actRail === rail)) closeNavOutline();
return null;
}
if (!trigBtn && doc.createElement && rail.appendChild) {
trigBtn = markOwn(mkBtn('ag-cs-nav-outline-trigger', '☰'), false);
sa(trigBtn, 'aria-label', getStrings().outlineBtn || 'Outline');
trigBtn.addEventListener('pointerenter', () => schOO(rail), { passive: true });
trigBtn.addEventListener('click', (ev) => { ev?.stopPropagation?.(); outlineOpen ? closeNavOutline() : openNavOutline(rail); });
mut(() => rail.appendChild(trigBtn));
}
return trigBtn;
}
function syncNavRails(addSc = null, inc = false) {
if (isDead() || !doc?.querySelectorAll) return;
pruneUnsubs(nrUns, false, bRails);
const rails = inc ? (addSc ? collectScoped(addSc, '[data-testid="conversation-navigator"]') : []) : qa(doc, '[data-testid="conversation-navigator"]'), PO = { passive: true };
for (let i = 0; i < rails.length; i++) {
const rail = rails[i];
if (bRails.has(rail) || !isFn(rail.addEventListener)) continue;
bRails.add(rail);
let lHT = null, lHAt = 0, lHTy = '', bEl = null, bAt = -1, bCnt = -1, bHit = false;
const hKind = new WeakMap();
const kindOf = (t) => {
if (!t || typeof t !== 'object') return 0;
let k = hKind.get(t);
if (k === undefined) { k = cl(t, S_TRIG) ? 1 : cl(t, S_NG) ? 2 : cl(t, S_NT) ? 3 : 0; hKind.set(t, k); }
return k;
};
const hasBaseUi = (now, tgt, k) => {
if (k === 3 && hasBaseAttr(tgt)) { bEl = tgt; bAt = now; bCnt = rail.children?.length ?? -1; return (bHit = true); }
const cnt = rail.children?.length ?? -1;
if (bAt >= 0 && cnt === bCnt && now - bAt < 250) {
if (!bHit) return false;
if (isLive(bEl) && hasBaseAttr(bEl)) return true;
}
bAt = now; bCnt = cnt;
bEl = qs(rail, `${S_NT}[data-base-ui-tooltip-trigger],${S_NT}[data-trigger-disabled],${S_NT}[data-turn-index]`);
return (bHit = !!bEl);
};
const onHov = (ev) => {
const tgt = ev?.target || null, evT = ev?.type || '', now = getNow();
if (tgt && tgt === lHT && ((evT === 'pointerover' && lHTy === 'pointerenter' && now - lHAt < 60) || (evT === lHTy && now - lHAt < 24))) return;
const k = kindOf(tgt), onTrig = k === 1, onGrp = k === 2;
lHT = tgt; lHAt = now; lHTy = evT;
if (!onTrig && (onGrp || hasBaseUi(now, tgt, k))) {
if (outlineOpen && doc.activeElement !== olInp) { if (onGrp || k === 3) closeNavOutline(); else schHO(); }
return;
}
if (outlineOpen && actRail === rail && isLive(olPop)) { cHOT(); return; }
if (countNavTurns(rail) < MIN_OUTLINE_TURNS) return;
if (!isGrpCardVis()) schOO(rail);
};
const onLeave = (ev) => {
if (ev?.relatedTarget && (isDescOf(rail, ev.relatedTarget) || inNavHov(ev.relatedTarget))) return;
lHT = null; lHTy = ''; schHO();
};
const evs = [['pointerenter', onHov], ['pointerover', onHov], ['pointerleave', onLeave]];
for (const [t, f] of evs) rail.addEventListener(t, f, PO);
nrUns.push({ el: rail, unsub: () => { try { for (const [t, f] of evs) rail.removeEventListener(t, f, PO); qs(rail, S_TRIG)?.remove?.(); } catch {} } });
}
for (let i = 0; i < nrUns.length; i++) syncRailTrig(nrUns[i].el);
if (outlineOpen && isLive(olPop)) {
if (isGrpCardVis() && doc.activeElement !== olInp) closeNavOutline();
else { const now = getNow(); if (!checkConvRunning() || now - lastOlStreamAt >= 200) { lastOlStreamAt = now; rndOlList(); } }
}
}

let cachedFiberKey = '';
const hostBr = () => G.__agHostBridge;
function readReactFiber(el) {
if (!el || typeof el !== 'object') return null;
const hb = hostBr();
if (hb?.getFiber) return hb.getFiber(el);
if (cachedFiberKey && el[cachedFiberKey]) return el[cachedFiberKey];
const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$') || x.startsWith('__reactInternalInstance$'));
return k ? el[(cachedFiberKey = k)] : null;
}
function isPermOptionSelected(optEl) {
if (!optEl) return false;
if (ga(optEl, 'aria-checked') === 'true' || ga(optEl, 'aria-selected') === 'true' || ga(optEl, 'data-selected') === 'true') return true;
try { for (let d = 0, f = readReactFiber(optEl); d < 8 && f; d++, f = f.return) if (f.memoizedProps && typeof f.memoizedProps.selected === 'boolean') return f.memoizedProps.selected; } catch {}
return false;
}
function syncPermissionsMenuState(addSc = null, inc = false) {
if (isDead() || !doc?.querySelectorAll) return;
const menus = inc ? (cPm = scAdd(cPm, addSc, '[data-testid="permissions-menu"]')) : (cPm = af(qa(doc, '[data-testid="permissions-menu"]')));
if (!menus.length) return;
mut(() => {
for (const menu of menus) {
for (const o of qa(menu, '[data-testid^="permissions-preset-option-"]')) togA(o, 'data-ag-perm-selected', isPermOptionSelected(o));
const prev = qs(menu, '[data-testid="permissions-sandbox-hint"]')?.previousElementSibling;
if (prev && (ga(prev, 'role') === 'separator' || !ha(prev, 'data-testid'))) setA(prev, 'data-ag-perm-sandbox-sep', '1');
}
});
}
function hasActiveFiberSubagents(secEl) {
if (!secEl) return false;
try {
const btn = qs(secEl, 'button') || secEl;
for (let d = 0, f = readReactFiber(btn); d < 9 && f; d++, f = f.return)
for (let s = 0, st = f.memoizedState; s < 8 && st; s++, st = st.next) { const v = st.memoizedState; if (v && typeof v === 'object' && Array.isArray(v.activeRootIds) && v.activeRootIds.length > 0) return true; }
} catch {}
return false;
}
function probeActiveFiberSubagents(targetDoc = doc) {
const out = { activeCount: 0, activeRootIds: [], hasActive: false };
if (!targetDoc?.querySelectorAll) return out;
const seenIds = new Set();
const anchors = [
...qa(targetDoc, '[data-testid="overview-panel"] .p-1'),
...qa(targetDoc, '[data-side-panel-body], [data-testid="pane-titlebar-toolbar"], [data-testid="conversation-view"], button[title="Swarm"], [data-testid="toggle-aux-sidebar"], [data-testid="toggle-overview-panel"]'),
];
for (let i = 0; i < anchors.length && i < 12; i += 1) {
const el = anchors[i];
if (!el) continue;
try {
const btn = qs(el, 'button') || el;
for (let d = 0, f = readReactFiber(btn); d < 18 && f; d += 1, f = f.return) {
for (let s = 0, st = f.memoizedState; s < 10 && st; s += 1, st = st.next) {
const v = st.memoizedState;
if (v && typeof v === 'object' && Array.isArray(v.activeRootIds) && v.activeRootIds.length > 0) {
for (const rid of v.activeRootIds) if (rid != null) seenIds.add(String(rid));
}
}
}
} catch {}
}
let ids = af(seenIds);
if (ids.length) {
try {
const st = (hostBr()?.getStore?.(targetDoc) || G.__agPrismBorealisModules?.userProfile?.getCachedStore?.(targetDoc))?.getState?.();
const sums = st?.trajectorySummaries?.summaries;
if (sums && typeof sums === 'object') {
const cid = String(st.conversation?.convoState?.cascadeId || st.conversation?.cascadeId || '').trim();
const byP = cid ? st.trajectorySummaries?.indexes?.byParent?.[cid] : null;
ids = ids.filter((id) => {
const sum = sums[id];
if (cid && id === cid) return false;
if (cid && sum && !byP?.[id] && sum.parentConversationId !== cid && sum.rootConversationId !== cid) return false;
if (!sum || typeof sum !== 'object') return true;
if (sum.killed === true || sum.isBackgroundTask === true) return false;
const tt = String(sum.trajectoryType || sum.trajectoryMetadata?.trajectoryType || '');
if (/background.?task/i.test(tt)) return false;
const wc = Array.isArray(sum.waitingSteps) ? sum.waitingSteps.length : (Number(sum.waitingSteps) || 0);
return !((Number(sum.backgroundTaskCount) || 0) > 0 && sum.status !== 2 && wc === 0 && !sum.hasRunningSubagents && !sum.hasActiveChildren);
});
}
} catch {}
}
out.activeRootIds = ids;
out.activeCount = ids.length;
out.hasActive = out.activeCount > 0;
return out;
}
let cachedFiberBridge = { activeCount: 0, activeRootIds: [], hasActive: false, updatedAt: 0 };
const getCachedFiberSubagents = (targetDoc, force = false) => {
const d = targetDoc || doc;
const now = getNow();
if (d === doc && !force && cachedFiberBridge.updatedAt > 0 && now - cachedFiberBridge.updatedAt < 250) return cachedFiberBridge;
const res = { ...probeActiveFiberSubagents(d), updatedAt: now };
if (d === doc) {
cachedFiberBridge = res;
if (G.__agPrismHostEnhancer) G.__agPrismHostEnhancer._activeFiberSubagents = res;
}
return res;
};
const myFiberProbe = (targetDoc) => getCachedFiberSubagents(targetDoc, false);
latestFiberProbe = myFiberProbe;
const activeOvRun = new Set();
const isOvVis = (el) => !!(isLive(el) && !el.hidden && ga(el, 'aria-hidden') !== 'true' && ga(el, 'data-state') !== 'closed' && !ha(el, 'data-ending-style') && el.style?.display !== 'none' && el.style?.visibility !== 'hidden' && !/(?:^|\s)(?:hidden|invisible|opacity-0|pointer-events-none)(?:\s|$)/.test(el.className || ''));
const AMB_SEL = '[data-testid="subagent-node"],[data-testid="running-row"],[data-testid="background-task-row"],[data-testid="step-plan"],[data-testid="overview-panel"],[data-ag-cs-overview-shell="1"]';
const isBorealisTheme = () => { const hb = hostBr(); return hb?.isExternalTheme ? hb.isExternalTheme(doc) : !!(ga(dE(), 'data-ag-theme-id') && ga(dE(), 'data-ag-theme-id') !== 'classic'); };
let hadAmbMarks = true, hadRemIcons = true;
function syncAmb(force = false, scanScopes = null, isO = false, inc = false, addSc = null) {
if (isDead() || !doc?.querySelectorAll) return;
if (isBorealisTheme()) {
ambT = clrT(ambT);
if (!hadAmbMarks && !activeOvRun.size) return;
hadAmbMarks = false;
const RA = ['data-ag-sub-running', 'data-ag-sp-running', 'data-ag-sub-sec-running', 'data-ag-overview-running'];
if (activeOvRun.size || qs(doc, RA.map((a) => `[${a}]`).join())) {
mut(() => { for (const a of RA) qa(doc, `[${a}]`).forEach((el) => clrA(el, a)); activeOvRun.clear(); });
}
return;
}
hadAmbMarks = true;
const now = getNow(), wMs = getDomBus()?.isStreaming?.() ? 250 : 120;
const byO = isO && (!lAO || now - lAO >= wMs);
if (!force && !byO && now - lastAmbAt < wMs) {
if (!ambT) { ambT = setTimeout(() => { ndT.delete(ambT); ambT = 0; syncAmb(true); }, mX(16, wMs - (now - lastAmbAt))); ndT.add(ambT); }
return;
}
ambT = clrT(ambT); lastAmbAt = now; if (isO) lAO = now;
const SP = '[data-testid="status-loading-spinner"], [data-testid="status-task-running"]', scoped = !force && !isO && (inc || scanScopes?.length > 0);
const matched = inc && !force && !isO ? (cAm = scAdd(cAm, addSc, AMB_SEL)) : scoped ? collectScoped(scanScopes, AMB_SEL) : (cAm = af(qa(doc, AMB_SEL)));
if (!matched.length && !activeOvRun.size) return;
const rows = [], sps = [], ovPanels = [], ovShells = [];
for (const el of matched) {
const tid = ga(el, 'data-testid');
if (tid === 'subagent-node' || tid === 'running-row' || tid === 'background-task-row') rows.push(el);
else if (tid === 'step-plan') sps.push(el);
else if (tid === 'overview-panel') ovPanels.push(el);
if (ga(el, 'data-ag-cs-overview-shell') === '1') ovShells.push(el);
}
let anyInRun = null;
const getAnyInRun = () => {
if (anyInRun !== null) return anyInRun;
anyInRun = false;
for (const rp of qa(doc, '[data-testid="running-items-panel"].grid-rows-\\[1fr\\]')) if (qs(rp, SP)) { anyInRun = true; break; }
return anyInRun;
};
mut(() => {
for (const r of rows) togA(r, 'data-ag-sub-running', qs(r, SP));
for (const sp of sps) togA(sp, 'data-ag-sp-running', qs(sp, '[data-testid="step-plan-item"][data-status="in_progress"] [data-testid="status-loading-spinner"]'));
const liveOv = new Set();
for (const ovPanel of ovPanels) {
const ovShell = cl(ovPanel, '[data-ag-cs-overview-shell="1"]') || ovPanel.parentElement || null;
const vis = isOvVis(ovPanel) && (!ovShell || isOvVis(ovShell));
const ovCv = vis ? cl(ovPanel, S_CV) : null;
const localRun = vis && (ovCv ? !!qs(qs(ovCv, '[data-testid="running-items-panel"].grid-rows-\\[1fr\\]'), SP) : getAnyInRun());
let ovRun = vis && (localRun || !!qs(ovPanel, SP));
for (const sec of qa(ovPanel, '.p-1')) {
const hb = qs(sec, 'button');
if (!hb) continue;
const secRun = vis && (!!qs(sec, SP) || hasActiveFiberSubagents(sec));
togA(hb, 'data-ag-sub-sec-running', secRun);
if (secRun) ovRun = true;
}
if (ovShell) {
togA(ovShell, 'data-ag-overview-running', ovRun);
if (ovRun) { liveOv.add(ovShell); activeOvRun.add(ovShell); } else activeOvRun.delete(ovShell);
}
}
for (const sh of ovShells) if (!liveOv.has(sh)) { clrA(sh, 'data-ag-overview-running'); activeOvRun.delete(sh); }
for (const sh of [...activeOvRun]) {
if (!liveOv.has(sh) && (!scoped || !isOvVis(sh) || !isOvVis(qs(sh, '[data-testid="overview-panel"]')))) {
clrA(sh, 'data-ag-overview-running'); activeOvRun.delete(sh);
}
}
});
}
function cGlide() {
sgR = cAF(sgR);
if (typeof sgC === 'function') { try { sgC(); } catch {} sgC = null; }
}
const isRmNow = () => {
if ((getConfig() || {}).motionLevel === 'off' || ga(dE(), 'data-ag-cs-motion') === 'off') return true;
if (isFn(win?.__agPrismReducedMotion)) return !!win.__agPrismReducedMotion(doc, win);
if (ga(dE(), 'data-ag-cs-ignore-rm') === '1') return false;
return !!win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
};
function findLocVp(btnEl) {
for (let cur = btnEl?.parentElement; cur && cur !== doc.body && cur !== doc.documentElement; cur = cur.parentElement) {
if (isM(cur, S_PANE_STOP)) break;
if (isM(cur, S_VP) || ga(cur, 'data-testid') === 'autoscroll-viewport') return cur;
for (const cand of qa(cur, S_VP)) {
let crossed = false;
for (let p = cand.parentElement; p && p !== cur; p = p.parentElement) { if (isM(p, S_PANE_STOP) || (!isM(cur, S_SUB_SC) && isM(p, S_SUB_SC))) { crossed = true; break; } }
if (!crossed) return cand;
}
if (ha(cur, 'data-autoscroll-overlay-host') || isM(cur, S_PANE_SCOPE)) break;
}
return null;
}
const TOP_BTN_RE = /(?:scroll\s*to\s*top|back\s*to\s*top|\u9876\u90e8|\u9802\u90e8|\u5148\u982d|\ub9e8\s*\uc704|arriba|haut|oben|yukari|len\s*dau|topo)/i;
function isScrollTopBtn(el) {
if (!el) return false;
const cls = typeof el.className === 'string' ? el.className : String(ga(el, 'class') || '');
if (hc(el, 'bottom-4') || /\bbottom-\d+\b/.test(cls)) return false;
if (hc(el, 'top-4') || /\btop-\d+\b/.test(cls)) return true;
const meta = `${ga(el, 'aria-label') || ''} ${ga(el, 'title') || ''} ${ga(el, 'data-testid') || ''}`;
if (TOP_BTN_RE.test(meta) || (el.style?.top && !el.style?.bottom)) return true;
const pd = ga(qs(el, 'path'), 'd') || '';
return !!(pd && pd.includes('L480-780') && !pd.includes('L480-180'));
}
function runFastScrollToBottom(btnEl) {
if (isDead() || !doc || !win || isScrollTopBtn(btnEl)) return false;
if ((getConfig() || {}).scrollBottomMotion === 'instant' || isRmNow()) return false;
const vp = findLocVp(btnEl);
if (!vp) return false;
if (qs(vp, '[data-testid="detached-window-spacer"]')) { cGlide(); return false; }
const maxS = mX(0, (vp.scrollHeight || 0) - (vp.clientHeight || 0)), start = vp.scrollTop || 0, dist = maxS - start;
if (dist <= 24 || !win.requestAnimationFrame) { vp.scrollTop = maxS; return true; }
cGlide();
const dur = mX(340, mN(540, Math.round(250 + Math.sqrt(dist) * 6.5)));
const nowFn = isFn(win.performance?.now) ? () => win.performance.now() : getNow, t0 = nowFn();
sa(btnEl, 'data-ag-scrolling', '1');
const stop = () => cGlide(), evs = ['wheel', 'pointerdown', 'touchstart'];
for (const ev of evs) vp.addEventListener?.(ev, stop, { passive: true, once: true });
win.addEventListener?.('keydown', stop, { passive: true, once: true });
sgC = () => { ra(btnEl, 'data-ag-scrolling'); for (const ev of evs) vp.removeEventListener?.(ev, stop); win.removeEventListener?.('keydown', stop); };
stats.scrollGlideCount++;
const step = () => {
if (isDead()) return cGlide();
const t = mN(1, (nowFn() - t0) / dur), tgt = mX(0, (vp.scrollHeight || 0) - (vp.clientHeight || 0));
vp.scrollTop = t < 1 ? start + (tgt - start) * (1 - Math.pow(1 - t, 3.6)) : tgt;
if (t < 1) sgR = win.requestAnimationFrame(step); else cGlide();
};
sgR = win.requestAnimationFrame(step);
return true;
}
/* @host-compat host-selectors.cjs#autoscrollViewport (heal runaway AutoScroll min-height void) */
function staleQ(vp, h = -1) {
if (isDead() || !isLive(vp) || sgR) return null;
const q = findScrollFloorBox(vp), n = q?.firstElementChild, r = q?.style?.minHeight;
if (!isLive(n) || !r || !r.endsWith('px')) return null;
const m = parseFloat(r), v = vp.clientHeight || 0, ih = h > 0 ? h : (n.offsetHeight || 0);
if (!(isFinite(m) && m > 0 && v > 0 && ih > 0 && m - ih >= mN(120, Math.round(v * 0.25)))) return null;
const st = vp.scrollTop || 0, sh = vp.scrollHeight || 0;
return sh - v - st > 120 && ih < st + v ? null : q;
}
function healFloor(vp, h = -1) {
const q = staleQ(vp, h);
if (!q) return false;
mut(() => { q.style.minHeight = ''; });
stats.healedScrollFloors++;
return true;
}
function readFloor(addSc = null, inc = false, activeConv = null) {
if (isDead() || !doc) return null;
pruneUnsubs(flUns, false, bFloors);
const vps = inc ? (cVp = scAdd(cVp, addSc, S_VP)) : (cVp = af(qa(doc, S_VP)));
if (inc && !vps.length && activeConv) { const v = qs(activeConv, S_VP); if (v) vps.push(v); }
if (!vps.length) return null;
const bus = getDomBus(), clr = [];
const watch = (el, vp, isIn) => {
if (bFloors.has(el)) return;
bFloors.add(el);
let off = null;
if (bus?.observeSize) try { off = bus.observeSize(el, (sz) => healFloor(vp, isIn && sz?.height > 0 ? sz.height : -1)); } catch {}
else try { ensureSharedRo()?.observe?.(el); } catch {}
flUns.push({ el, unsub: () => { try { off ? off() : iframeRo?.unobserve?.(el); } catch {} } });
};
for (const vp of vps) {
const q = findScrollFloorBox(vp), n = q?.firstElementChild;
if (!q || !isLive(n)) continue;
if (staleQ(vp)) clr.push(q);
watch(n, vp, 1); watch(q, vp, 0);
}
return clr.length ? clr : null;
}
const CS_STALE = 45000;
let crT = 0, crAt = 0, cCtx = null;
const readCloudCtx = () => {
if (cCtx?.store && typeof cCtx.retry === 'function') return cCtx;
if (options.hostStore && typeof options.retryCloudSummaries === 'function') return (cCtx = { store: options.hostStore, retry: options.retryCloudSummaries });
const f = readReactFiber(doc?.getElementById?.('root') || doc?.body?.firstElementChild), s0 = f?.current || f?.stateNode?.current || f;
if (!s0) return cCtx;
let store = cCtx?.store || null, retry = cCtx?.retry || null;
const seen = new Set(), q = [s0];
for (let i = 0; i < q.length && i < 12000; i++) {
const c = q[i];
if (!c || typeof c !== 'object' || seen.has(c)) continue;
seen.add(c);
const mp = c.memoizedProps, v = mp?.value;
if (!store && v?.store?.getState) store = v.store;
if (!retry && typeof (v?.retryCloudSummaries || mp?.retryCloudSummaries) === 'function') retry = () => (v?.retryCloudSummaries ? v.retryCloudSummaries() : mp.retryCloudSummaries());
if (store && retry) break;
if (c.child) q.push(c.child);
if (c.sibling) q.push(c.sibling);
}
return store || retry ? (cCtx = { store, retry }) : cCtx;
};
const sumMs = (r) => {
if (!r) return 0;
if (typeof r === 'number' || typeof r === 'bigint') { const n = Number(r); return isFinite(n) && n > 0 ? (n < 1e11 ? n * 1000 : n) : 0; }
if (typeof r === 'string') { const p = Date.parse(r); return isFinite(p) ? p : 0; }
const s = Number(r.seconds); return isFinite(s) && s > 0 ? s * 1000 + Math.floor((Number(r.nanos) || 0) / 1e6) : 0;
};
function syncCloudSummaryStallGuard() {
if (isDead() || !doc || doc.hidden) { crT = cTO(crT); return; }
const ctx = readCloudCtx(), sums = ctx?.store?.getState?.()?.trajectorySummaries?.summaries;
if (!sums || typeof ctx?.retry !== 'function') { crT = cTO(crT); return; }
const now = getNow();
let wait = Infinity, stale = 0, run = 0;
for (const s of Object.values(sums)) {
if (!s?.cloud || !s.notFullyIdle || s.archived || s.killed) continue;
run = 1;
const m = sumMs(s.lastModifiedTime) || sumMs(s.updatedAt), age = m > 0 ? now - m : CS_STALE;
if (age >= CS_STALE) { stale = 1; break; }
wait = mN(wait, mX(1000, CS_STALE - age));
}
if (!run) { crT = cTO(crT); return; }
if (stale) {
const cl = crAt > 0 ? CS_STALE - (now - crAt) : 0;
if (cl <= 0) { crT = cTO(crT); crAt = now; try { ctx.retry(); stats.cloudRetryCount = (stats.cloudRetryCount || 0) + 1; } catch {} return; }
wait = mN(wait, mX(1000, cl));
}
if (!crT && isFinite(wait)) { crT = setTimeout(() => { crT = 0; syncCloudSummaryStallGuard(); }, mN(wait, CS_STALE)); crT?.unref?.(); }
}
const clrRemIcons = () => doc?.querySelectorAll && mut(() => {
qa(doc, '[data-ag-remote-dual-svg]').forEach((n) => n.remove());
qa(doc, '[data-ag-remote-orig-hidden="1"]').forEach((n) => { ra(n, 'data-ag-remote-orig-hidden'); if (n.style) n.style.display = ''; });
qa(doc, '[data-ag-remote-icon-state]').forEach((n) => ra(n, 'data-ag-remote-icon-state'));
});
function syncNativeRemoteProjectIcons() {
if (isDead() || !doc?.querySelectorAll) return;
const ext = isBorealisTheme();
if (ext) { if (hadRemIcons) { hadRemIcons = false; clrRemIcons(); } } else hadRemIcons = true;
const hs = qa(doc, '[data-testid="project-header"][data-project-icon="cloud"],[data-testid="project-header"][data-project-icon="remote_control"]');
if (!hs.length) return;
mut(() => {
for (const h of hs) {
if (cl(h, '.ag-prism-partitions-root') || ga(h, 'data-ag-owned') === '1') continue;
const k = ga(h, 'data-project-icon') || 'cloud';
setA(h, 'data-ag-remote-kind', k);
if (ext) continue;
const sl = qs(h, '[data-testid="project-header-icon"]');
if (!sl || ga(sl, 'data-ag-br-icon-swapped') === '1') continue;
const op = ga(h, 'aria-expanded') === 'true', sg = `${k}:${op ? 'open' : 'closed'}`;
if (ga(sl, 'data-ag-remote-icon-state') === sg && qs(sl, '[data-ag-remote-dual-svg]')) continue;
for (const c of af(sl.children || [])) { if (ha(c, 'data-ag-remote-dual-svg')) c.remove(); else if (tagU(c) === 'SVG' || ha(c, 'data-ag-remote-orig-hidden')) { sa(c, 'data-ag-remote-orig-hidden', '1'); if (c.style) c.style.display = 'none'; } }
sl.appendChild(mkSvgIcon((k === 'remote_control' ? 'r' : 'c') + (op ? '1' : '0'), 15)); setA(sl, 'data-ag-remote-icon-state', sg);
}
});
}
function syncSidebarOverflowTools() {
if (isDead() || !doc) return;
const nav = qs(doc, '[data-testid="sidebar-navigation-items"]');
if (!nav) return;
const items = af(nav.children || []).filter((ch) => isElementLike(ch) && !hc(ch, 'ag-cs-sb-more-wrap'));
const cfg = getConfig() || {}, on = cfg.sidebarRestyle !== false && cfg.sidebarNavFold === 'on', ov = on ? items.slice(1) : [];
const AH = 'data-ag-sb-more-hidden', AI = 'data-ag-sb-more-item';
if (!on || !ov.length) {
const old = qs(nav, '.ag-cs-sb-more-wrap');
if (old || items.some((x) => ha(x, AH) || ha(x, AI))) mut(() => { for (const x of items) { clrA(x, AH); clrA(x, AI); } old?.remove(); });
sbBtn = null; if (!on) sidebarMoreExpanded = false; return;
}
mut(() => {
for (let i = 0; i < items.length; i++) {
const x = items[i];
if (i === 0) { clrA(x, AH); clrA(x, AI); }
else if (sidebarMoreExpanded) { clrA(x, AH); setA(x, AI, '1'); }
else { setA(x, AH, '1'); clrA(x, AI); }
}
let wrap = qs(nav, '.ag-cs-sb-more-wrap');
if (!wrap) {
const btn = mk('button', 'ag-cs-sb-more-btn', null, mk('span', 'ag-cs-sb-more-lead', null, mkSvgIcon('moreDots', 14), mk('span', 'ag-cs-sb-more-lbl')), mk('span', 'ag-cs-sb-more-chev', null, mkSvgIcon('chevDown', 13)));
btn.type = 'button'; sa(btn, 'data-testid', 'ag-sidebar-more-toggle');
btn.addEventListener('click', (e) => { stopEv(e); sidebarMoreExpanded = !sidebarMoreExpanded; syncSidebarOverflowTools(); });
wrap = markOwn(mk('div', 'ag-cs-sb-more-wrap', null, btn)); nav.appendChild(wrap);
sbBtn = btn;
} else sbBtn = qs(wrap, '.ag-cs-sb-more-btn');
if (sbBtn) {
setA(sbBtn, 'aria-expanded', sidebarMoreExpanded ? 'true' : 'false');
const lbl = qs(sbBtn, '.ag-cs-sb-more-lbl');
if (lbl) { const txt = sidebarMoreExpanded ? getUiText('sidebarLessLabel', 'Less') : `${getUiText('sidebarMoreLabel', 'More')} (${ov.length})`; if (lbl.textContent !== txt) lbl.textContent = txt; }
}
});
}
function shouldAnimateNonDiff() {
return Boolean(win?.requestAnimationFrame && doc?.getElementById && (doc.getElementById('ag-prism-css') || doc.getElementById('prism-style')) && !isRmNow());
}
const Q_EXP = '[data-testid="queued-messages-expand-button"]', A_QA = 'data-ag-queued-act';
function findQueuedMessageRow(btn, card) {
let cur = btn?.parentElement;
for (let d = 0; d < 6 && cur && cur !== card; d++, cur = cur.parentElement) {
if (qs(cur, Q_EXP)) return null;
const tid = ga(cur, 'data-testid') || '';
if (tagU(cur) === 'LI' || (tid.includes('queued-message') && tid !== 'queued-messages-card')) return cur;
if (af(cur.children || []).some((k) => isElementLike(k) && k !== btn && !k.contains?.(btn) && tagU(k) !== 'BUTTON')) return cur;
}
const fb = btn?.parentElement;
return fb && fb !== card && !qs(fb, Q_EXP) ? fb : null;
}
function trigQAct(btn, card) {
if (isDead() || !btn || !card || ga(btn, 'data-testid') === 'queued-messages-expand-button') return false;
const meta = `${ga(btn, 'data-testid') || ''} ${ga(btn, 'aria-label') || ''} ${ga(btn, 'title') || ''}`;
if (!/send|delete|remove|trash|发送|發送|删除|刪除|送信|削除|전송|삭제/i.test(meta) && /\bedit\b|编辑|編輯|編集|수정/i.test(meta)) return false;
if (isRmNow()) return false;
const row = findQueuedMessageRow(btn, card);
if (!row) return false;
clrT(row._agQueuedActTimer);
mut(() => setA(row, A_QA, '1'));
const tid = setTimeout(() => { ndT.delete(tid); row._agQueuedActTimer = 0; if (!isDead() && isLive(row) && ha(row, A_QA)) mut(() => ra(row, A_QA)); }, 220);
row._agQueuedActTimer = tid; ndT.add(tid); return true;
}
function clrOvT(secEl) {
if (!secEl) return;
for (const k of ['_agOvCloseTimer', '_agOvOpenTimer']) secEl[k] = clrT(secEl[k]);
if (secEl._agOvOpenRaf) { ovR.delete(secEl._agOvOpenRaf); secEl._agOvOpenRaf = cAF(secEl._agOvOpenRaf); }
}
function setOvAnim(secEl, btn, mode) {
let applied = false;
mut(() => { for (const ch of secEl?.children || []) { if (!ch || ch === btn) continue; if (mode) { sa(ch, 'data-ag-ov-sec-anim', mode); applied = true; } else clrA(ch, 'data-ag-ov-sec-anim'); } });
return applied;
}
function schOvClr(secEl, btn) {
clrT(secEl._agOvOpenTimer);
const tid = setTimeout(() => {
ndT.delete(tid); secEl._agOvOpenTimer = 0;
if (isDead() || !isLive(secEl) || ga(secEl, A_OVC) === '1') return;
mut(() => { for (const ch of secEl.children || []) if (ch && ch !== btn && ga(ch, 'data-ag-ov-sec-anim') === 'open') ra(ch, 'data-ag-ov-sec-anim'); });
}, 165);
secEl._agOvOpenTimer = tid; ndT.add(tid);
}
function hdlOvClick(ev) {
const btn = cl(ev.target, 'button');
if (!btn || ga(btn, 'data-testid') === 'overview-panel-customize-trigger' || ga(btn, 'aria-haspopup') === 'menu') return false;
const secEl = btn.parentElement;
if (!secEl || !hc(secEl, 'p-1') || secEl.firstElementChild !== btn || !cl(secEl, '[data-testid="overview-panel"]')) return false;
if (secEl._agOvBypassClick) { secEl._agOvBypassClick = false; return true; }
if (!shouldAnimateNonDiff()) {
if (ga(secEl, A_OVC) === '1') { clrOvT(secEl); mut(() => ra(secEl, A_OVC)); setOvAnim(secEl, btn, null); }
return false;
}
if ((secEl.children?.length || 0) > 1) {
ev.preventDefault?.(); ev.stopImmediatePropagation?.(); clrOvT(secEl);
if (ga(secEl, A_OVC) === '1') { mut(() => ra(secEl, A_OVC)); if (setOvAnim(secEl, btn, 'open')) schOvClr(secEl, btn); return true; }
mut(() => sa(secEl, A_OVC, '1')); setOvAnim(secEl, btn, 'closing');
const closeTid = setTimeout(() => {
ndT.delete(closeTid); secEl._agOvCloseTimer = 0;
if (isDead() || !isLive(secEl)) return;
mut(() => clrA(secEl, A_OVC)); setOvAnim(secEl, btn, null); secEl._agOvBypassClick = true;
try { if (isLive(btn)) btn.click?.(); } finally { secEl._agOvBypassClick = false; }
}, 130);
secEl._agOvCloseTimer = closeTid; ndT.add(closeTid); return true;
}
clrOvT(secEl);
const tryOpen = (allowRaf) => {
if (isDead() || !isLive(secEl) || ga(secEl, A_OVC) === '1') return;
if ((secEl.children?.length || 0) > 1) { if (setOvAnim(secEl, btn, 'open')) schOvClr(secEl, btn); return; }
if (allowRaf && isFn(win?.requestAnimationFrame)) {
const rid = win.requestAnimationFrame(() => { ovR.delete(rid); if (secEl._agOvOpenRaf === rid) secEl._agOvOpenRaf = 0; tryOpen(false); });
secEl._agOvOpenRaf = rid; ovR.add(rid);
}
};
Promise.resolve().then(() => tryOpen(true)).catch(() => {}); return true;
}
function schNdT(fn, ms) { const tid = setTimeout(() => { ndT.delete(tid); if (!isDead()) fn(); }, ms); ndT.add(tid); return tid; }
function onDocClickCapture(ev) {
try {
const t = ev?.target;
if (isDead() || !t?.closest) return;
const clickedCv = cl(t, S_CV);
if (isFormalConv(clickedCv)) cConv = clickedCv;
const pt = cl(t, '[data-testid="permissions-selector-trigger"]');
if (pt) {
const dd = ga(pt, 'data-disabled');
if (pt.disabled || ha(pt, 'disabled') || ga(pt, 'aria-disabled') === 'true' || (dd != null && dd !== 'false')) return;
win?.requestAnimationFrame?.(() => { if (!isDead()) syncPermissionsMenuState(); });
schNdT(syncPermissionsMenuState, 20); schNdT(syncPermissionsMenuState, 90); return;
}
const sb = cl(t, '.agy-scroll-bottom');
if (sb) { if (!isScrollTopBtn(sb) && runFastScrollToBottom(sb)) stopEv(ev); return; }
if (hdlOvClick(ev)) return;
const qb = cl(t, 'button'), qc = cl(qb, '[data-testid="queued-messages-card"]');
if (qb && qc) return trigQAct(qb, qc);
const dh = cl(t, '[data-ag-cs-settings-dlg="1"] button, [role="dialog"] button, [role="dialog"] [role="tab"]');
if (dh && !cl(dh, '#ag-cs-settings-sec')) {
win?.requestAnimationFrame?.(() => { if (!isDead()) syncSettingsDialogChrome(doc, mut, setA); });
schNdT(() => syncSettingsDialogChrome(doc, mut, setA), 36);
}
} catch {}
}
function onWinKeyDown(ev) {
try {
if (isDead() || !ev) return;
if (ev.key === 'Escape') { if (win?.__agPrismInlineDiff?.closeMenuIfOpen?.()) return; if (outlineOpen) return closeNavOutline(); }
if (ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && !isEditableElement(ev.target)) {
if (jumpUserTurn(ev.key === 'ArrowUp' ? -1 : 1, ev.target)) ev.preventDefault?.();
}
} catch {}
}
if (win?.addEventListener) { win.addEventListener('click', onDocClickCapture, true); win.addEventListener('keydown', onWinKeyDown); }
// ── Public Lifecycle API ───────────────────────────────────────────────
function sync(flags = null) {
if (isDead()) return;
const hasFlags = !!(flags && typeof flags === 'object');
const isFull = !hasFlags || !!flags.f || (!flags.g && !flags.o && !flags.s && !flags.c && !flags.t && !flags.l && !flags.b && !flags.r);
const curLang = String(getLang() || ''), langChanged = !!(lastSyncedLang && curLang !== lastSyncedLang);
lastSyncedLang = curLang;
const rawRoots = hasFlags && Array.isArray(flags.dirtyAddedRoots) ? flags.dirtyAddedRoots.filter(isLive) : [];
const activeConv = hasFlags && isLive(flags.activeConv) ? flags.activeConv : null;
const isSc = !isFull && !langChanged && !!(rawRoots.length || activeConv);
const addSc = rawRoots.length ? rawRoots : null;
const incG = isSc && !flags.r && !flags.t;
const needClb = isFull || flags.c || flags.l || flags.b || flags.r || flags.t || langChanged;
const flClr = needClb ? readFloor(addSc, incG, activeConv) : null;
if (isFull || flags.r || addSc) cvC = null;
try { hostStyleIndex?.sync?.(); } catch {}
const scanScopes = isFull || langChanged ? null : addSc || (activeConv ? [activeConv] : null);
if (isFull || flags.c || flags.l || flags.r || flags.s) syncCascadeChange(true, activeConv);
if (isFull || flags.t || flags.r || flags.l) syncSidecar(false, addSc, incG);
if (needClb) { syncCodeBlocks(scanScopes, activeConv, addSc, incG); syncNavRails(addSc, incG); }
if (isBorealisTheme()) {
if (hadAmbMarks || activeOvRun.size) syncAmb(true);
} else if (needClb || flags.o) {
syncAmb(isFull, flags?.o ? null : scanScopes, !!flags?.o, incG, addSc);
}
if (isFull || flags.s || flags.r || flags.t || langChanged) { syncSidebarOverflowTools(); syncNativeRemoteProjectIcons(); }
if (isFull || flags.s || flags.r || flags.c) syncCloudSummaryStallGuard();
if (isFull || flags.o || flags.c || flags.b || flags.r) syncPermissionsMenuState(addSc, isSc && !flags.o && !flags.r);
if (isFull || flags.g || flags.o || flags.r) syncSettingsDialogChrome(doc, mut, setA);
if (needClb) {
try { win?.__agPrismInlineDiff?.sync?.(getConfig(), { t: tFn, getLang, runGuardedMut: mut, setAttrIfChanged: setA, ...(scanScopes ? { scope: scanScopes } : {}) }); } catch {}
}
if (flClr?.length && !isDead()) { mut(() => { for (const q of flClr) q.style.minHeight = ''; }); stats.healedScrollFloors += flClr.length; }
if (langChanged) { refCfLbl(); refOlLoc(); }
}
function destroy() {
if (localDestroyed) return;
localDestroyed = true;
if (latestFiberProbe === myFiberProbe) latestFiberProbe = null;
try { hostStyleIndex?.destroy?.(); } catch {}
try { sidebarMotion?.destroy?.(); } catch {}
try { middleAutoscroll?.destroy?.(); } catch {}
cancelFoldRaf(); cOOR(); cHOT(); cGlide();
ffT = cTO(ffT); defT = cTO(defT); ambT = cTO(ambT); crT = cTO(crT); cCtx = null;
clrRemIcons();
[sonarT, ndT].forEach((s) => { s.forEach(clearTimeout); s.clear(); });
if (win?.cancelAnimationFrame) for (const r of ovR) try { win.cancelAnimationFrame(r); } catch {}
ovR.clear();
try { win?.__agPrismInlineDiff?.unbindHooks?.(); } catch {}
if (win?.removeEventListener) try { win.removeEventListener('click', onDocClickCapture, true); win.removeEventListener('keydown', onWinKeyDown); } catch {}
pruneUnsubs(ifUns, true, bFrames); pruneUnsubs(flUns, true, bFloors);
ifSz = new WeakMap();
try { iframeRo?.disconnect?.(); } catch {}
iframeRo = null;
pruneUnsubs(nrUns, true, bRails);
olSig = ''; olActI = -1; olActB = null; olBtns.clear(); activeOvRun.clear(); lastOutModRes = lastOutModRail = null; hadAmbMarks = hadRemIcons = true;
if (doc?.querySelectorAll) {
mut(() => {
qa(doc, '.ag-cs-code-fold-btn,.ag-cs-nav-outline-popover,.ag-cs-nav-outline-trigger,.ag-cs-sb-more-wrap').forEach((n) => n.remove());
for (const k of 'cs-code-folded|cs-code-sticky|perm-selected|perm-sandbox-sep|sub-running|sub-sec-running|overview-running|sp-running|sb-more-hidden|sb-more-item|scrolling|ov-sec-anim|cs-settings-dlg|cs-settings-nav|cs-nav-active'.split('|')) {
const a = 'data-ag-' + k; qa(doc, `[${a}]`).forEach((el) => ra(el, a));
}
qa(doc, `[${A_QA}]`).forEach((el) => { ra(el, A_QA); delete el._agQueuedActTimer; });
qa(doc, `[${A_OVC}]`).forEach((el) => { ra(el, A_OVC); for (const k of '_agOvBypassClick,_agOvCloseTimer,_agOvOpenTimer,_agOvOpenRaf'.split(',')) delete el[k]; });
});
}
olPop = olInp = olLst = olTit = olFold = sbBtn = actRail = cConv = thSmp = cvC = cLr = cLc = null;
cVp = []; cPm = []; cAm = []; hPr.clear(); lAO = 0;
sidebarMoreExpanded = outlineOpen = false;
lastCascadeId = cachedAttrKey = '';
cachedFiberBridge = { activeCount: 0, activeRootIds: [], hasActive: false, updatedAt: 0 };
}
return {
sync, onThemeChange, jumpUserTurn, foldHistoricalSteps, openNavOutline, closeNavOutline,
toggleInlineDiffPreview: (...a) => win?.__agPrismInlineDiff?.toggleInlineDiffPreview?.(...a) ?? false,
runFastScrollToBottom, syncSidebarOverflowTools, syncNativeRemoteProjectIcons, syncCloudSummaryStallGuard,
getActiveFiberSubagents: (force = false) => getCachedFiberSubagents(doc, force),
getDebugState: () => ({
...stats,
inlineDiffToggleCount: win?.__agPrismInlineDiff?.getDebugState?.()?.inlineDiffToggleCount ?? 0,
outlineOpen, lastCascadeId, sidebarMoreExpanded, cachedThemeSig: thSmp?.sig || null,
}),
destroy,
};
}

const api = {
MIN_CODE_FOLD_LINES,
SIDECAR_THEME_VARS,
syncSettingsDialogChrome,
createHostEnhancerController,
getActiveFiberSubagents: (targetDoc) => (typeof latestFiberProbe === 'function' ? latestFiberProbe(targetDoc) : { activeCount: 0, activeRootIds: [], hasActive: false }),
};
if (typeof module === 'object' && module.exports) module.exports = api;
G.__agPrismHostEnhancer = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
