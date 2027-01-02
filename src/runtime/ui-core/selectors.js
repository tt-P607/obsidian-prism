// Core storage keys, selectors, and attribute tokens
const K_PR = 'ag-prism:config';
const K_LC = 'ag-claude-style:config';
const K_FCFG = 'ag-prism:lastFileConfig';
const STORAGE_USAGE_CACHE_KEY = 'ag-prism:trajRollup.v1';
const SETTINGS_SEC_ID = 'ag-cs-settings-sec';
const BLUR_ATTR = 'data-ag-cs-win-blur';
const _ts = (s) => `[data-testid="${s}"]`;
const pfx = (p, s) =>
  spB(s, ',')
    .map((x) => p + x)
    .join(',');

const T_CV = 'conversation-view';
const T_IB = 'agent-input-box';
const T_SBR = 'conversation-row-sidebar';
const T_TH = 'thinking-collapsible-trigger';
const T_CF = 'changed-files-card-header';
const T_WF = 'worked-for-collapsible';
const T_AP = 'aux-pane-split';
const T_BGC = 'background-task-command';
const T_SP = 'step-plan';
const T_MS = 'model-selector-panel';
const T_TK = 'interaction-takeover-card';
const T_RP = 'running-items-panel';
const T_QM = 'queued-messages-card';
const T_SQ = 'side-question-panel';
const T_SQC = 'side-question-card';
const T_AQO = 'ask-question-option';
const T_IN = 'input-box-notification-card';
const T_IP = 'inline-permission-card';
const T_CC = 'computer-confirmation-card';
const T_CP = 'computer-permissions-card';

const MODEL_PANEL_SEL = _ts(T_MS);
const S_CV = _ts(T_CV);
const S_IB = _ts(T_IB);
const S_SBR = _ts(T_SBR);
const S_DLG = '[role="dialog"]';
const S_VP = _ts('autoscroll-viewport');
const S_TKT = _ts(T_TH);
const S_WF = _ts(T_WF);
const S_AP = _ts(T_AP);
const S_HG = _ts('home-greeting');
const S_CC = '.surface-composer-card';
const S_IBCC = `${S_IB} ${S_CC}`;
const S_IBX = '#antigravity\\.agentSidePanelInputBox';
const S_CE = '[contenteditable="true"]';
const S_HM = '.agy-home';
const S_OVL = '.agy-overlay';
const S_ICB = _ts('input-cancel-button');
const S_RP = _ts(T_RP);
const S_SUB = `${_ts('subagent-tab-conversation')},${_ts('side-question-tab-conversation')}`;
const S_OEB = _ts('orchestrator-effort-bar');
const S_IGN_DLG = '#' + SETTINGS_SEC_ID + ',#ag-prism-periodic-picker-root,' + S_DLG;
const TK_SEL = `${_ts(T_TK)},${_ts(T_SQ)},.agy-takeover-frame`;
const S_AQO = _ts(T_AQO);
const S_TB = _ts('input-box-bottom-toolbar');
const S_TK_OV = `${_ts(T_TK)},.agy-takeover-frame`;
const S_SMS = _ts('settings-main-scroller');
const S_SSB = _ts('settings-sidebar');
const S_SBS = _ts('sidebar-split');
const S_PH = _ts('project-header');
const S_BGC = _ts(T_BGC);
const S_SP = _ts(T_SP);
const S_CFH = _ts(T_CF);
const S_OVP = _ts('overview-panel');
const A_SN = '--ag-cs-snow-top';
const K_CID = 'data-cascade-id';
const K_IC = 'isConnected';
const K_PE = 'parentElement';
const K_TC = 'textContent';
const K_CL = 'classList';
const A_CA = 'data-ag-cs-crab-anchor';
const A_HC = 'data-ag-cs-has-crab';
const A_IC = 'data-ag-cs-icon-injected';
const A_Q = 'data-ag-cs-queued';
const A_QA = 'data-ag-queued-act';
const A_TK = 'data-ag-cs-takeover';
const A_TKO = A_TK + '-open';
const A_TT = 'data-ag-cs-top-toolbar';
const A_PB = 'data-ag-cs-prism-box';
const A_PM = 'data-ag-cs-prism-mirror';
const A_TC = 'data-ag-cs-top-card';
const A_CO = 'data-ag-cs-comp-overflow';
const A_CTK = 'data-ag-cs-comp-takeover';
const A_BL = 'data-ag-cs-bleed';
const A_NTH = 'data-ag-no-thead';
const AX_A = 'data-ag-cs-aux-dual';
const RESIZE_ATTR = 'data-ag-cs-resizing';
const MASCOT_DRAG_ATTR = 'data-ag-cs-mascot-drag';
const RZ_A = 'data-ag-cs-rz';
const OFF_A = 'data-ag-offscreen';
const HC_A = 'data-hover-card-popup';
const HC_S = '[data-hover-card-popup]';
const ID_PB = 'ag-prism-pulse-bar';
const ID_EPB = 'ag-pulse-status-bar';
const PULSE_HOST_SEL = `#${ID_PB},#${ID_EPB},[data-ag-prism-pulse-bar],[data-ag-prism-fallback="1"],[data-ag-pulse-bar="true"]`;
const TS_A = 'data-ag-turbo-dedup';
const TI_A = 'data-ag-turbo-img';
const OWN_A = [
  ['data-ag-no-i18n', ''],
  ['data-agi18n-ignore', 'true'],
  ['data-ag-owned', '1'],
];

/* @ui-core:exports */
void [K_PR, K_LC, K_FCFG, STORAGE_USAGE_CACHE_KEY, SETTINGS_SEC_ID, BLUR_ATTR, _ts, pfx, T_CV, T_IB];
void [T_SBR, T_TH, T_CF, T_WF, T_AP, T_BGC, T_SP, T_MS, T_TK, T_RP, T_QM, T_SQ, T_SQC, T_AQO, T_IN, T_IP];
void [T_CC, T_CP, MODEL_PANEL_SEL, S_CV, S_IB, S_SBR, S_DLG, S_VP, S_TKT, S_WF, S_AP, S_HG, S_CC, S_IBCC];
void [S_IBX, S_CE, S_HM, S_OVL, S_ICB, S_RP, S_SUB, S_OEB, S_IGN_DLG, TK_SEL, S_AQO, S_TB, S_TK_OV, S_SMS];
void [S_SSB, S_SBS, S_PH, S_BGC, S_SP, S_CFH, S_OVP, A_SN, K_CID, K_IC, K_PE, K_TC, K_CL, A_CA, A_HC];
void [A_IC, A_Q, A_QA, A_TK, A_TKO, A_TT, A_PB, A_PM, A_TC, A_CO, A_CTK, A_BL, A_NTH, AX_A, RESIZE_ATTR];
void [MASCOT_DRAG_ATTR, RZ_A, OFF_A, HC_A, HC_S, ID_PB, ID_EPB, PULSE_HOST_SEL, TS_A, TI_A, OWN_A];
