/* Sibling Module Resolvers */

function resolveSiblingModule(rt, ks, rp) {
  var hs = [];
  if (rt && typeof rt === 'object') hs.push(rt);
  if (typeof globalThis === 'object' && globalThis && hs.indexOf(globalThis) === -1) hs.push(globalThis);
  if (typeof window === 'object' && window && hs.indexOf(window) === -1) hs.push(window);
  for (var h = 0; h < hs.length; h += 1) {
    for (var k = 0; k < ks.length; k += 1) {
      var m = hs[h][ks[k]];
      if (m && typeof m === 'object') return m;
    }
  }
  if (typeof require === 'function' && rp) {
    try {
      var ld = require(rp);
      if (ld && typeof ld === 'object') return ld;
    } catch (e) {}
  }
  return null;
}

function resolveGrainAssets(rt) { return resolveSiblingModule(rt, ['__agPrismGrainAssets', '__agPeriodicPbrGrainAssets'], './pbr-grain-assets.js'); }
function resolveAudioFxModule(rt) { return resolveSiblingModule(rt, ['__agPeriodicAudioFx'], './audio-fx.js'); }
function resolveModelCatalogModule(rt) { return resolveSiblingModule(rt, ['__agPeriodicModelCatalog'], './model-catalog.js'); }
function resolveHostBridgeModule(rt) { return resolveSiblingModule(rt, ['__agPeriodicHostBridge'], './host-bridge.js'); }
function resolveOledScreenModule(rt) { return resolveSiblingModule(rt, ['__agPrismOledScreen', '__agPeriodicOledScreen'], './oled-cyber-screen.js'); }
function resolveKeyboard3DFactory(rt) {
  var m = resolveSiblingModule(rt, ['__agPrismKeyboard3D', '__agPrismPeriodicKeyboard3D', '__agPeriodicKeyboard3D'], './keyboard-3d-gl.js');
  return m && typeof m.createKeyboard3DRenderer === 'function' ? m : null;
}
function resolveBentoUiModule(rt) { return resolveSiblingModule(rt, ['__agPeriodicBentoUi'], './bento-ui.js'); }
function resolvePeriodicI18n9Loc(rt) { return resolveSiblingModule(rt, ['__agPeriodicI18n9Loc'], './periodic-i18n-9loc.js'); }

var defaultAudioFx = resolveAudioFxModule(null) || {};
var defaultCatalog = resolveModelCatalogModule(null) || {};
var defaultHostBridge = resolveHostBridgeModule(null) || {};
var defaultBentoUi = resolveBentoUiModule(null) || {};
var defaultI18n9 = resolvePeriodicI18n9Loc(null) || null;

/* Interaction & Layout Constants */

var HOLD_RING_DELAY_MS = 110, HOLD_PREWARM_DELAY_MS = 120, HOLD_OPEN_DELAY_MS = 420, HOLD_MAX_DRIFT_PX = 12;
var SESSION_SYNC_DEBOUNCE_MS = 80, SESSION_SYNC_CLICK_FOLLOWUP_MS = 200, SESSION_SYNC_ROUTE_FOLLOWUP_MS = 220;
var OPEN_LOCK_GUARD_INTERVAL_MS = 280, SESSION_BADGE_DURATION_MS = 1200, SHORT_VIEWPORT_HEIGHT_PX = 560;
var SUPPRESS_CLICK_WINDOW_MS = 800, BLIND_HOVER_DWELL_MS = 150, CONFIRM_SLAM_DELAY_MS = 115;
var ORBIT_DRAG_THRESHOLD_PX = 6, SLIDER_SCRUB_THRESHOLD_PX = 3, ORBIT_PITCH_RAD_PER_PX = 0.0046, ORBIT_YAW_RAD_PER_PX = 0.0046;
var ORBIT_FLING_WINDOW_MS = 50, ORBIT_MAX_VEL_RAD = 6.2, ORBIT_FALLBACK_FLING_SCALE = 0.88, POST_DRAG_SUPPRESS_MS = 360;
var DOCK_WIDE_BREAKPOINT_PX = 1180, DOCK_MEDIUM_BREAKPOINT_PX = 960, DOCK_OPEN_TRANSITION_MS = 300, DOCK_CLOSE_TRANSITION_MS = 260;
var BLIND_FLASH_DURATION_MS = 1000, EXT_RIM_PROXIMITY_PX = 150, AUX_WHEEL_THROTTLE_MS = 140;
var STANDBY_RECLAIM_MS = 20000, STANDBY_HIDDEN_MS = 2000;

function isNodeConnectedToDoc(docRef, node) {
  if (!node || typeof node !== 'object') return false;
  if (node.isConnected === false) return false;
  if (node.parentNode) {
    var cur = node;
    var guard = 0;
    while (cur && guard < 64) {
      if (cur.isConnected === false) return false;
      if (docRef && (cur === docRef || cur === docRef.body || cur === docRef.documentElement)) {
        return true;
      }
      cur = cur.parentNode;
      guard += 1;
    }
    return false;
  }
  if (node.isConnected === true) return true;
  return Boolean(docRef && (node === docRef || node === docRef.body || node === docRef.documentElement));
}

function smoothRimWeight(distPx, maxDistPx) {
  if (distPx <= 0) return 1;
  if (distPx >= maxDistPx) return 0;
  var u = 1 - distPx / maxDistPx;
  return u * u * (3 - 2 * u);
}

function attachCompareDeltas(rows, baseBench) {
  if (!Array.isArray(rows)) return [];
  var baseVals = baseBench && Array.isArray(baseBench.rawValues) ? baseBench.rawValues : null;
  var baseRows = baseBench && Array.isArray(baseBench.rows) ? baseBench.rows : null;
  var out = [];
  for (var i = 0; i < rows.length; i += 1) {
    var r = rows[i];
    var deltaText = '';
    var deltaDir = '';
    var sameMetric = !baseRows || !baseRows[i] || baseRows[i].label === r.label;
    if (sameMetric && baseVals && typeof r.raw === 'number' && typeof baseVals[i] === 'number') {
      var diff = r.raw - baseVals[i];
      if (Math.abs(diff) >= 0.05) {
        deltaDir = diff > 0 ? 'up' : 'down';
        var sign = diff > 0 ? '+' : '';
        deltaText = r.unit === 'pct' ? sign + diff.toFixed(1) + '%' : sign + Math.round(diff);
      }
    }
    out.push({
      label: r.label,
      valText: r.valText,
      fillPct: r.fillPct,
      deltaText: deltaText,
      deltaDir: deltaDir,
    });
  }
  return out;
}

var PP_I18N = (function () {
  var ks = 'tierOrch,tierLocked,tierAuxSingle,tierXHigh,tierHigh,tierMed,tierLow,sessPre,sessSuf,nonPlanner,reserved,clickOrch,compare,active,orchLatched,standby,effDefault,notInOrch,orch1HTagline,orchLockedTags,tierNonPlanner,tierOrchSwitch,unrelNonPlanner,unrelAuxBlind,unrelNoModels,unrelStandby,thinkDepth,thinkMode,plannerStatus,elemStatus,grpPre,grpSuf,elemSeriesSuf,blindDescSuf,blindSubSuf,synced,pickerAria,hudAria,resetTitle,resetLbl,muteOn,muteOff,muteInit,closeLbl'.split(',');
  var rows = {
    'zh-CN': '常规步骤卸载至 1H (~168 tok/s)|暗刻阳极盲键 · 0.00U 锁定态|0.76U 反重力悬浮 + 自适应推理|Extra · 1.06U 满功率三环全息场|High · 0.88U 折光微晶光柱悬浮|Medium · 0.64U 双磁通环均衡悬浮|Low · 0.40U 轻盈疾速低延迟微浮|当前会话：| · 点选已点亮键帽即可切换|编排态不可选|预留槽位|点击锁存双核编排|悬停对比|当前激活|编排锁存 · 点 #0 解锁|待机盲键|默认|该模型不在编排主核白名单内 · 解锁 #0 Orch 后可单独调用|编排态下 1H 自动作为后台高速执行核 (~168 tok/s)，不可设为主规划核|编排态锁定~1H 后台执行~解锁可直连|已启 #0 Orch 规划锁 · 点左下 #0 解除|#0 机械自锁开关 · 主核 + 1H 并发|已启 #0 Orch 规划锁 · 点左下 #0 解除|未开放 · 副盘暗刻盲键|当前宿主未返回可用元素模型|未发布 · 待机盲键|推理等级|推理等级|编排状态|元素状态|第 | 族|Google 元素直连模型|尚未开放的化学元素键位|物理待机盲键|已同步会话|Google 元素周期表 3D 模型选择器|三维视角复位与无障碍快切栏|复位三维视角 (R)|回正|已静音（点击开启机械轴音效）|切换机械键盘音效|切换机械键盘音效|确认并关闭',
    'zh-TW': '常規步驟卸載至 1H (~168 tok/s)|暗刻陽極盲鍵 · 0.00U 鎖定態|0.76U 反重力懸浮 + 自適應推理|Extra · 1.06U 滿功率三環全像場|High · 0.88U 折光微晶光柱懸浮|Medium · 0.64U 雙磁通環均衡懸浮|Low · 0.40U 輕盈疾速低延遲微浮|目前工作階段：| · 點選已點亮鍵帽即可切換|編排態不可選|預留槽位|點擊鎖存雙核編排|懸停對比|目前啟用|編排鎖存 · 點 #0 解鎖|待機盲鍵|預設|此模型不在編排主核白名單內 · 解鎖 #0 Orch 後可單獨呼叫|編排態下 1H 自動作為背景高速執行核 (~168 tok/s)，不可設為主規劃核|編排態鎖定~1H 背景執行~解鎖可直連|已啟 #0 Orch 規劃鎖 · 點左下 #0 解除|#0 機械自鎖開關 · 主核 + 1H 並發|已啟 #0 Orch 規劃鎖 · 點左下 #0 解除|未開放 · 副盤暗刻盲鍵|目前宿主未回傳可用元素模型|未發布 · 待機盲鍵|推理等級|推理等級|編排狀態|元素狀態|第 | 族|Google 元素直連模型|尚未開放的化學元素鍵位|實體待機盲鍵|已同步工作階段|Google 元素週期表 3D 模型選擇器|三維視角重設與無障礙快切列|重設三維視角 (R)|重設|已靜音（點擊開啟機械軸音效）|切換機械鍵盤音效|切換機械鍵盤音效|確認並關閉',
    en: 'Routine steps offloaded to 1H (~168 tok/s)|Anodized Blind Key · 0.00U Locked|0.76U Levitation + Adaptive Mode|Extra · 1.06U 3-Ring Holographic Field|High · 0.88U Crystal Pillar Lift|Medium · 0.64U Dual-Flux Balanced Lift|Low · 0.40U Agile Low-Latency Float|Current session: | · Click a lit keycap to switch|NON-PLANNER|RESERVED|CLICK TO LATCH ORCH|COMPARE|ACTIVE|ORCH LATCHED|STANDBY|Default|Not in Orchestrator planner allowlist · Unlatch #0 Orch to use standalone|In Orchestrator mode, 1H runs as fast background runner (~168 tok/s) · Unlatch #0 Orch for standalone use|Orch Locked~1H Runner~Standalone|#0 Orch Latched · Click #0 to Unlock|#0 Latching Switch · Planner + 1H|#0 Orch Latched · Click #0 to Unlock|Reserved · Blind Macro Key|No live element models detected|Standby · Matte PBT Keycap|Thinking Level|Thinking Mode|Planner Status|Element Status|Group ||Google Element Series|Unreleased Element Keycap|Standby Keycap|SYNCED|Periodic Table 3D Model Picker|3D View Reset & Accessibility Controls|Reset 3D View (R)|Reset|Audio muted (Click to unmute)|Toggle Mechanical Keycap Audio|Toggle Mechanical Keycap Audio|Confirm and close',
    ja: '通常処理は 1H (~168 tok/s) へ自動オフロード|陽極酸化ブラインドキー · 0.00U ロック|0.76U 浮揚 + アダプティブ推論|Extra · 1.06U フル出力3連ホログラム場|High · 0.88U 屈折クリスタル浮揚|Medium · 0.64U デュアル磁束バランス|Low · 0.40U 軽量・低遅延フロート|現在のセッション：| · 点灯キーをクリックして切替|オーケストラ非対象|予約枠|クリックで二重コア固定|ホバー比較|現在選択中|ORCH 固定中|待機キー|既定|計画コア対象外 · #0 Orch 解除で単独利用可能|オーケストラ時は 1H が高速実行コア (~168 tok/s) として動作|ORCH 固定~1H 実行コア~単独呼出可|#0 Orch 固定中 · 左下の #0 で解除|#0 ラッチスイッチ · 計画 + 1H 並列|#0 Orch 固定中 · 左下の #0 で解除|未開放 · サブキー盲鍵|利用可能な元素モデルがありません|未公開 · 待機 PBT キー|推論レベル|推論モード|計画コア状態|元素ステータス|第 | 族|Google 元素モデル|未公開の元素キーキャップ|待機キーキャップ|同期済|周期表 3D モデルピッカー|3D 視点リセット・操作バー|3D 視点をリセット (R)|リセット|消音中（クリックでサウンド有効）|メカニカルキー音を切替|メカニカルキー音を切替|確定して閉じる',
    ko: '일반 단계는 1H (~168 tok/s)로 오프로드|아노다이징 블라인드 키 · 0.00U 잠금|0.76U 부양 + 적응형 추론|Extra · 1.06U 풀파워 3링 홀로그램|High · 0.88U 크리스탈 필러 리프트|Medium · 0.64U 듀얼 플럭스 균형|Low · 0.40U 저지연 경량 플로트|현재 세션: | · 켜진 키캡을 눌러 전환|플래너 제외|예약 슬롯|클릭하여 ORCH 잠금|비교 미리보기|활성화됨|ORCH 잠금|대기 키|기본값|Orchestrator 플래너 허용 목록 외 · #0 Orch 해제 시 단독 사용|오케스트레이션 모드에서 1H는 고속 실행 코어(~168 tok/s)로 작동|Orch 잠금~1H 러너~단독 사용|#0 Orch 잠금 중 · 좌하단 #0 클릭해 해제|#0 래치 스위치 · 플래너 + 1H|#0 Orch 잠금 중 · 좌하단 #0 클릭해 해제|예약됨 · 블라인드 매크로 키|사용 가능한 원소 모델 없음|대기 · 매트 PBT 키캡|사고 수준|사고 모드|플래너 상태|원소 상태||족|Google 원소 시리즈|미공개 원소 키캡|대기 키캡|동기화됨|주기율표 3D 모델 선택기|3D 뷰 초기화 및 접근성 도구|3D 뷰 초기화 (R)|초기화|음소거됨 (클릭하여 소리 켜기)|기계식 키캡 사운드 전환|기계식 키캡 사운드 전환|확인 및 닫기',
    es: 'Pasos rutinarios delegados a 1H (~168 tok/s)|Tecla ciega anodizada · 0.00U|0.76U Levitación + Modo adaptable|Extra · 1.06U Campo holográfico triple|High · 0.88U Elevación cristalina|Medium · 0.64U Flujo dual equilibrado|Low · 0.40U Flotación ágil baja latencia|Sesión actual: | · Haz clic en una tecla activa para cambiar|NO PLANIF.|RESERVADO|CLIC PARA ANCLAR ORCH|COMPARAR|ACTIVO|ORCH ANCLADO|ESPERA|Predet.|Fuera de la lista de planificadores de Orchestrator · Desancla #0 Orch para usar solo|En modo Orch, 1H actúa como ejecutor rápido (~168 tok/s)|Bloqueado Orch~Ejecutor 1H~Independiente|#0 Orch activo · Clic en #0 para soltar|Interruptor #0 · Planificador + 1H|#0 Orch activo · Clic en #0 para soltar|Reservada · Tecla macro ciega|No se detectaron modelos activos|En espera · Tecla PBT mate|Nivel de pensamiento|Modo de pensamiento|Estado del planificador|Estado del elemento|Grupo ||Serie Elemento Google|Tecla de elemento no lanzada|Tecla en espera|SINCRONIZADO|Selector 3D Tabla Periódica|Controles de vista 3D y accesibilidad|Restablecer vista 3D (R)|Restablecer|Silenciado (clic para activar sonido)|Alternar sonido mecánico|Alternar sonido mecánico|Confirmar y cerrar',
    fr: 'Étapes courantes déchargées sur 1H (~168 tok/s)|Touche aveugle anodisée · 0.00U|0.76U Lévitation + Mode adaptatif|Extra · 1.06U Champ holographique 3 anneaux|High · 0.88U Pilier cristal|Medium · 0.64U Double flux équilibré|Low · 0.40U Flottement rapide|Session en cours : | · Cliquez sur une touche allumée pour changer|HORS PLANIF.|RÉSERVÉ|CLIQUER POUR VERROUILLER ORCH|COMPARER|ACTIF|ORCH VERROUILLÉ|VEILLE|Défaut|Hors liste des planificateurs Orchestrator · Déverrouillez #0 Orch|En mode Orch, 1H s’exécute en arrière-plan rapide (~168 tok/s)|Verrouillé Orch~Exécuteur 1H~Autonome|#0 Orch actif · Cliquer #0 pour libérer|Interrupteur #0 · Planif. + 1H|#0 Orch actif · Cliquer #0 pour libérer|Réservé · Touche macro aveugle|Aucun modèle élément actif détecté|En veille · Touche PBT mat|Niveau de réflexion|Mode de réflexion|Statut planificateur|Statut élément|Groupe ||Série Élément Google|Touche élément non publiée|Touche en veille|SYNCHRONISÉ|Sélecteur 3D Tableau Périodique|Réinitialisation vue 3D et accessibilité|Réinitialiser la vue 3D (R)|Réinit.|Son coupé (cliquer pour réactiver)|Basculer le son mécanique|Basculer le son mécanique|Confirmer et fermer',
    de: 'Routinen auf 1H ausgelagert (~168 tok/s)|Eloxierte Blindtaste · 0.00U|0.76U Levitation + Adaptivmodus|Extra · 1.06U 3-Ring-Hologrammfeld|High · 0.88U Kristallsäulen-Hub|Medium · 0.64U Dual-Flux-Balance|Low · 0.40U Flinker Low-Latency-Hub|Aktuelle Sitzung: | · Beleuchtete Taste zum Wechseln klicken|KEIN PLANER|RESERVIERT|KLICKEN FÜR ORCH-MODUS|VERGLEICH|AKTIV|ORCH AKTIV|BEREIT|Standard|Nicht in der Orchestrator-Planerliste · #0 Orch lösen für Einzelbetrieb|Im Orch-Modus läuft 1H als schneller Hintergrund-Runner (~168 tok/s)|Orch-gesperrt~1H-Runner~Eigenständig|#0 Orch aktiv · Klick auf #0 zum Lösen|#0 Rastschalter · Planer + 1H|#0 Orch aktiv · Klick auf #0 zum Lösen|Reserviert · Blinde Makrotaste|Keine aktiven Elementmodelle erkannt|Standby · Matte PBT-Taste|Denktiefe|Denkmodus|Planer-Status|Element-Status|Gruppe ||Google-Elementserie|Unveröffentlichte Elementtaste|Standby-Taste|SYNCHRONISIERT|Periodensystem 3D-Modellauswahl|3D-Ansicht zurücksetzen & Bedienung|3D-Ansicht zurücksetzen (R)|Reset|Stummgeschaltet (klicken für Ton)|Mechanisches Tastenklicken umschalten|Mechanisches Tastenklicken umschalten|Bestätigen und schließen',
    tr: 'Rutin adımlar 1H (~168 tok/s) çekirdeğine aktarılır|Eloksal Kör Tuş · 0.00U Kilitli|0.76U Kaldırma + Uyarlanabilir Mod|Extra · 1.06U 3 Halkalı Holografik Alan|High · 0.88U Kristal Sütun Kaldırma|Medium · 0.64U Çift Akı Dengeli Kaldırma|Low · 0.40U Çevik Düşük Gecikmeli Süzülme|Geçerli oturum: | · Geçiş için ışıklı tuşa tıklayın|PLANLAYICI DIŞI|AYRILDI|ORCH KİLİTLEMEK İÇİN TIKLA|KARŞILAŞTIR|AKTİF|ORCH KİLİTLİ · #0 İLE AÇ|BEKLEMEDE|Varsayılan|Orchestrator planlayıcı listesinde değil · Tek başına kullanmak için #0 Orch kilidini açın|Orch modunda 1H hızlı arka plan yürütücüsüdür (~168 tok/s) · Tekil kullanım için #0 Orch kilidini açın|Orch Kilitli~1H Yürütücü~Tekil Kullanım|#0 Orch Kilitli · Açmak için #0’a tıklayın|#0 Mandal Anahtarı · Planlayıcı + 1H|#0 Orch Kilitli · Açmak için #0’a tıklayın|Ayrıldı · Kör Makro Tuşu|Etkin element modeli algılanmadı|Beklemede · Mat PBT Tuş|Düşünme Düzeyi|Düşünme Modu|Planlayıcı Durumu|Element Durumu|Grup ||Google Element Serisi|Yayınlanmamış Element Tuşu|Bekleme Tuşu|EŞİTLENDİ|Periyodik Tablo 3D Model Seçici|3D Görünüm Sıfırlama ve Erişilebilirlik|3D Görünümü Sıfırla (R)|Sıfırla|Ses kapalı (açmak için tıklayın)|Mekanik tuş sesini değiştir|Mekanik tuş sesini değiştir|Onayla ve kapat',
    vi: 'Các bước thường chuyển sang 1H (~168 tok/s)|Phím mù anodized · Khóa 0.00U|Nâng 0.76U + Chế độ thích ứng|Extra · Trường 3 vòng 1.06U tối đa|High · Cột tinh thể nâng 0.88U|Medium · Nâng từ thông kép 0.64U|Low · Nổi nhẹ độ trễ thấp 0.40U|Phiên hiện tại: | · Nhấp phím sáng để chuyển|NGOÀI KẾ HOẠCH|DỰ PHÒNG|NHẤP ĐỂ KHÓA ORCH|SO SÁNH|ĐANG DÙNG|ĐÃ KHÓA ORCH|CHỜ|Mặc định|Ngoài danh sách bộ lập kế hoạch · Mở khóa #0 Orch để dùng riêng|Ở chế độ Orch, 1H chạy nền tốc độ cao (~168 tok/s) · Mở khóa #0 Orch để dùng riêng|Khóa Orch~Chạy nền 1H~Dùng độc lập|Đã khóa #0 Orch · Nhấp #0 để mở khóa|Công tắc chốt #0 · Kế hoạch + 1H|Đã khóa #0 Orch · Nhấp #0 để mở khóa|Dự phòng · Phím macro mù|Không phát hiện mô hình nguyên tố|Chờ · Keycap PBT nhám|Mức suy luận|Chế độ suy luận|Trạng thái bộ lập kế hoạch|Trạng thái nguyên tố|Nhóm ||Dòng nguyên tố Google|Keycap nguyên tố chưa phát hành|Keycap chờ|ĐÃ ĐỒNG BỘ|Bộ chọn mô hình 3D Bảng tuần hoàn|Điều khiển đặt lại góc nhìn 3D & trợ năng|Đặt lại góc nhìn 3D (R)|Đặt lại|Đã tắt tiếng (Nhấp để bật)|Bật/tắt âm thanh phím cơ|Bật/tắt âm thanh phím cơ|Xác nhận và đóng',
    'pt-BR': 'Etapas comuns enviadas ao 1H (~168 tok/s)|Tecla cega anodizada · Trava 0.00U|Levitação 0.76U + Modo adaptativo|Extra · Campo holográfico 1.06U máximo|High · Pilar de cristal 0.88U|Medium · Levitação dupla 0.64U|Low · Flutuação ágil 0.40U|Sessão atual: | · Clique em uma tecla acesa para trocar|NÃO PLANEJADOR|RESERVADO|CLIQUE PARA FIXAR ORCH|COMPARAR|ATIVO|ORCH FIXADO|ESPERA|Padrão|Fora dos planejadores do Orchestrator · Destrave #0 Orch para usar avulso|No modo Orch, 1H atua como executor rápido em segundo plano (~168 tok/s) · Destrave #0 Orch para uso avulso|Orch Travado~Executor 1H~Uso Avulso|#0 Orch fixado · Clique em #0 para destravar|Chave trava #0 · Planejador + 1H|#0 Orch fixado · Clique em #0 para destravar|Reservado · Tecla macro cega|Nenhum modelo de elemento ativo detectado|Espera · Keycap PBT fosca|Nível de Raciocínio|Modo de Raciocínio|Status do Planejador|Status do Elemento|Grupo ||Série Element Google|Keycap de elemento não lançado|Keycap de espera|SINCRONIZADO|Seletor 3D Tabela Periódica|Redefinição de visão 3D e acessibilidade|Redefinir visão 3D (R)|Redefinir|Áudio mudo (Clique para ativar)|Alternar áudio das teclas mecânicas|Alternar áudio das teclas mecânicas|Confirmar e fechar',
    ru: 'Обычные шаги идут в 1H (~168 ток/с)|Анодированная заглушка · 0.00U блок.|0.76U левитация + адаптивный режим|Extra · 1.06U 3-кольц. голополе|High · 0.88U кристаллический подъём|Medium · 0.64U двойной магнитный поток|Low · 0.40U лёгкий быстрый подъём|Сессия: | · Нажмите подсвеченную клавишу для смены|НЕ ПЛАНИР.|РЕЗЕРВ|НАЖМИТЕ ДЛЯ ORCH|СРАВНЕНИЕ|АКТИВНА|ORCH ВКЛ.|ОЖИДАНИЕ|По умолч.|Нет в списке планировщиков Orch · Снимите #0 Orch для отдельного режима|В режиме Orch 1H работает фоновым исполнителем (~168 ток/с) · Снимите #0 для отдельного режима|Блок Orch~Фон 1H~Отдельно|#0 Orch вкл. · Нажмите #0 для снятия|Фиксатор #0 · Планировщик + 1H|#0 Orch вкл. · Нажмите #0 для снятия|Резерв · Слепая макроклавиша|Активные модели элементов не найдены|Ожидание · Матовая клавиша PBT|Уровень размышления|Режим размышления|Статус планировщика|Статус элемента|Группа ||Серия элементов Google|Невыпущенная клавиша элемента|Резервная клавиша|СИНХР.|3D-выбор моделей: таблица элементов|Сброс 3D-вида и доступность|Сбросить 3D-вид (R)|Сброс|Звук выкл. (нажмите для включения)|Звук механических клавиш|Звук механических клавиш|Подтвердить и закрыть',
  };
  var out = {};
  for (var lg in rows) {
    var vs = rows[lg].split('|'), o = {};
    for (var i = 0; i < ks.length; i += 1) o[ks[i]] = ks[i] === 'orchLockedTags' ? vs[i].split('~') : vs[i];
    out[lg] = o;
  }
  return out;
})();
function getPpI18nPack(langOrZh) {
  if (typeof langOrZh === 'string') {
    if (PP_I18N[langOrZh]) return PP_I18N[langOrZh];
    var lo = langOrZh.trim().toLowerCase().replace(/_/g, '-');
    if (lo === 'tr' || lo.indexOf('tr-') === 0 || lo === 'turkish' || lo === 'türkçe') return PP_I18N.tr;
    if (lo === 'vi' || lo.indexOf('vi-') === 0 || lo === 'vietnamese' || lo === 'tiếng việt' || lo === 'tieng viet') return PP_I18N.vi;
    if (lo === 'pt' || lo.indexOf('pt-') === 0 || lo === 'portuguese' || lo === 'português' || lo === 'portugues') return PP_I18N['pt-BR'];
    if (lo === 'ru' || lo.indexOf('ru-') === 0 || lo === 'russian' || lo === 'русский') return PP_I18N.ru;
    return PP_I18N.en;
  }
  return langOrZh ? PP_I18N['zh-CN'] : PP_I18N.en;
}

function formatAntigravTierNote(activeEffortCode, isAvailable, isAuxSingle, langOrZh, isOrchActive) {
  var pk = getPpI18nPack(langOrZh);
  if (isOrchActive && isAvailable) return pk.tierOrch;
  if (!isAvailable) return pk.tierLocked;
  if (isAuxSingle) return pk.tierAuxSingle;
  var code = String(activeEffortCode || 'high').toLowerCase();
  if (code.indexOf('xhigh') === 0 || code === 'max') return pk.tierXHigh;
  if (code.indexOf('high') === 0) return pk.tierHigh;
  if (code.indexOf('med') === 0) return pk.tierMed;
  return pk.tierLow;
}

function formatSwitchSpecText(effortCode, switchName, isAvailable, isAuxSingle) {
  if (!isAvailable) return '0.00U · Matte PBT Standby';
  var sw = switchName || 'Crystal Prism';
  if (isAuxSingle) return 'Adaptive · 0.76U ' + sw;
  var code = String(effortCode || 'high').toLowerCase();
  if (code.indexOf('xhigh') === 0 || code === 'max') return 'XHigh · 1.06U ' + sw;
  if (code.indexOf('high') === 0) return 'High · 0.88U ' + sw;
  if (code.indexOf('med') === 0) return 'Med · 0.64U ' + sw;
  return 'Low · 0.40U ' + sw;
}

function resolveEffortLitDots(effortCode, isAvailable) {
  if (!isAvailable) return 0;
  var code = String(effortCode || 'high').toLowerCase();
  if (code.indexOf('xhigh') === 0 || code === 'max') return 4;
  if (code.indexOf('high') === 0) return 3;
  if (code.indexOf('med') === 0) return 2;
  return 1;
}

function resolveEffortShortBadge(effortCode) {
  var code = String(effortCode || 'high').toLowerCase();
  if (code.indexOf('xhigh') === 0 || code === 'max') return 'XHigh';
  if (code.indexOf('high') === 0) return 'High';
  if (code.indexOf('med') === 0) return 'Med';
  if (code === 'low' || code === 'minimal') return 'Low';
  return 'High';
}

function fallbackKeyRect(slot, stageW, stageH) {
  var padX = stageW * 0.055;
  var padTop = stageH * 0.14;
  var cellW = ((stageW - padX * 2) * 0.84) / 18;
  var cellH = (stageH * 0.78) / 7;
  return {
    left: padX + (slot.col - 1) * cellW + 1,
    top: padTop + (slot.row - 1) * cellH + 1,
    width: Math.max(12, cellW - 2),
    height: Math.max(12, cellH - 2),
  };
}

function fallbackAuxKeyRect(auxIdx, stageW, stageH) {
  var col = auxIdx % 2;
  var row = Math.floor(auxIdx / 2);
  var baseLeft = stageW * 0.855;
  var baseTop = stageH * 0.44;
  var cellW = Math.max(24, stageW * 0.045);
  var cellH = Math.max(24, stageH * 0.11);
  return {
    left: baseLeft + col * (cellW + 4),
    top: baseTop + row * (cellH + 4),
    width: cellW,
    height: cellH,
  };
}

function pushOrbitSample(samples, x, y, tMs) {
  if (!Array.isArray(samples)) return;
  samples.push({ x: x, y: y, t: tMs });
  while (samples.length > 1 && tMs - samples[0].t > 56) samples.shift();
  while (samples.length > 16) samples.shift();
}

function computeOrbitFlingVelocity(samples, endX, endY, endMs) {
  if (!Array.isArray(samples) || samples.length < 1) return { velPitch: 0, velYaw: 0 };
  var lastSample = samples[samples.length - 1];
  if (endMs - lastSample.t > 52) return { velPitch: 0, velYaw: 0 };
  var anchor = samples[0];
  for (var i = samples.length - 1; i >= 0; i -= 1) {
    anchor = samples[i];
    if (endMs - samples[i].t >= ORBIT_FLING_WINDOW_MS) break;
  }
  var dtSec = (endMs - anchor.t) / 1000;
  if (dtSec < 0.004 || dtSec > 0.1) return { velPitch: 0, velYaw: 0 };
  var vx = (endX - anchor.x) / dtSec;
  var vy = (endY - anchor.y) / dtSec;
  return {
    velPitch: Math.max(-ORBIT_MAX_VEL_RAD, Math.min(ORBIT_MAX_VEL_RAD, vy * ORBIT_PITCH_RAD_PER_PX)),
    velYaw: Math.max(-ORBIT_MAX_VEL_RAD, Math.min(ORBIT_MAX_VEL_RAD, vx * ORBIT_YAW_RAD_PER_PX)),
  };
}

function hasPointerCoords(ev) {
  if (!ev) return false;
  return (Number(ev.clientX) || 0) !== 0 || (Number(ev.clientY) || 0) !== 0;
}

function resolvePickedControlAction(picked) {
  if (!picked || picked.kind !== 'control') return null;
  return picked.action || picked.id || null;
}

/* Off-mode stub controller factory */
function buildOffController(ctx) {
  var root = ctx.root;
  var doc = ctx.doc;
  var bentoUi = ctx.bentoUi;
  var hostBridge = ctx.hostBridge;
  var requestedStageMode = ctx.requestedStageMode;
  var mountFn = ctx.mountPeriodicPicker;
  if (typeof bentoUi.cleanupUiResiduals === 'function') bentoUi.cleanupUiResiduals(doc);
  if (typeof hostBridge.setHoldTooltipSuppression === 'function') hostBridge.setHoldTooltipSuppression(doc, false);
  if (typeof hostBridge.setOpenTooltipSuppression === 'function') hostBridge.setOpenTooltipSuppression(doc, false);
  var offStageMode = requestedStageMode;
  var offController = {
    destroy: function () {
      if (typeof bentoUi.cleanupUiResiduals === 'function') bentoUi.cleanupUiResiduals(doc);
    },
    getStatus: function () {
      return { status: 'off', mode: 'off', stageMode: offStageMode, orchLatched: false, open: false };
    },
    setMode: function (nextMode) {
      if (nextMode === 'on') {
        return mountFn({
          root: root,
          doc: doc,
          mode: 'on',
          initialStageMode: offStageMode,
        });
      }
      if (typeof bentoUi.cleanupUiResiduals === 'function') bentoUi.cleanupUiResiduals(doc);
      return offController;
    },
    open: function () { return false; },
    close: function () {},
    isOpen: function () { return false; },
    getStageMode: function () { return offStageMode; },
    setStageMode: function (m) {
      offStageMode = m === 'fullscreen' ? 'fullscreen' : 'drawer';
      return offStageMode;
    },
    toggleStageMode: function () {
      offStageMode = offStageMode === 'drawer' ? 'fullscreen' : 'drawer';
      return offStageMode;
    },
    toggleCardFlip: function () { return false; },
    setPointerNorm: function () { return false; },
    setPointerClient: function () { return false; },
    getProjectedRects: function () { return null; },
    getChassisOrbit: function () { return { pitch: 0, yaw: 0, isRotated: false }; },
    setChassisOrbit: function () { return false; },
    resetChassisOrbit: function () { return false; },
    syncBadges: function () {},
    onHostTriggerChanged: function () {},
    getAuxPage: function () { return 0; },
    setAuxPage: function () { return 0; },
    getAuxPageCount: function () { return 1; },
  };
  return offController;
}
