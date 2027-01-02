// Obsidian Prism - Project Partitions 12-locale i18n dictionary
(function (G) {
  'use strict';
  if (!G) return;

  const I18N_KEYS = 'partition|newPartition|renamePartition|deletePartition|moveUp|moveDown|removeFromPartition|noPartitions|emptyProjects|emptyConvs|copyProjectName|projectSettings|revealInExplorer|deleteProject|newConvInProject|projectOptions|partitionOptions|showMore|showLess|inputPlaceholder|confirm|cancel|copied|movedTo|removedToast|createdToast|renamedToast|deletedToast|duplicateName|emptyName|untitled|now|pinConv|unpinConv|markUnread|markRead|renameConv|archiveConv|copyTitle|copyId|splitRight|splitDown|stopConv|deleteConv|delConvTitle|delConvMsg|archivedToast|undo|copiedTitle|copiedId|splitErr|actionFailed|moreOptions|locateCurrent|locateEmpty'.split('|');
  const I18N_PACKS = {
    'zh-CN': '分区|新建分区|重命名分区|删除分区|上移分区|下移分区|移出分区|暂无分区|暂无项目|暂无会话|复制项目名称|项目配置|在文件资源管理器中显示|删除项目|在项目中新建会话|项目选项|分区选项|显示更多|收起|输入分区名称|确定|取消|已复制项目名称|已归入分区「{0}」|已移回 Projects|已创建分区「{0}」|已重命名为「{0}」|已删除分区，项目已移回 Projects|已存在同名分区|分区名称不能为空|未命名会话|刚刚|置顶|取消置顶|标为未读|标为已读|重命名|归档|复制对话标题|复制对话 ID|向右侧分屏|向下分屏|停止运行|删除对话|删除对话|确定永久删除「{0}」？|已归档「{0}」|撤销|已复制标题|已复制 ID|请先打开对话再分屏|操作失败|更多选项|定位当前对话与项目|暂无可定位对话',
    'zh-TW': '分區|新建分區|重新命名分區|刪除分區|上移分區|下移分區|移出分區|暫無分區|暫無專案|暫無會話|複製專案名稱|專案設定|在檔案總管中顯示|刪除專案|在專案中新建會話|專案選項|分區選項|顯示更多|收起|輸入分區名稱|確定|取消|已複製專案名稱|已歸入分區「{0}」|已移回 Projects|已建立分區「{0}」|已重新命名為「{0}」|已刪除分區，專案已移回 Projects|已存在同名分區|分區名稱不能為空|未命名會話|剛剛|置頂|取消置頂|標為未讀|標為已讀|重新命名|封存|複製對話標題|複製對話 ID|向右側分割|向下分割|停止執行|刪除對話|刪除對話|確定永久刪除「{0}」？|已封存「{0}」|復原|已複製標題|已複製 ID|請先開啟對話再分割|操作失敗|更多選項|定位目前對話與專案|暫無可定位對話',
    en: 'Partition|New Partition|Rename Partition|Delete Partition|Move Up|Move Down|Remove from Partition|No partitions yet|No projects|No conversations|Copy Project Name|Project Settings|Show in File Explorer|Delete Project|New Conversation in Project|Project options|Partition options|Show more|Show less|Partition name|Confirm|Cancel|Project name copied|Moved to "{0}"|Moved back to Projects|Created partition "{0}"|Renamed to "{0}"|Partition deleted; projects returned to Projects|Partition name already exists|Partition name cannot be empty|Untitled|now|Pin|Unpin|Mark Unread|Mark Read|Rename|Archive|Copy Title|Copy ID|Split Right|Split Down|Stop|Delete|Delete Conversation|Delete "{0}" permanently?|Archived "{0}"|Undo|Title copied|ID copied|Open chat to split|Action failed|More options|Locate active chat|No active chat',
    ja: 'セクション|新しいセクション|名前を変更|セクションを削除|上へ移動|下へ移動|セクションから外す|セクションなし|プロジェクトなし|会話なし|プロジェクト名をコピー|プロジェクト設定|エクスプローラーで表示|プロジェクトを削除|新しい会話を開始|プロジェクトオプション|セクションオプション|もっと見る|折りたたむ|セクション名を入力|確定|キャンセル|プロジェクト名をコピーしました|「{0}」へ移動しました|Projects に戻しました|「{0}」を作成しました|「{0}」に変更しました|セクションを削除しました|同名のセクションが存在します|名前を入力してください|無題の会話|今|ピン留め|解除|未読にする|既読にする|名前変更|アーカイブ|タイトルをコピー|ID をコピー|右に分割|下に分割|停止|削除|会話を削除|「{0}」を削除しますか？|「{0}」をアーカイブ|元に戻す|タイトルをコピーしました|ID をコピーしました|会話を開いて分割|失敗しました|その他のオプション|現在の会話を表示|対象の会話なし',
    ko: '섹션|새 섹션|이름 변경|섹션 삭제|위로 이동|아래로 이동|섹션에서 제거|섹션 없음|프로젝트 없음|대화 없음|프로젝트 이름 복사|프로젝트 설정|탐색기에서 표시|프로젝트 삭제|프로젝트에서 새 대화|프로젝트 옵션|섹션 옵션|더 보기|접기|섹션 이름 입력|확인|취소|프로젝트 이름을 복사했습니다|"{0}" 섹션으로 이동됨|Projects로 이동됨|"{0}" 섹션 생성됨|"{0}"(으)로 변경됨|섹션이 삭제되었습니다|같은 이름의 섹션이 있습니다|이름을 입력하세요|제목 없음|방금|고정|해제|읽지 않음|읽음|이름 변경|보관|제목 복사|ID 복사|오른쪽 분할|아래 분할|중지|삭제|대화 삭제|"{0}"을(를) 삭제할까요?|"{0}" 보관됨|실행 취소|제목 복사됨|ID 복사됨|대화를 먼저 여세요|작업 실패|추가 옵션|현재 대화 찾기|활성 대화 없음',
    es: 'Sección|Nueva sección|Renombrar sección|Eliminar sección|Subir|Bajar|Quitar de la sección|Sin secciones|Sin proyectos|Sin conversaciones|Copiar nombre|Configuración|Mostrar en explorador|Eliminar proyecto|Nueva conversación|Opciones del proyecto|Opciones de sección|Mostrar más|Mostrar menos|Nombre de sección|Aceptar|Cancelar|Nombre copiado|Movido a "{0}"|Devuelto a Projects|Sección "{0}" creada|Renombrado a "{0}"|Sección eliminada|Ya existe esa sección|El nombre no puede estar vacío|Sin título|ahora|Fijar|Desfijar|No leído|Leído|Renombrar|Archivar|Copiar título|Copiar ID|Dividir derecha|Dividir abajo|Detener|Eliminar|Eliminar chat|¿Eliminar "{0}"?|"{0}" archivado|Deshacer|Título copiado|ID copiado|Abre el chat primero|Error|Más opciones|Ubicar chat actual|Sin chat activo',
    fr: 'Section|Nouvelle section|Renommer|Supprimer la section|Monter|Descendre|Retirer de la section|Aucune section|Aucun projet|Aucune conversation|Copier le nom|Paramètres du projet|Afficher dans l\'explorateur|Supprimer le projet|Nouvelle conversation|Options du projet|Options de section|Afficher plus|Réduire|Nom de la section|Confirmer|Annuler|Nom copié|Déplacé vers "{0}"|Replacé dans Projects|Section "{0}" créée|Renommé en "{0}"|Section supprimée|Cette section existe déjà|Le nom ne peut pas être vide|Sans titre|maintenant|Épingler|Désépingler|Non lu|Lu|Renommer|Archiver|Copier le titre|Copier l\'ID|À droite|En bas|Arrêter|Supprimer|Supprimer le chat|Supprimer « {0} » ?|« {0} » archivée|Annuler|Titre copié|ID copié|Ouvrez le chat d\'abord|Échec|Plus d\'options|Localiser le chat|Aucun chat actif',
    de: 'Bereich|Neuer Bereich|Umbenennen|Bereich löschen|Nach oben|Nach unten|Aus Bereich entfernen|Keine Bereiche|Keine Projekte|Keine Unterhaltungen|Projektname kopieren|Projekteinstellungen|Im Explorer anzeigen|Projekt löschen|Neue Unterhaltung|Projektoptionen|Bereichsoptionen|Mehr anzeigen|Weniger|Bereichsname|Bestätigen|Abbrechen|Name kopiert|Nach "{0}" verschoben|Zurück in Projects|Bereich "{0}" erstellt|Umbenannt in "{0}"|Bereich gelöscht|Bereich existiert bereits|Name darf nicht leer sein|Unbenannt|jetzt|Anheften|Lösen|Ungelesen|Gelesen|Umbenennen|Archivieren|Titel kopieren|ID kopieren|Rechts teilen|Unten teilen|Stoppen|Löschen|Chat löschen|"{0}" löschen?|"{0}" archiviert|Rückgängig|Titel kopiert|ID kopiert|Chat erst öffnen|Fehler|Weitere Optionen|Aktiven Chat finden|Kein aktiver Chat',
    tr: 'Bölüm|Yeni Bölüm|Bölümü Yeniden Adlandır|Bölümü Sil|Yukarı Taşı|Aşağı Taşı|Bölümden Çıkar|Henüz bölüm yok|Proje yok|Sohbet yok|Proje Adını Kopyala|Proje Ayarları|Dosya Gezgininde Göster|Projeyi Sil|Projede Yeni Sohbet|Proje seçenekleri|Bölüm seçenekleri|Daha fazla göster|Daha az göster|Bölüm adı|Onayla|İptal|Proje adı kopyalandı|"{0}" bölümüne taşındı|Projects listesine geri taşındı|"{0}" bölümü oluşturuldu|"{0}" olarak yeniden adlandırıldı|Bölüm silindi; projeler Projects listesine döndü|Bu bölüm adı zaten var|Bölüm adı boş olamaz|Adsız|şimdi|Sabitle|Kaldır|Okunmadı|Okundu|Adlandır|Arşivle|Başlığı kopyala|Kimliği kopyala|Sağa böl|Aşağı böl|Durdur|Sil|Sohbeti sil|"{0}" silinsin mi?|"{0}" arşivlendi|Geri Al|Başlık kopyalandı|Kimlik kopyalandı|Önce sohbeti açın|Başarısız|Diğer seçenekler|Etkin sohbeti bul|Etkin sohbet yok',
    vi: 'Phân vùng|Phân vùng mới|Đổi tên phân vùng|Xóa phân vùng|Chuyển lên|Chuyển xuống|Bỏ khỏi phân vùng|Chưa có phân vùng|Chưa có dự án|Chưa có hội thoại|Chép tên dự án|Cài đặt dự án|Mở trong File Explorer|Xóa dự án|Hội thoại mới trong dự án|Tùy chọn dự án|Tùy chọn phân vùng|Hiện thêm|Thu gọn|Tên phân vùng|Xác nhận|Hủy|Đã chép tên dự án|Đã chuyển vào "{0}"|Đã trả về Projects|Đã tạo phân vùng "{0}"|Đã đổi tên thành "{0}"|Đã xóa phân vùng; dự án trả về Projects|Tên phân vùng đã tồn tại|Tên phân vùng không được trống|Chưa đặt tên|vừa xong|Ghim|Bỏ ghim|Đánh dấu chưa đọc|Đánh dấu đã đọc|Đổi tên|Lưu trữ|Chép tiêu đề|Chép ID|Chia sang phải|Chia xuống dưới|Dừng|Xóa|Xóa hội thoại|Xóa vĩnh viễn "{0}"?|Đã lưu trữ "{0}"|Hoàn tác|Đã chép tiêu đề|Đã chép ID|Mở hội thoại trước khi chia|Thao tác thất bại|Tùy chọn khác|Định vị hội thoại|Không có hội thoại',
    'pt-BR': 'Partição|Nova Partição|Renomear Partição|Excluir Partição|Mover para Cima|Mover para Baixo|Remover da Partição|Nenhuma partição ainda|Sem projetos|Sem conversas|Copiar Nome do Projeto|Configurações do Projeto|Mostrar no Explorador|Excluir Projeto|Nova Conversa no Projeto|Opções do projeto|Opções da partição|Mostrar mais|Mostrar menos|Nome da partição|Confirmar|Cancelar|Nome do projeto copiado|Movido para "{0}"|Movido de volta para Projects|Partição "{0}" criada|Renomeado para "{0}"|Partição excluída; projetos retornaram para Projects|Este nome de partição já existe|O nome da partição não pode ficar vazio|Sem título|agora|Fixar|Desafixar|Não lida|Lida|Renomear|Arquivar|Copiar título|Copiar ID|Dividir à direita|Dividir abaixo|Parar|Excluir|Excluir conversa|Excluir "{0}"?|"{0}" arquivada|Desfazer|Título copiado|ID copiado|Abra a conversa primeiro|Falhou|Mais opções|Localizar chat atual|Sem chat ativo',
    ru: 'Раздел|Новый раздел|Переименовать раздел|Удалить раздел|Переместить вверх|Переместить вниз|Убрать из раздела|Разделов пока нет|Нет проектов|Нет чатов|Копировать имя|Настройки проекта|Показать в проводнике|Удалить проект|Новый чат в проекте|Опции проекта|Опции раздела|Показать ещё|Свернуть|Имя раздела|Подтвердить|Отмена|Имя скопировано|Перемещено в «{0}»|Возвращено в Projects|Создан раздел «{0}»|Переименовано в «{0}»|Раздел удалён; проекты в Projects|Раздел уже существует|Имя не может быть пустым|Без названия|сейчас|Закрепить|Открепить|Не прочитано|Прочитано|Переименовать|В архив|Копировать заголовок|Копировать ID|Разделить вправо|Разделить вниз|Остановить|Удалить|Удалить чат|Удалить «{0}» навсегда?|В архиве: «{0}»|Отменить|Заголовок скопирован|ID скопирован|Сначала откройте чат|Ошибка|Ещё|Найти текущий чат|Нет активного чата',
  };
  const packDict = (keys, packs, frz) => {
    const out = {};
    for (const [k, raw] of Object.entries(packs)) {
      const arr = raw.split('|'), obj = {};
      for (let i = 0; i < keys.length; i++) obj[keys[i]] = arr[i] || '';
      out[k] = frz ? Object.freeze(obj) : obj;
    }
    return frz ? Object.freeze(out) : out;
  };
  const I18N = packDict(I18N_KEYS, I18N_PACKS);

  const DND_I18N = packDict('expandAll|collapseAll|addProj|dropOut|autoAssigned|draggingPart|draggingProj'.split('|'), {
    'zh-CN': '展开分区内全部项目|收起分区内全部项目|在此分区新建项目|拖出分区（归入未分组）|新项目已自动归入「{name}」|调整分区排序|拖动项目',
    'zh-TW': '展開分區內全部專案|收合分區內全部專案|在此分區新增專案|拖出分區（歸入未分組）|新專案已自動歸入「{name}」|調整分區排序|拖曳專案',
    en: 'Expand all projects in partition|Collapse all projects in partition|New project in this partition|Remove from partition|New project auto-assigned to "{name}"|Reorder partition|Move project',
    ja: 'パーティション内をすべて展開|パーティション内をすべて折りたたむ|このパーティションに新規プロジェクト|パーティションから外す|新規プロジェクトを「{name}」へ自動分類しました|パーティション並べ替え|プロジェクトを移動',
    ko: '파티션 내 모든 프로젝트 펼치기|파티션 내 모든 프로젝트 접기|이 파티션에 새 프로젝트 추가|파티션에서 빼기|새 프로젝트가 "{name}"에 자동 분류되었습니다|파티션 순서 변경|프로젝트 이동',
    es: 'Expandir todos los proyectos|Contraer todos los proyectos|Nuevo proyecto en esta particion|Sacar de la particion|Proyecto nuevo asignado a "{name}"|Reordenar particion|Mover proyecto',
    fr: 'Tout deplier dans la partition|Tout replier dans la partition|Nouveau projet dans cette partition|Retirer de la partition|Nouveau projet classe dans "{name}"|Reordonner la partition|Deplacer le projet',
    de: 'Alle Projekte aufklappen|Alle Projekte einklappen|Neues Projekt in dieser Partition|Aus Partition entfernen|Neues Projekt zu "{name}" zugeordnet|Partition sortieren|Projekt verschieben',
    tr: 'Bolumdeki tum projeleri ac|Bolumdeki tum projeleri kapat|Bu bolumde yeni proje|Bolumden cikar|Yeni proje "{name}" bolumune atandi|Bolum sirasini degistir|Projeyi tasi',
    vi: 'Mo rong tat ca du an|Thu gon tat ca du an|Du an moi trong phan vung nay|Bo khoi phan vung|Du an moi da tu gan vao "{name}"|Sap xep phan vung|Di chuyen du an',
    'pt-BR': 'Expandir todos os projetos|Recolher todos os projetos|Novo projeto nesta particao|Remover da particao|Novo projeto atribuido a "{name}"|Reordenar particao|Mover projeto',
    ru: 'Развернуть все проекты|Свернуть все проекты|Новый проект в разделе|Убрать из раздела|Новый проект добавлен в «{name}»|Порядок разделов|Перенос проекта',
  }, 1);

  function resolveLang(raw, win) {
    let s = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
    if (!s || s === 'auto') s = String(win?.navigator?.language || 'en').toLowerCase().replace(/_/g, '-');
    if (/^zh-(?:tw|hk|mo|hant)/.test(s)) return 'zh-TW';
    if (/^(?:zh|yue(?:-|$))|cantonese/.test(s)) return 'zh-CN';
    if (/^(?:tr|turkish|türkçe|turkce)$|^tr-/.test(s)) return 'tr';
    if (/^(?:vi|vietnamese|tiếng việt|tieng viet)$|^vi-/.test(s)) return 'vi';
    if (/^(?:pt(?:-|$)|portuguese|portugu[eê]s)/.test(s)) return 'pt-BR';
    if (/^(?:ru|russian|русск)/.test(s)) return 'ru';
    const m = s.match(/^(ja|ko|es|fr|de|tr|vi|ru)\b/);
    return m ? m[1] : 'en';
  }
  Object.defineProperties(I18N, { DND_I18N: { value: DND_I18N }, resolveLang: { value: resolveLang } });

  const F0 = 'M3 7.5A2 2 0 0 1 5 5.5H9.6L11.4 7.5H19A2 2 0 0 1 21 9.5V17A2 2 0 0 1 19 19H5A2 2 0 0 1 3 17Z';
  const F1 = 'M3 7.5A2 2 0 0 1 5 5.5H9.4L11.2 7.5H18.5A1.5 1.5 0 0 1 20 9V10.5H5.5L3 17.5Z';
  const F2 = 'M5.5 10.5H21L18.8 18A1.5 1.5 0 0 1 17.4 19H4.2A1.2 1.2 0 0 1 3.1 17.4Z';
  const ICON_PATHS = {
    partition: ['M3 6.5A1.5 1.5 0 0 1 4.5 5H10l1.6 1.8H19.5A1.5 1.5 0 0 1 21 8.3V17.5A1.5 1.5 0 0 1 19.5 19H4.5A1.5 1.5 0 0 1 3 17.5Z', 'M3 10.5H21'],
    partitionAdd: ['M3 6.5A1.5 1.5 0 0 1 4.5 5H10l1.6 1.8H19.5A1.5 1.5 0 0 1 21 8.3V11', 'M3 10.5H13', 'M3 6.5V17.5A1.5 1.5 0 0 0 4.5 19H12', 'M17.5 13.5V20.5', 'M14 17H21'],
    folder: [F0],
    folderOpen: [F1, F2],
    cloudFolder: ['M6.5 17.5H17.5A4 4 0 0 0 18.2 9.6A5.2 5.2 0 0 0 8.1 8.1A3.7 3.7 0 0 0 6.5 17.5Z'],
    cloudFolderOpen: ['M3.1 17.6V11.2C3.1 9.1 4.6 7.8 6.5 8.1C7.4 5.4 10.1 4.2 12.6 5C14.3 5.5 15.4 6.8 15.8 8.3C17.6 8.2 19.1 9.4 19.1 11.4', 'M5.4 11.4H21.2L18.9 18.2A1.4 1.4 0 0 1 17.5 19.2H4.2A1.2 1.2 0 0 1 3.1 17.7Z'],
    remoteFolder: [F0, 'M8.5 12.8A4.6 4.6 0 0 1 15.5 12.8', 'M10.4 14.8A2.3 2.3 0 0 1 13.6 14.8', 'M12 16.6H12.01'],
    remoteFolderOpen: [F1, F2, 'M9.3 14.4A3.8 3.8 0 0 1 15.3 14.4', 'M12.3 16.4H12.31'],
    sshFolder: [F0, 'M8 12L10.5 14L8 16', 'M12.5 16H16'],
    sshFolderOpen: [F1, F2, 'M9 13.4L11 15L9 16.6', 'M12.8 16.4H15.8'],
    chevronRight: ['M9 6L15 12L9 18'],
    check: ['M5 12.5L9.5 17L19 7.5'],
    plus: ['M12 5V19', 'M5 12H19'],
    moreVert: ['M12 5.5A1 1 0 1 0 12 7.5A1 1 0 1 0 12 5.5Z', 'M12 11A1 1 0 1 0 12 13A1 1 0 1 0 12 11Z', 'M12 16.5A1 1 0 1 0 12 18.5A1 1 0 1 0 12 16.5Z'],
    copy: ['M9 9H19V19H9Z', 'M5 15H4A1.5 1.5 0 0 1 2.5 13.5V4.5A1.5 1.5 0 0 1 4 3H13A1.5 1.5 0 0 1 14.5 4.5V5.5'],
    settings: ['M12 15A3 3 0 1 0 12 9A3 3 0 0 0 12 15Z', 'M12 7A5 5 0 1 0 12 17A5 5 0 0 0 12 7Z', 'M12 2V4M12 20V22M4.9 4.9L6.3 6.3M17.7 17.7L19.1 19.1M2 12H4M20 12H22M4.9 19.1L6.3 17.7M17.7 6.3L19.1 4.9'],
    external: ['M14 4H20V10', 'M10 14L20 4', 'M20 14V18.5A1.5 1.5 0 0 1 18.5 20H5.5A1.5 1.5 0 0 1 4 18.5V5.5A1.5 1.5 0 0 1 5.5 4H10'],
    trash: ['M3 6H21', 'M8 6V4H16V6', 'M6 6L7 20A1.5 1.5 0 0 0 8.5 21H15.5A1.5 1.5 0 0 0 17 20L18 6'],
    edit: ['M12 20H21', 'M16.5 3.5A2.12 2.12 0 0 1 19.5 6.5L7 19L3 20L4 16Z'],
    arrowUp: ['M12 19V5', 'M6 11L12 5L18 11'],
    arrowDown: ['M12 5V19', 'M6 13L12 19L18 13'],
    undo: ['M9 14L4 9L9 4', 'M20 20V13A4 4 0 0 0 16 9H4'],
    pin: ['M12 17V22', 'M5 17H19V15L17 13V7L19 5V4H5V5L7 7V13L5 15Z'],
    unpin: ['M12 17V22', 'M5 17H19V15L17 13V9', 'M9 4H17V5L15 7V10', 'M3 3L21 21'],
    unread: ['M21 12A9 9 0 1 1 13 3.1', 'M19 5A2.5 2.5 0 1 1 14 5A2.5 2.5 0 1 1 19 5Z'],
    archive: ['M3 6H21V9H3Z', 'M5 9V19A2 2 0 0 0 7 21H17A2 2 0 0 0 19 19V9', 'M10 13H14'],
    split: ['M4 5H20V19H4Z', 'M12 5V19'],
    splitDown: ['M4 5H20V19H4Z', 'M4 12H20'],
    stop: ['M6 6H18V18H6Z'],
    locate: ['M12 5A7 7 0 1 0 12 19A7 7 0 1 0 12 5ZM12 2V6M12 18V22M2 12H6M18 12H22M12 11.2A.8 .8 0 1 0 12 12.8A.8 .8 0 1 0 12 11.2Z'],
  };

  G.__agPrismProjectPartitionsI18n = I18N;
  G.__agPrismProjectPartitionsIcons = ICON_PATHS;
  if (typeof window !== 'undefined') {
    window.__agPrismProjectPartitionsI18n = I18N;
    window.__agPrismProjectPartitionsIcons = ICON_PATHS;
  }
  if (typeof module === 'object' && module.exports) module.exports = I18N;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
