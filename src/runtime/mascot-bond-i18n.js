// Mascot Bond & Interaction Codex 12-language locale pack (0 HTML-sinks, 0 yue, 0 forbidden terms)
(function (root, factory) {
  const api = factory();
  if (root && typeof root === 'object') root.__agPrismMascotBondI18n = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agPrismMascotBondI18n = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const LOCALES = Object.freeze(['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru']);
  const LOCALE_INDEX = Object.freeze(Object.fromEntries(LOCALES.map((l, i) => [l, i])));

  const unpackTable = (spec) => {
    const out = {};
    for (const [k, row] of Object.entries(spec)) {
      const parts = row.split('|');
      out[k] = Object.freeze(parts.length === 1 ? Array(LOCALES.length).fill(parts[0]) : parts);
    }
    return Object.freeze(out);
  };

  // [zh-CN|zh-TW|en|ja|ko|es|fr|de|tr|vi|pt-BR|ru]
  const TABLE = unpackTable({
mascotCodexBtn:'羁绊图鉴|羈絆圖鑑|Bond Codex|絆図鑑|유대 도감|Códice|Codex|Kodex|Bağ Kodeksi|Sổ gắn kết|Códice|Кодекс',
mascotCodexTitle:'桌宠羁绊与图鉴|桌寵羈絆與圖鑑|Mascot Bond & Codex|マスコット絆図鑑|마스코트 유대 도감|Vínculo y códice|Lien et codex|Bindung & Kodex|Maskot Bağı ve Kodeks|Gắn kết & Sổ linh vật|Vínculo e Códice dos Mascotes|Связь и кодекс',
mascotCodexClose:'关闭|關閉|Close|閉じる|닫기|Cerrar|Fermer|Schließen|Kapat|Đóng|Fechar|Закрыть',
mascotCodexBack:'返回舞台|返回舞台|Back to Stage|ステージへ戻る|무대로|Volver al escenario|Retour scène|Zurück zur Bühne|Sahneye dön|Về sân khấu|Voltar ao palco|К сцене',
mascotCodexHint:'在输入框舞台与桌宠互动即可累积羁绊经验并点亮图鉴；点击上方宠物卡片可筛选专属条目|在輸入框舞台與桌寵互動即可累積羈絆經驗並點亮圖鑑；點擊上方寵物卡片可篩選專屬條目|Interact with mascots on the composer stage to earn bond XP and unlock entries; click a pet card to filter.|入力欄のマスコットと触れ合うと絆XPが貯まり図鑑が解放されます。ペットカードで絞り込み可能。|입력창에서 마스코트와 교감해 유대 XP를 쌓고 도감을 해금하세요. 펫 카드로 필터링할 수 있습니다.|Interactúa con las mascotas en el editor para ganar XP y desbloquear entradas; pulsa una tarjeta para filtrar.|Interagissez avec les mascottes sur la saisie pour gagner de l’XP ; cliquez sur une carte pour filtrer.|Interagiere am Eingabefeld mit Maskottchen für Bindungs-XP; klicke auf eine Karte zum Filtern.|Bağ XP kazanmak ve kayıtları açmak için yazma alanında maskotlarla etkileşin; filtrelemek için karta tıklayın.|Tương tác với linh vật trên khung nhập để tích XP gắn kết và mở khóa mục; nhấp thẻ linh vật để lọc.|Interaja com os mascotes na entrada para ganhar XP de vínculo e desbloquear registros; clique num cartão para filtrar.|Общайтесь с питомцами за XP; клик по карте — фильтр.',
mascotCodexAllPets:'全部宠物|全部寵物|All Pets|すべて|전체 펫|Todas|Toutes|Alle|Tümü|Tất cả|Todos|Все',
mascotCodexCatDirect:'直接互动|直接互動|Direct Touch|直接ふれあい|직접 교감|Interacción|Direct|Direkt|Doğrudan|Tương tác trực tiếp|Toque direto|Контакт',
mascotCodexCatWorkflow:'输入与指令|輸入與指令|Typing & Commands|入力・コマンド|입력·명령|Escritura y comandos|Saisie & commandes|Eingabe & Befehle|Yazım ve Komutlar|Nhập liệu & Lệnh|Digitação e comandos|Ввод и команды',
mascotCodexCatEcosystem:'任务与协作|任務與協作|Tasks & Collabs|タスク・連携|작업·협동|Tareas y equipo|Tâches & duo|Aufgaben & Team|Görev ve İşbirliği|Tác vụ & Phối hợp|Tarefas e equipe|Задачи и дуэт',
mascotCodexMax:'MAX|MAX|MAX|MAX|MAX|MAX|MAX|MAX|MAX|MAX|MÁX|MAX',
mascotCodexSecret:'隐藏彩蛋|隱藏彩蛋|Secret|シークレット|비밀|Secreto|Secret|Geheim|Gizli|Bí mật|Secreto|Секрет',
mascotSpeciesCrab:'火蟹|火蟹|Ember Crab|炎ガニ|화염 크랩|Cangrejo|Crabe ardent|Feuerkrabbe|Ateş Yengeci|Cua Lửa|Caranguejo|Краб',
mascotSpeciesCat:"暗影猫|暗影貓|Shadow Cat|シャドウ猫|그림자 캣|Gato sombra|Chat d'ombre|Schattenkatze|Gölge Kedi|Mèo Bóng|Gato Sombra|Кот тени",
mascotSpeciesDragon:'星尘龙|星塵龍|Stardust Dragon|星屑ドラゴン|별빛 드래곤|Dragón estelar|Dragon stellaire|Sternendrache|Yıldız Ejderi|Rồng Sao|Dragão Estelar|Дракон',
mascotSpeciesWhale:'深海鲸|深海鯨|Abyssal Whale|深海クジラ|심해 고래|Ballena abisal|Baleine abyssale|Tiefseewal|Derin Balina|Cá Voi Sâu|Baleia Abissal|Кит',
mascotBondLv1:'初识|初識|Acquainted|顔なじみ|첫 만남|Conocidos|Rencontre|Bekannt|Tanışık|Mới quen|Conhecidos|Знакомые',
mascotBondLv2:'熟络|熟絡|Friendly|仲良し|친근|Cercanos|Complices|Vertraut|Arkadaş|Thân thiện|Amigáveis|Приятели',
mascotBondLv3:'默契|默契|In Sync|息ぴったり|찰떡궁합|En sintonía|En phase|Eingespielt|Uyumlu|Ăn ý|Em sintonia|В унисон',
mascotBondLv4:'挚友|摯友|Besties|親友|절친|Inseparables|Inséparables|Beste Freunde|Dost|Bạn thân|Inseparáveis|Друзья',
mascotBondLv5:'灵魂羁绊|靈魂羈絆|Soulbound|魂の絆|영혼의 유대|Vínculo astral|Âmes liées|Seelenband|Ruh Bağı|Tri kỷ|Vínculo de alma|Родные души',
mc_poke_t:'轻戳回应|輕戳回應|Gentle Poke|つつき反応|가볍게 톡|Toque suave|Petit coup|Sanftes Antippen|Hafif Dokunuş|Chọc nhẹ|Toque suave|Тычок',
mc_poke_h:'左键单击清醒中的舞台桌宠触发专属反应|左鍵單擊清醒中的舞台桌寵觸發專屬反應|Left-click an awake mascot on the composer stage|ステージで起きているマスコットを左クリック|무대에서 깨어 있는 마스코트를 좌클릭하세요|Clic izquierdo en una mascota despierta en escena|Clic gauche sur une mascotte éveillée sur scène|Linksklick auf ein waches Maskottchen auf der Bühne|Sahnedeki uyanık bir maskota sol tıklayın|Nhấp chuột trái vào linh vật đang thức trên sân khấu|Clique esquerdo em um mascote acordado no palco|ЛКМ по бодрствующему питомцу',
mc_pet_t:'连环抚摸|連環撫摸|Cozy Petting|なでなで|쓰다듬기|Mimos|Caresses|Streicheln|Okşama|Vuốt ve|Carinho|Ласка',
mc_pet_h:'左键按住桌宠不动约 0.4 秒触发开心呼噜|左鍵按住桌寵不動約 0.4 秒觸發開心呼嚕|Press & hold left mouse button on a mascot ~0.4s|マスコットを約0.4秒左ボタン長押しする|마스코트를 약 0.4초간 좌클릭 길게 누르세요|Mantén clic izquierdo sobre una mascota ~0.4 s|Maintenez le clic gauche sur une mascotte ~0,4 s|Linke Maustaste ~0,4 s auf Maskottchen halten|Maskot üzerinde sol tuşu ~0,4 sn basılı tutun|Nhấn giữ chuột trái trên linh vật khoảng 0,4 giây|Segure o botão esquerdo no mascote por ~0,4 s|Зажмите ЛКМ ~0,4 с',
mc_feed_donut_t:'甜甜圈加餐|甜甜圈加餐|Donut Treat|ドーナツ差し入れ|도넛 간식|Dona dulce|Pause donut|Donut-Snack|Donut İkramı|Bánh donut|Lanche de rosquinha|Пончик',
mc_feed_donut_h:'右键点击舞台上的任意主桌宠投喂甜甜圈|右鍵點擊舞台上的任意主桌寵投餵甜甜圈|Right-click any main mascot on stage for a donut|ステージ上の主マスコットを右クリックして投げる|무대 위 메인 마스코트를 우클릭해 도넛 주기|Clic derecho en cualquier mascota principal en escena|Clic droit sur une mascotte principale sur scène|Rechtsklick auf ein Hauptmaskottchen auf der Bühne|Donut vermek için sahnedeki ana maskota sağ tıklayın|Nhấp chuột phải vào linh vật chính để cho ăn donut|Clique direito em qualquer mascote principal no palco|ПКМ по главному питомцу',
mc_feed_coffee_t:'热咖啡续命|熱咖啡續命|Coffee Break|ホットコーヒー|커피 타임|Café caliente|Pause café|Kaffeepause|Kahve Molası|Giờ cà phê|Pausa para o café|Кофе',
mc_feed_coffee_h:'按住 Alt（macOS 为 Option）左键点击主桌宠端上热咖啡|按住 Alt（macOS 為 Option）左鍵點擊主桌寵端上熱咖啡|Hold Alt (Option on macOS) + left-click a main mascot|Alt（macOSはOption）+主マスコットを左クリック|Alt(macOS는 Option) + 메인 마스코트 좌클릭|Mantén Alt (Option en macOS) + clic izquierdo|Maintenez Alt (Option sur macOS) + clic gauche|Halte Alt (Option auf macOS) + Linksklick|Alt (macOS’ta Option) + ana maskota sol tıklayın|Giữ Alt (Option trên macOS) + nhấp trái linh vật chính|Segure Alt (Option no macOS) + clique esquerdo|Alt (Option) + ЛКМ',
mc_sleep_wake_t:'唤醒打盹|喚醒打盹|Sleepy Wake|お昼寝起こし|졸음 깨우기|Despertar|Réveil doux|Sanft wecken|Uykudan Uyandır|Đánh thức|Despertar suave|Подъём',
mc_sleep_wake_h:'点击正在打盹闭眼的桌宠将它叫醒|點擊正在打盹閉眼的桌寵將牠叫醒|Click a dozing mascot to wake it up|居眠り中のマスコットをクリックして起こす|졸고 있는 마스코트를 클릭해 깨우세요|Pulsa una mascota dormida para despertarla|Cliquez sur une mascotte assoupie|Klicke ein dösendes Maskottchen an|Uyuklayan bir maskota tıklayıp uyandırın|Nhấp vào linh vật đang ngủ gật để đánh thức|Clique em um mascote cochilando para acordá-lo|Клик по спящему питомцу',
mc_tower_stack_t:'叠叠乐高塔|疊疊樂高塔|Mascot Tower|おんぶタワー|마스코트 탑|Torre de amigos|Tour empilée|Maskottchen-Turm|Maskot Kulesi|Tháp linh vật|Torre de mascotes|Башня',
mc_tower_stack_h:'拖拽一只桌宠落到另一只头顶叠罗汉|拖曳一隻桌寵落到另一隻頭頂疊羅漢|Drag one mascot onto another to stack|別のマスコットの上にドラッグして重ねる|한 마스코트를 다른 마스코트 위에 올리세요|Arrastra una mascota sobre otra para apilar|Glissez une mascotte sur une autre|Ziehe ein Maskottchen auf ein anderes|Bir maskotu diğerinin üstüne sürükleyin|Kéo một linh vật thả lên đầu linh vật khác|Arraste um mascote sobre outro para empilhar|Перетащите на другого',
mc_toss_angry_t:'连续抛飞|連續拋飛|Dizzy Fling|連続ジャグリング|연속 던지기|Lanzamiento|Lancer en série|Mehrfachwurf|Üst Üste Fırlat|Tung chóng mặt|Arremesso em série|Бросок x3',
mc_toss_angry_h:'短时间内连续甩抛同一只桌宠 3 次以上|短時間內連續甩拋同一隻桌寵 3 次以上|Fling the same mascot 3+ times in a row|同じマスコットを連続 3 回以上投げる|같은 마스코트를 연속 3회 이상 던지세요|Lanza la misma mascota 3+ veces seguidas|Lancez la même mascotte 3+ fois de suite|Wirf dasselbe Maskottchen 3+ Mal|Aynı maskotu art arda 3+ kez fırlatın|Tung liên tiếp cùng một linh vật từ 3 lần trở lên|Arremesse o mesmo mascote 3+ vezes seguidas|Бросьте одного 3+ раз',
mc_chroma_cat_t:'七彩星虹猫|七彩星虹貓|Chroma Resonance|虹色レゾナンス|크로마 캣|Resonancia croma|Résonance chroma|Chroma-Resonanz|Kroma Kedisi|Cộng hưởng sắc cầu vồng|Ressonância croma|Радуга',
mc_chroma_cat_h:"叠罗汉状态下满足会话共鸣后快速四连击暗影猫切换星虹共振|疊羅漢狀態下滿足會話共鳴後快速四連擊暗影貓切換星虹共振|While stacked in a tower after session resonance, rapidly 4-click Shadow Cat|セッション共鳴後のタワー状態でシャドウ猫を素早く4連クリック|세션 공명 후 탑 상태에서 그림자 캣을 빠르게 4연속 클릭|En torre tras resonancia de sesión, haz 4 clics rápidos en Gato sombra|En tour après résonance de session, 4 clics rapides sur Chat d'ombre|Im Turm nach Sitzungsresonanz 4x schnell auf Schattenkatze klicken|Oturum rezonansı sonrası kulede Gölge Kediye hızla 4 kez tıklayın|Khi xếp tháp sau cộng hưởng phiên, nhấp nhanh 4 lần Mèo Bóng|Em torre após ressonância, clique 4x rápido no Gato Sombra|В башне 4 быстрых клика по коту",
mc_chroma_cat_clue:'某只紫色猫咪身上似乎藏着彩虹秘密…|某隻紫色貓咪身上似乎藏著彩虹秘密…|A certain purple cat hides a prismatic secret…|紫色のネコに虹色の秘密があるらしい…|보라색 고양이에게 무지개 비밀이 숨어 있어요…|Cierto gato púrpura esconde un secreto arcoíris…|Un certain chat violet cache un secret prismatique…|Eine violette Katze hütet ein Regenbogen-Geheimnis…|Mor bir kedide gökkuşağı sırrı gizli gibi…|Một chú mèo tím dường như cất giấu bí mật cầu vồng…|Certo gato roxo guarda um segredo prismático…|Кот хранит радужную тайну…',
mc_typing_punct_t:'标点共鸣|標點共鳴|Punctuation Spark|句読点リアクション|문장부호 반응|Chispa puntual|Écho ponctué|Satzzeichen-Funke|Noktalama Tepkisi|Phản ứng dấu câu|Faísca de pontuação|Знаки',
mc_typing_punct_h:'在输入框敲下以 ? 或 ! 结尾的句子|在輸入框敲下以 ? 或 ! 結尾的句子|Type text ending with ? or ! in the composer|末尾が ? や ! の文章を入力する|입력창에 ? 또는 ! 로 끝나는 문장을 입력하세요|Escribe una frase terminada en ? o !|Saisissez une phrase finissant par ? ou !|Tippe einen Satz mit ? oder ! am Ende|Sonu ? veya ! ile biten bir metin yazın|Gõ câu kết thúc bằng ? hoặc ! trong khung nhập|Digite uma frase terminada com ? ou ! na entrada|Введите фразу с ? или !',
mc_send_salute_t:'发送致敬|發送致敬|Send Salute|送信敬礼|전송 경례|Saludo de envío|Salut d’envoi|Sende-Salut|Gönderi Selamı|Chào khi gửi|Saudação de envio|Салют',
mc_send_salute_h:'发送消息时工作中的桌宠会向你敬礼欢送|發送訊息時工作中的桌寵會向你敬禮歡送|Send a prompt to make active mascots salute|メッセージ送信時にマスコットが敬礼する|메시지를 전송하면 마스코트가 경례합니다|Envía un mensaje para que saluden|Envoyez un message pour déclencher le salut|Sende eine Nachricht für den Salut|Maskotların selam vermesi için mesaj gönderin|Gửi tin nhắn để linh vật đang hoạt động chào|Envie um comando para os mascotes ativos saudarem|Отправьте запрос — салют',
mc_slash_theater_t:'斜杠小剧场|斜槓小劇場|Slash Theater|スラッシュ劇場|슬래시 극장|Teatro slash|Théâtre slash|Slash-Theater|Eğik Çizgi Sahnesi|Sân khấu lệnh /|Teatro de comandos|Слэш',
mc_slash_theater_h:'在输入框执行 /boost、/plan、/goal、/learn 等斜杠指令|在輸入框執行 /boost、/plan、/goal、/learn 等斜線指令|Run slash commands like /boost, /plan, /goal, /learn in composer|入力欄で /boost、/plan、/goal、/learn 等を実行|입력창에서 /boost, /plan, /goal, /learn 명령 실행|Ejecuta comandos como /boost, /plan, /goal o /learn|Lancez des commandes comme /boost, /plan, /goal, /learn|Führe Befehle wie /boost, /plan, /goal, /learn aus|Yazma alanında /boost, /plan, /goal, /learn çalıştırın|Chạy lệnh /boost, /plan, /goal, /learn ở khung nhập|Execute /boost, /plan, /goal ou /learn na entrada|Команды /boost, /plan, /goal, /learn',
mc_camp_handoff_t:'阵营交接|陣營交接|Camp Handoff|陣営交代|진영 교대|Relevo de bando|Relais de camp|Lagerwechsel|Kamp Devri|Chuyển giao đội|Revezamento de bando|Смена',
mc_camp_handoff_h:'切换模型阵营、推理档位或子代理接力时触发|切換模型陣營、推理檔位或子代理接力時觸發|Switch model camp, reasoning effort, or agent|モデルや推論レベル、エージェントを切り替える|모델 진영이나 추론 강도, 에이전트를 전환하세요|Cambia de modelo, esfuerzo o agente|Changez de modèle, d’effort ou d’agent|Wechsle Modell, Denkstufe oder Agent|Model kampını, eforu veya ajanı değiştirin|Chuyển nhóm mô hình, mức suy luận hoặc agent|Troque modelo, nível de esforço ou agente|Смените модель или агента',
mc_code_copied_t:'代码复制欢呼|代碼複製歡呼|Code Copied|コードコピー祝い|코드 복사 축하|Código copiado|Code copié|Code kopiert|Kod Kopyalama|Sao chép mã|Código copiado|Код',
mc_code_copied_h:'复制回复中的代码块时桌宠会开心比心|複製回覆中的代碼塊時桌寵會開心比心|Copy a code block from any AI reply|返信内のコードブロックをコピーする|응답의 코드 블록을 복사하세요|Copia un bloque de código de una respuesta|Copiez un bloc de code d’une réponse|Kopiere einen Codeblock aus einer Antwort|Bir yanıttaki kod bloğunu kopyalayın|Sao chép khối mã từ bất kỳ câu trả lời AI nào|Copie um bloco de código de qualquer resposta da IA|Скопируйте блок кода',
mc_ripple_gaze_t:'波纹注视|波紋注視|Ripple Gaze|波紋ウォッチ|물결 응시|Mirada al pulso|Regard d’onde|Wellenblick|Dalga Bakışı|Ngắm sóng|Olhar na onda|Волна',
mc_ripple_gaze_h:'未开启壁纸时点击空白首页背景触发矩阵字符波纹|未開啟桌布時點擊空白首頁背景觸發矩陣字元波紋|Click blank Studio home background when wallpaper is off|壁紙オフ時にホームの空白背景をクリックして波紋発動|배경화면 꺼짐 시 홈 빈 배경을 클릭해 문자 물결 발동|Sin fondo activo, clic en el inicio vacío para ondas|Fond désactivé, clic sur l’accueil vide pour l’onde|Ohne Wallpaper auf leeren Studio-Start klicken|Duvar kağıdı kapalıyken boş ana sayfaya tıklayın|Khi tắt nền, nhấp vùng trống trang chủ tạo sóng ma trận|Sem papel de parede, clique no fundo vazio do início|Клик по пустой главной',
mc_task_complete_t:'任务凯旋|任務凱旋|Task Triumph|タスク完了祝い|작업 완료 축하|Tarea completada|Mission réussie|Aufgabe erfüllt|Görev Zaferi|Hoàn thành tác vụ|Triunfo da tarefa|Триумф',
mc_task_complete_h:'等待一次 AI 生成任务顺利完成|等待一次 AI 生成任務順利完成|Wait for an AI response stream to finish|AI の応答生成が無事に完了するまで待つ|AI 응답 생성이 완료될 때까지 기다리세요|Espera a que termine una respuesta de IA|Attendez la fin d’une réponse de l’IA|Warte auf den Abschluss einer KI-Antwort|Bir yapay zeka yanıtının bitmesini bekleyin|Chờ một luồng phản hồi AI hoàn tất trọn vẹn|Aguarde a conclusão de uma resposta da IA|Дождитесь ответа ИИ',
mc_files_changed_t:'文件变更围观|文件變更圍觀|File Watch|ファイル変更見守り|파일 변경 구경|Cambio de archivo|Fichiers modifiés|Datei-Wache|Dosya Takibi|Theo dõi tệp|Observador de arquivos|Файлы',
mc_files_changed_h:'AI 编辑或新建工作区文件时桌宠会探头围观|AI 編輯或新建工作區文件時桌寵會探頭圍觀|Let the agent modify or create workspace files|エージェントがファイルを変更・作成すると反応|에이전트가 작업 공간 파일을 수정할 때 반응합니다|Deja que el agente edite archivos del proyecto|Laissez l’agent modifier des fichiers du projet|Lass den Agenten Projektdateien bearbeiten|Ajanın çalışma alanı dosyalarını düzenlemesini izleyin|Để agent chỉnh sửa hoặc tạo tệp trong workspace|Deixe o agente editar ou criar arquivos no workspace|Агент изменил файл',
mc_drag_social_t:'社交碰头|社交碰頭|Buddy Bump|なかよし接触|친구 마주침|Choque amistoso|Rencontre amicale|Freundes-Rempler|Arkadaş Teması|Chạm trán bạn bè|Encontro amigável|Встреча',
mc_drag_social_h:'拖动桌宠靠近同伴触发碰头或转身打招呼|拖動桌寵靠近同伴觸發碰頭或轉身打招呼|Drag mascots together to bump or greet|マスコット同士を近づけて挨拶・ぶつかり反応|마스코트를 동료 근처로 끌어 인사시키세요|Acerca dos mascotas para que se saluden|Rapprochez deux mascottes pour qu’elles se saluent|Ziehe Maskottchen zusammen zum Grüßen|Selamlaşmaları için maskotları yaklaştırın|Kéo các linh vật lại gần nhau để chào hỏi|Aproxime dois mascotes para se cumprimentarem|Сдвиньте питомцев вместе',
mc_mini_crabs_t:'迷你小蟹联动|迷你小蟹聯動|Mini Crab Crew|ミニ蟹トリオ|미니 크랩 콤비|Trío mini cangrejo|Équipe mini crabes|Mini-Krabben-Crew|Mini Yengeç Ekibi|Đội cua nhỏ|Turma dos mini caranguejos|Мини-крабы',
mc_mini_crabs_h:'在编队开启「+迷你蟹群」后，轻点角落迷你蟹或触发巡游|在編隊開啟「+迷你蟹群」後，輕點角落迷你蟹或觸發巡遊|Enable "+Mini Crabs" in squad, then tap corner mini crabs or trigger parade|編成で「+ミニ蟹群」を有効化し隅のミニ蟹をタップ|편성에서 "+미니 크랩"을 켜고 구석 미니 크랩을 탭|Activa "+Mini cangrejos" en equipo y tócalos o inicia paseo|Activez « +Mini crabes » puis touchez-les ou lancez la parade|Aktiviere „+Mini-Krabben“ im Team und tippe sie an|Ekipte "+Mini Yengeçler"i açıp mini yengeçlere dokunun|Bật "+Đàn cua nhỏ" rồi chạm cua nhỏ ở góc hoặc diễu hành|Ative "+Mini Caranguejos" na equipe e toque neles no canto|Включите «+Мини-крабы»',
  });

  function normalizeLocale(lang) {
    const raw = typeof lang === 'string' ? lang.trim().toLowerCase().replace(/_/g, '-') : '';
    if (!raw || raw === 'auto') return 'en';
    if (raw === 'zh-tw' || raw === 'zh-hk' || raw === 'zh-mo' || raw === 'zh-hant' || raw.startsWith('zh-hant-')) return 'zh-TW';
    if (raw === 'zh' || raw === 'zh-cn' || raw === 'zh-hans' || raw.startsWith('zh-') || raw === 'yue' || raw.startsWith('yue-')) return 'zh-CN';
    if (raw === 'ja' || raw.startsWith('ja-')) return 'ja';
    if (raw === 'ko' || raw.startsWith('ko-')) return 'ko';
    if (raw === 'es' || raw.startsWith('es-')) return 'es';
    if (raw === 'fr' || raw.startsWith('fr-')) return 'fr';
    if (raw === 'de' || raw.startsWith('de-')) return 'de';
    if (raw === 'tr' || raw.startsWith('tr-') || raw === 'turkish' || raw === 'türkçe' || raw === 'turkce') return 'tr';
    if (raw === 'vi' || raw.startsWith('vi-') || raw === 'vietnamese' || raw === 'tiếng việt' || raw === 'tieng viet') return 'vi';
    if (raw === 'pt' || raw.startsWith('pt-') || raw === 'portuguese' || raw === 'português' || raw === 'portugues') return 'pt-BR';
    if (raw === 'ru' || raw.startsWith('ru-') || raw === 'russian' || raw === 'русский') return 'ru';
    return 'en';
  }

  function getStrings(lang) {
    const idx = LOCALE_INDEX[normalizeLocale(lang)] ?? 2;
    const out = {};
    for (const key of Object.keys(TABLE)) out[key] = TABLE[key][idx];
    return out;
  }

  function t(lang, key) {
    const row = TABLE[key];
    if (!row) return String(key || '');
    const idx = LOCALE_INDEX[normalizeLocale(lang)] ?? 2;
    return row[idx] !== undefined ? row[idx] : row[2];
  }

  return { LOCALES, TABLE, normalizeLocale, getStrings, t };
});
