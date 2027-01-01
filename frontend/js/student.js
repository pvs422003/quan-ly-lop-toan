(function initStudentPortal() {
  const {
    DAY_NAMES,
    SCORE_TYPES,
    SCORE_TYPE_LABELS,
    formatScoreNumber,
    buildVersionedImageUrl,
    getAuthToken,
    getStoredUser,
    saveAuthSession,
    clearAuthSession,
    invalidateSwrCache,
    swrFetch,
    renderSkeletonBarsHtml,
    renderSkeletonCardsHtml,
    startAutoSync,
    escapeHtml,
    showToast,
    apiRequest,
    formatVietnamDateTimeDisplay,
    formatVietnamDateDisplay,
    formatFileSize,
    getProgressStepClass,
    openImageLightbox,
    openConfirmDialog,
    bindGlobalModals,
    triggerMaterialDownload,
    triggerMaterialInlineView
  } = window.AppCommon;

  const { compressImageFile } = window.ImageCompressor;

  const state = {
    user: null,
    activeMainTab: 'progress',
    overview: null,
    scores: [],
    selectedScoreId: null,
    expandedCycleIds: new Set(),
    cycleSessionsMap: new Map(),
    hwSubTab: 'pending',
    homeworks: [],
    expandedHwIds: new Set(),
    hwDetailsMap: new Map(),
    hwImageShowOriginal: new Set(),
    materials: [],
    expandedMaterialIds: new Set(),
    materialDetailsMap: new Map(),
    materialSearchTimer: null,
    activeHwTarget: null,
    stagedFiles: [],
    autoSync: null
  };

  function setupTabs() {
    const tabBtns = document.querySelectorAll('.nav-tab');
    const panels = document.querySelectorAll('.tab-panel');

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        state.activeMainTab = target;
        tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
        panels.forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${target}`));
        window.scrollTo(0, 0);

        if (target === 'progress') {
          loadOverview({ background: Boolean(state.overview) });
        } else if (target === 'scores') {
          loadStudentScores({ background: state.scores.length > 0 });
        } else if (target === 'homework') {
          loadStudentHomeworks({ background: state.homeworks.length > 0 });
        } else if (target === 'materials') {
          loadStudentMaterials({ background: state.materials.length > 0 });
        }
      });
    });
  }

  // =========================================================================
  // 1. MUC BUOI HOC (LICH HOC TREN CUNG + X/12 BUOI)
  // =========================================================================
  function renderSessionItemHtml(sess) {
    const timeStr = formatVietnamDateTimeDisplay(sess.attended_at);
    const slotText = sess.schedule_slot ? ` (${escapeHtml(sess.schedule_slot)})` : '';
    const typeBadge =
      sess.session_type === 'extra'
        ? '<span class="badge badge-grade">Tăng cường</span>'
        : sess.session_type === 'makeup'
          ? '<span class="badge badge-warning">Dạy bù</span>'
          : '';
    const noteHtml = sess.note
      ? `<p class="card-meta"><strong>Ghi chú:</strong> ${escapeHtml(sess.note)}</p>`
      : '';
    const imageHtml = sess.image_url
      ? `<div class="thumb-grid">
           <div class="thumb-box">
             <button type="button" class="thumb-img-btn js-zoom-img" data-url="${escapeHtml(sess.image_url)}" data-caption="Ảnh điểm danh lúc ${escapeHtml(timeStr)}">
               <img class="thumb-img" src="${escapeHtml(sess.image_url)}" alt="Ảnh minh chứng điểm danh" loading="lazy" decoding="async">
             </button>
           </div>
         </div>`
      : '<p class="card-meta">Chưa đính kèm ảnh minh chứng.</p>';

    return `
      <div class="card">
        <div class="card-header-row">
          <strong>Ngày giờ học: ${escapeHtml(timeStr)} (UTC+7)${slotText}</strong>
          <div class="btn-group">
            <span class="badge badge-success">Đã điểm danh</span>
            ${typeBadge}
          </div>
        </div>
        ${noteHtml}
        ${imageHtml}
      </div>
    `;
  }

  function renderOverviewSkeleton() {
    document.getElementById('studentSchedulesContainer').innerHTML = renderSkeletonCardsHtml(1);
    document.getElementById('studentCycleSummaryCard').innerHTML = renderSkeletonCardsHtml(1);
    document.getElementById('studentCurrentSessionsList').innerHTML = renderSkeletonCardsHtml(2);
    document.getElementById('studentHistoryCyclesList').innerHTML = renderSkeletonBarsHtml(2);
  }

  function renderOverview() {
    const data = state.overview;
    if (!data) return;

    const st = data.student;
    const count = Number(data.current_sessions_count || 0);
    const isDue = count >= 12;
    const stepClass = getProgressStepClass(count);

    const headerInfo = document.getElementById('studentHeaderInfo');
    if (headerInfo) {
      headerInfo.textContent = `${st.full_name} - Lớp ${st.grade}${st.school ? ' (' + st.school + ')' : ''}`;
    }

    const matGradeNote = document.getElementById('studentMaterialGradeNote');
    if (matGradeNote) {
      matGradeNote.textContent = `Danh sách tài liệu học tập dành riêng cho Lớp ${st.grade}`;
    }

    const schEl = document.getElementById('studentSchedulesContainer');
    if (!data.schedules || data.schedules.length === 0) {
      schEl.innerHTML = '<div class="empty-state">Giáo viên chưa cập nhật lịch học cố định hàng tuần.</div>';
    } else {
      schEl.innerHTML = `
        <ul class="info-list">
          ${data.schedules
            .map(
              (s) =>
                `<li><strong>${escapeHtml(DAY_NAMES[s.day_of_week] || '')}:</strong> ${escapeHtml(s.start_time)} - ${escapeHtml(s.end_time)}</li>`
            )
            .join('')}
        </ul>
      `;
    }

    const summaryCard = document.getElementById('studentCycleSummaryCard');
    summaryCard.className = isDue ? 'card card-due' : 'card card-hero';
    summaryCard.innerHTML = `
      <div class="card-header-row">
        <div>
          <h3 class="card-title">Chu kỳ học hiện tại (Chu kỳ số ${st.current_cycle_number})</h3>
          <p class="card-meta">Tiến độ tích lũy theo chu kỳ 12 buổi học</p>
        </div>
        <span class="badge ${isDue ? 'badge-danger' : 'badge-grade'}">${count}/12 buổi</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${isDue ? 'due' : ''} ${stepClass}"></div>
      </div>
      <p class="card-meta">
        ${
          isDue
            ? 'Bạn đã hoàn thành đủ (hoặc vượt) 12 buổi của chu kỳ này. Vui lòng nhắc phụ huynh hoàn tất học phí với giáo viên.'
            : `Còn ${Math.max(0, 12 - count)} buổi nữa sẽ hoàn thành chu kỳ 12 buổi hiện tại.`
        }
      </p>
    `;

    const curListEl = document.getElementById('studentCurrentSessionsList');
    if (!data.current_sessions || data.current_sessions.length === 0) {
      curListEl.innerHTML = '<div class="empty-state">Chưa có buổi học nào trong chu kỳ hiện tại.</div>';
    } else {
      curListEl.innerHTML = data.current_sessions.map(renderSessionItemHtml).join('');
    }

    const histEl = document.getElementById('studentHistoryCyclesList');
    if (!data.history_cycles || data.history_cycles.length === 0) {
      histEl.innerHTML = '<div class="empty-state">Chưa có lịch sử chu kỳ cũ.</div>';
    } else {
      histEl.innerHTML = data.history_cycles
        .map((cyc) => {
          const isOpen = state.expandedCycleIds.has(Number(cyc.id));
          const cachedSessions = state.cycleSessionsMap.get(Number(cyc.id));
          const sessionsHtml = isOpen
            ? cachedSessions
              ? cachedSessions.length > 0
                ? cachedSessions.map(renderSessionItemHtml).join('')
                : '<p class="card-meta">Không có dữ liệu buổi học.</p>'
              : renderSkeletonCardsHtml(1)
            : '';

          return `
            <div class="card">
              <div class="card-header-row">
                <div>
                  <h4 class="card-title">Chu kỳ ${cyc.cycle_number} (${cyc.sessions_count} buổi)</h4>
                  <p class="card-meta">Ngày chốt chu kỳ: ${escapeHtml(formatVietnamDateTimeDisplay(cyc.closed_at))} (UTC+7)</p>
                  ${cyc.note ? `<p class="card-meta">Ghi chú: ${escapeHtml(cyc.note)}</p>` : ''}
                </div>
                <span class="badge badge-neutral">Đã hoàn thành</span>
              </div>
              <button type="button" class="btn btn-secondary js-toggle-cycle-detail" data-cycle-id="${cyc.id}">
                ${isOpen ? 'Thu gọn chi tiết buổi học' : `Xem chi tiết ${cyc.sessions_count} buổi học`}
              </button>
              <div id="student-cycle-detail-${cyc.id}" class="${isOpen ? '' : 'hidden'}">
                <hr class="divider">
                <div id="student-cycle-body-${cyc.id}">${sessionsHtml}</div>
              </div>
            </div>
          `;
        })
        .join('');
    }
  }

  async function loadOverview({ background = false } = {}) {
    try {
      await swrFetch({
        cacheKey: 'student_overview',
        endpoint: '/student/overview',
        background,
        onFirstLoadSkeleton: renderOverviewSkeleton,
        onData: (data) => {
          state.overview = data;
          renderOverview();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  async function toggleArchiveCycleDetail(cycleId) {
    const id = Number(cycleId);
    const detailWrap = document.getElementById(`student-cycle-detail-${id}`);
    const bodyEl = document.getElementById(`student-cycle-body-${id}`);
    const btnEl = document.querySelector(`.js-toggle-cycle-detail[data-cycle-id="${id}"]`);
    if (!detailWrap || !bodyEl) return;

    if (state.expandedCycleIds.has(id)) {
      state.expandedCycleIds.delete(id);
      detailWrap.classList.add('hidden');
      if (btnEl) {
        const cyc = ((state.overview && state.overview.history_cycles) || []).find((c) => Number(c.id) === id);
        btnEl.textContent = `Xem chi tiết ${cyc ? cyc.sessions_count : ''} buổi học`;
      }
      return;
    }

    state.expandedCycleIds.add(id);
    detailWrap.classList.remove('hidden');
    if (btnEl) btnEl.textContent = 'Thu gọn chi tiết buổi học';

    try {
      await swrFetch({
        cacheKey: `student_cycle_${id}`,
        endpoint: `/student/cycles/${id}/sessions`,
        onFirstLoadSkeleton: () => {
          bodyEl.innerHTML = renderSkeletonCardsHtml(1);
        },
        onData: (data) => {
          const sessions = data.sessions || [];
          state.cycleSessionsMap.set(id, sessions);
          if (!state.expandedCycleIds.has(id)) return;
          bodyEl.innerHTML =
            sessions.length > 0
              ? sessions.map(renderSessionItemHtml).join('')
              : '<p class="card-meta">Không có dữ liệu buổi học.</p>';
        }
      });
    } catch (err) {
      bodyEl.innerHTML = `<p class="card-meta">${escapeHtml(err.message)}</p>`;
    }
  }

  // =========================================================================
  // 2. BANG DIEM 5 COT (KTTX | KTGK1 | KTGK2 | KTCK1 | KTCK2)
  // =========================================================================
  function renderStudentScoreDetailBox() {
    const detailBox = document.getElementById('studentScoreDetailBox');
    if (!detailBox) return;

    if (!state.selectedScoreId) {
      detailBox.classList.add('hidden');
      detailBox.innerHTML = '';
      return;
    }

    const item = state.scores.find((s) => Number(s.id) === Number(state.selectedScoreId));
    if (!item) {
      state.selectedScoreId = null;
      detailBox.classList.add('hidden');
      detailBox.innerHTML = '';
      return;
    }

    const typeLabel = SCORE_TYPE_LABELS[item.score_type] || item.score_type;
    const dateText = item.exam_date ? formatVietnamDateDisplay(item.exam_date) : 'Chưa ghi ngày';
    const noteText = item.note ? escapeHtml(item.note) : 'Không có ghi chú';

    detailBox.classList.remove('hidden');
    detailBox.innerHTML = `
      <div><strong>${escapeHtml(typeLabel)} (${escapeHtml(item.score_type)}):</strong> ${escapeHtml(formatScoreNumber(item.score))} điểm</div>
      <div class="card-meta"><strong>Ngày kiểm tra:</strong> ${escapeHtml(dateText)}</div>
      <div class="card-meta"><strong>Ghi chú:</strong> ${noteText}</div>
    `;
  }

  function renderStudentScoresTable() {
    const container = document.getElementById('studentMockScoresContainer');
    if (!container) return;

    const grouped = {
      KTTX: [],
      KTGK1: [],
      KTGK2: [],
      KTCK1: [],
      KTCK2: []
    };

    // Sap xep tu cu den moi (exam_date tang dan, sau do id tang dan)
    const sorted = [...(state.scores || [])].sort((a, b) => {
      const da = String(a.exam_date || '');
      const db = String(b.exam_date || '');
      if (da !== db) return da.localeCompare(db);
      return Number(a.id) - Number(b.id);
    });

    for (const sc of sorted) {
      if (grouped[sc.score_type]) {
        grouped[sc.score_type].push(sc);
      }
    }

    const headersHtml = SCORE_TYPES.map((t) => `<th scope="col">${escapeHtml(t.code)}</th>`).join('');
    const cellsHtml = SCORE_TYPES.map((t) => {
      const list = grouped[t.code] || [];
      if (list.length === 0) {
        return '<td><span class="score-empty-dash">-</span></td>';
      }
      const chips = list
        .map((sc) => {
          const isActive = Number(state.selectedScoreId) === Number(sc.id);
          return `
            <button
              type="button"
              class="score-chip-btn js-student-score-chip${isActive ? ' active' : ''}"
              data-score-id="${sc.id}"
            >${escapeHtml(formatScoreNumber(sc.score))}</button>
          `;
        })
        .join('');
      return `<td><div class="score-cell-stack">${chips}</div></td>`;
    }).join('');

    container.innerHTML = `
      <div class="score-table-wrap">
        <table class="score-table" aria-label="Bảng điểm 5 cột">
          <thead>
            <tr>${headersHtml}</tr>
          </thead>
          <tbody>
            <tr>${cellsHtml}</tr>
          </tbody>
        </table>
      </div>
    `;

    renderStudentScoreDetailBox();
  }

  async function loadStudentScores({ background = false } = {}) {
    try {
      await swrFetch({
        cacheKey: 'student_scores_5col',
        endpoint: '/student/scores',
        background,
        onFirstLoadSkeleton: () => {
          document.getElementById('studentMockScoresContainer').innerHTML = renderSkeletonCardsHtml(1);
        },
        onData: (data) => {
          state.scores = (data && data.scores) || [];
          renderStudentScoresTable();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  // =========================================================================
  // 3. GIAO DIEN BTVN: 2 TAB + ACCORDION + XEM ANH DA CHAM / ANH GOC
  // =========================================================================
  function getHwStatusBadge(status) {
    if (status === 'reviewed') {
      return '<span class="badge badge-success">Đã kiểm tra</span>';
    }
    if (status === 'submitted') {
      return '<span class="badge badge-warning">Đã nộp - chờ kiểm tra</span>';
    }
    return '<span class="badge badge-danger">Chưa nộp</span>';
  }

  function parseDateMs(dtStr) {
    if (!dtStr) return null;
    const clean = String(dtStr).trim().replace(' ', 'T');
    const ms = Date.parse(`${clean}+07:00`);
    return Number.isNaN(ms) ? null : ms;
  }

  function getFilteredAndSortedHomeworks() {
    const all = Array.isArray(state.homeworks) ? state.homeworks : [];

    if (state.hwSubTab === 'pending') {
      const pendingList = all.filter((h) => h.status === 'pending');
      return pendingList.sort((a, b) => {
        const dueA = parseDateMs(a.due_at);
        const dueB = parseDateMs(b.due_at);
        if (dueA === null && dueB === null) return b.target_id - a.target_id;
        if (dueA === null) return 1;
        if (dueB === null) return -1;
        if (dueA !== dueB) return dueA - dueB;
        return b.target_id - a.target_id;
      });
    }

    const doneList = all.filter((h) => h.status === 'submitted' || h.status === 'reviewed');
    return doneList.sort((a, b) => {
      const subA = parseDateMs(a.submitted_at) || parseDateMs(a.reviewed_at) || 0;
      const subB = parseDateMs(b.submitted_at) || parseDateMs(b.reviewed_at) || 0;
      if (subB !== subA) return subB - subA;
      return b.target_id - a.target_id;
    });
  }

  function updateHwSubTabButtons() {
    const all = Array.isArray(state.homeworks) ? state.homeworks : [];
    const pendingCount = all.filter((h) => h.status === 'pending').length;
    const doneCount = all.filter((h) => h.status === 'submitted' || h.status === 'reviewed').length;

    const pendingBtn = document.getElementById('hwFilterPendingBtn');
    const doneBtn = document.getElementById('hwFilterDoneBtn');

    if (pendingBtn) {
      pendingBtn.classList.toggle('active', state.hwSubTab === 'pending');
      pendingBtn.textContent = `BT chưa làm (${pendingCount})`;
    }
    if (doneBtn) {
      doneBtn.classList.toggle('active', state.hwSubTab === 'done');
      doneBtn.textContent = `Đã làm (${doneCount})`;
    }
  }

  function renderStudentSubmittedImageCard(img, idx, hwDetail, canEditSubmission) {
    const imgId = Number(img.id);
    const hasAnnotated = Boolean(img.annotated_image_url);
    const showOriginal = hasAnnotated && state.hwImageShowOriginal.has(imgId);
    const versionStamp = img.updated_at || img.annotated_at || '';

    const activeUrl =
      hasAnnotated && !showOriginal
        ? buildVersionedImageUrl(img.annotated_image_url, versionStamp)
        : img.image_url;

    const modeLabel = hasAnnotated
      ? showOriginal
        ? 'Đang xem: Ảnh gốc'
        : 'Ảnh đã chấm'
      : `Ảnh bài làm ${idx + 1}`;

    const captionText = `${hwDetail.title} - Ảnh ${idx + 1} (${hasAnnotated && !showOriginal ? 'Đã chấm' : 'Ảnh gốc'})`;

    return `
      <div class="sub-image-card${hasAnnotated ? ' is-annotated' : ''}">
        <button
          type="button"
          class="sub-image-preview-btn js-zoom-img"
          data-url="${escapeHtml(activeUrl)}"
          data-caption="${escapeHtml(captionText)}"
        >
          <img
            class="sub-image-preview-el"
            src="${escapeHtml(activeUrl)}"
            alt="${escapeHtml(captionText)}"
            loading="lazy"
            decoding="async"
          >
        </button>
        <div class="sub-image-meta">
          <span class="badge ${hasAnnotated && !showOriginal ? 'badge-success' : 'badge-neutral'}">${escapeHtml(modeLabel)}</span>
          ${
            hasAnnotated
              ? `<button
                   type="button"
                   class="btn btn-secondary sub-image-btn js-toggle-student-img-version"
                   data-target-id="${hwDetail.target_id}"
                   data-image-id="${imgId}"
                 >${showOriginal ? 'Xem ảnh đã chấm' : 'Xem ảnh gốc'}</button>`
              : ''
          }
          ${
            canEditSubmission
              ? `<button
                   type="button"
                   class="btn btn-danger-outline sub-image-btn js-delete-submitted-img"
                   data-target-id="${hwDetail.target_id}"
                   data-image-id="${imgId}"
                 >Xóa ảnh</button>`
              : ''
          }
        </div>
      </div>
    `;
  }

  function buildHomeworkDetailBodyHtml(hwDetail) {
    const canEditSubmission = hwDetail.status !== 'reviewed';

    const problemAttachments =
      Array.isArray(hwDetail.attachments) && hwDetail.attachments.length > 0
        ? hwDetail.attachments
        : hwDetail.attachment_url
          ? [{ id: 0, image_url: hwDetail.attachment_url }]
          : [];

    const problemImgHtml =
      problemAttachments.length > 0
        ? `<div class="form-group">
             <span class="form-label">Ảnh đề bài đính kèm (${problemAttachments.length} ảnh - bấm để phóng to):</span>
             <div class="thumb-grid">
               ${problemAttachments
                 .map(
                   (att, idx) => `
                     <div class="thumb-box">
                       <button
                         type="button"
                         class="thumb-img-btn js-zoom-img"
                         data-url="${escapeHtml(att.image_url)}"
                         data-caption="Đề bài: ${escapeHtml(hwDetail.title)} (${idx + 1}/${problemAttachments.length})"
                       >
                         <img class="thumb-img" src="${escapeHtml(att.image_url)}" alt="Ảnh đề bài ${idx + 1}" loading="lazy" decoding="async">
                       </button>
                     </div>
                   `
                 )
                 .join('')}
             </div>
           </div>`
        : '';

    const submittedImgsHtml =
      hwDetail.images && hwDetail.images.length > 0
        ? `<div class="form-group">
             <span class="form-label">Bài làm của bạn (${hwDetail.images.length} ảnh - bấm vào ảnh để phóng to toàn màn hình):</span>
             <div class="sub-image-grid">
               ${hwDetail.images
                 .map((img, idx) => renderStudentSubmittedImageCard(img, idx, hwDetail, canEditSubmission))
                 .join('')}
             </div>
           </div>`
        : '';

    const commentHtml = hwDetail.teacher_comment
      ? `<div class="comment-box">
           <strong>Nhận xét của giáo viên:</strong><br>
           ${escapeHtml(hwDetail.teacher_comment).replace(/\n/g, '<br>')}
           ${
             hwDetail.reviewed_at
               ? `<div class="form-hint">Chấm lúc: ${escapeHtml(formatVietnamDateTimeDisplay(hwDetail.reviewed_at))} (UTC+7)</div>`
               : ''
           }
         </div>`
      : '';

    const actionBtnHtml = canEditSubmission
      ? `<div class="btn-group">
           <button type="button" class="btn btn-primary js-open-submit-hw" data-target-id="${hwDetail.target_id}">
             ${hwDetail.images && hwDetail.images.length > 0 ? 'Bổ sung / Nộp lại ảnh bài làm' : 'Chụp / Nộp ảnh bài làm'}
           </button>
         </div>`
      : '<p class="form-hint">Bài làm đã được giáo viên kiểm tra và khóa nộp lại.</p>';

    return `
      <div class="card-header-row">
        <div>
          <p class="card-meta"><strong>Hạn nộp:</strong> ${
            hwDetail.due_at ? escapeHtml(formatVietnamDateTimeDisplay(hwDetail.due_at)) + ' (UTC+7)' : 'Không giới hạn'
          }</p>
          ${
            hwDetail.submitted_at
              ? `<p class="card-meta"><strong>Thời gian nộp:</strong> ${escapeHtml(formatVietnamDateTimeDisplay(hwDetail.submitted_at))} (UTC+7)</p>`
              : ''
          }
        </div>
        ${getHwStatusBadge(hwDetail.status)}
      </div>
      <div class="form-group">
        <span class="form-label">Nội dung yêu cầu:</span>
        <p class="card-meta">${escapeHtml(hwDetail.description || '').replace(/\n/g, '<br>')}</p>
      </div>
      ${problemImgHtml}
      ${submittedImgsHtml}
      ${commentHtml}
      <hr class="divider">
      ${actionBtnHtml}
    `;
  }

  function makeHwVersionStamp(hw) {
    return `${hw.status}|${hw.submitted_at || ''}|${hw.reviewed_at || ''}|${hw.updated_at || ''}|${
      hw.last_image_updated_at || ''
    }|${hw.title || ''}|${hw.due_at || ''}`;
  }

  function reconcileHomeworkAccordionList() {
    updateHwSubTabButtons();
    const container = document.getElementById('studentHomeworkList');
    const list = getFilteredAndSortedHomeworks();

    if (list.length === 0) {
      const emptyMsg =
        state.hwSubTab === 'pending'
          ? 'Bạn không còn bài tập nào chưa làm.'
          : 'Chưa có bài tập nào trong mục đã làm.';
      container.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
      return;
    }

    if (container.querySelector('.empty-state, .skeleton-stack')) {
      container.innerHTML = '';
    }

    const existingMap = new Map();
    container.querySelectorAll('.accordion-item[data-hw-target-id]').forEach((el) => {
      existingMap.set(Number(el.dataset.hwTargetId), el);
    });

    const desiredIds = new Set(list.map((h) => Number(h.target_id)));
    for (const [id, el] of existingMap.entries()) {
      if (!desiredIds.has(id)) {
        el.remove();
        existingMap.delete(id);
      }
    }

    list.forEach((hw, idx) => {
      const id = Number(hw.target_id);
      const isOpen = state.expandedHwIds.has(id);
      const stamp = makeHwVersionStamp(hw);
      let itemEl = existingMap.get(id);

      if (!itemEl) {
        itemEl = document.createElement('div');
        itemEl.className = `accordion-item${isOpen ? ' is-open' : ''}`;
        itemEl.dataset.hwTargetId = String(id);
        itemEl.dataset.stamp = stamp;
        itemEl.innerHTML = `
          <button type="button" class="accordion-header js-toggle-hw-accordion" data-target-id="${id}" aria-expanded="${isOpen ? 'true' : 'false'}">
            <span class="accordion-title-text">${escapeHtml(hw.title)}</span>
            <span class="accordion-toggle-text">${isOpen ? 'Thu gọn' : 'Chi tiết'}</span>
          </button>
          <div id="hw-acc-body-${id}" class="accordion-body${isOpen ? '' : ' hidden'}"></div>
        `;
        if (isOpen) {
          const cachedDetail = state.hwDetailsMap.get(id);
          const bodyEl = itemEl.querySelector(`#hw-acc-body-${id}`);
          if (cachedDetail) {
            bodyEl.innerHTML = buildHomeworkDetailBodyHtml(cachedDetail);
          } else {
            fetchAndRenderHomeworkDetail(id, false);
          }
        }
      } else {
        const prevStamp = itemEl.dataset.stamp;
        itemEl.classList.toggle('is-open', isOpen);
        const headerBtn = itemEl.querySelector('.accordion-header');
        const titleEl = itemEl.querySelector('.accordion-title-text');
        const toggleEl = itemEl.querySelector('.accordion-toggle-text');
        const bodyEl = itemEl.querySelector(`#hw-acc-body-${id}`);

        if (headerBtn) headerBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        if (titleEl && titleEl.textContent !== hw.title) titleEl.textContent = hw.title;
        if (toggleEl) toggleEl.textContent = isOpen ? 'Thu gọn' : 'Chi tiết';
        if (bodyEl) bodyEl.classList.toggle('hidden', !isOpen);

        if (prevStamp !== stamp) {
          itemEl.dataset.stamp = stamp;
          invalidateSwrCache(`student_hw_detail_${id}`);
          if (isOpen) {
            fetchAndRenderHomeworkDetail(id, true);
          } else {
            state.hwDetailsMap.delete(id);
          }
        }
      }

      const currentChildAtIdx = container.children[idx];
      if (currentChildAtIdx !== itemEl) {
        container.insertBefore(itemEl, currentChildAtIdx || null);
      }
    });
  }

  async function fetchAndRenderHomeworkDetail(targetId, backgroundRefresh = false) {
    const id = Number(targetId);
    const bodyEl = document.getElementById(`hw-acc-body-${id}`);
    if (!bodyEl) return;

    try {
      await swrFetch({
        cacheKey: `student_hw_detail_${id}`,
        endpoint: `/student/homeworks/${id}`,
        background: backgroundRefresh,
        onFirstLoadSkeleton: () => {
          bodyEl.innerHTML = renderSkeletonCardsHtml(1);
        },
        onData: (data) => {
          if (!data || !data.homework) return;
          state.hwDetailsMap.set(id, data.homework);
          const currentBody = document.getElementById(`hw-acc-body-${id}`);
          if (currentBody && state.expandedHwIds.has(id)) {
            currentBody.innerHTML = buildHomeworkDetailBodyHtml(data.homework);
          }
        }
      });
    } catch (err) {
      if (!backgroundRefresh && bodyEl) {
        bodyEl.innerHTML = `<p class="card-meta">${escapeHtml(err.message)}</p>`;
      }
    }
  }

  function toggleHomeworkAccordion(targetId) {
    const id = Number(targetId);
    const itemEl = document.querySelector(`.accordion-item[data-hw-target-id="${id}"]`);
    const bodyEl = document.getElementById(`hw-acc-body-${id}`);
    if (!itemEl || !bodyEl) return;

    if (state.expandedHwIds.has(id)) {
      state.expandedHwIds.delete(id);
      itemEl.classList.remove('is-open');
      bodyEl.classList.add('hidden');
      const headerBtn = itemEl.querySelector('.accordion-header');
      const toggleEl = itemEl.querySelector('.accordion-toggle-text');
      if (headerBtn) headerBtn.setAttribute('aria-expanded', 'false');
      if (toggleEl) toggleEl.textContent = 'Chi tiết';
      return;
    }

    state.expandedHwIds.add(id);
    itemEl.classList.add('is-open');
    bodyEl.classList.remove('hidden');
    const headerBtn = itemEl.querySelector('.accordion-header');
    const toggleEl = itemEl.querySelector('.accordion-toggle-text');
    if (headerBtn) headerBtn.setAttribute('aria-expanded', 'true');
    if (toggleEl) toggleEl.textContent = 'Thu gọn';

    const cachedDetail = state.hwDetailsMap.get(id);
    if (cachedDetail) {
      bodyEl.innerHTML = buildHomeworkDetailBodyHtml(cachedDetail);
      fetchAndRenderHomeworkDetail(id, true);
    } else {
      fetchAndRenderHomeworkDetail(id, false);
    }
  }

  async function loadStudentHomeworks({ background = false } = {}) {
    try {
      await swrFetch({
        cacheKey: 'student_homeworks_list',
        endpoint: '/student/homeworks',
        background,
        onFirstLoadSkeleton: () => {
          document.getElementById('studentHomeworkList').innerHTML = renderSkeletonBarsHtml(4);
        },
        onData: (data) => {
          state.homeworks = (data && data.homeworks) || [];
          reconcileHomeworkAccordionList();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  // Modal Nop anh BTVN
  function clearStagedFiles() {
    for (const item of state.stagedFiles) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    state.stagedFiles = [];
  }

  function renderStagedHomeworkPreviews() {
    const countEl = document.getElementById('stagedImagesCount');
    const gridEl = document.getElementById('stagedHomeworkPreviewGrid');
    countEl.textContent = String(state.stagedFiles.length);

    if (state.stagedFiles.length === 0) {
      gridEl.innerHTML = '';
      return;
    }

    gridEl.innerHTML = state.stagedFiles
      .map(
        (item, index) => `
          <div class="thumb-box">
            <button type="button" class="thumb-img-btn js-zoom-img" data-url="${escapeHtml(item.previewUrl)}" data-caption="Ảnh chuẩn bị nộp ${index + 1} (${formatFileSize(item.file.size)})">
              <img class="thumb-img" src="${escapeHtml(item.previewUrl)}" alt="Ảnh chuẩn bị nộp" loading="lazy">
            </button>
            <button type="button" class="thumb-delete-btn js-remove-staged-img" data-index="${index}">
              Bỏ chọn (${formatFileSize(item.file.size)})
            </button>
          </div>
        `
      )
      .join('');
  }

  function openSubmitHomeworkModal(targetId) {
    const id = Number(targetId);
    const detail = state.hwDetailsMap.get(id) || state.homeworks.find((x) => Number(x.target_id) === id);
    if (!detail) return;

    state.activeHwTarget = detail;
    clearStagedFiles();
    renderStagedHomeworkPreviews();

    document.getElementById('submitHwModalTitle').textContent = `Nộp bài: ${detail.title}`;
    document.getElementById('submitHwModalDesc').textContent = `Hạn nộp: ${formatVietnamDateTimeDisplay(detail.due_at)} (UTC+7)`;

    const modeGroup = document.getElementById('hwModeGroup');
    const modeSelect = document.getElementById('hwSubmitModeSelect');
    const hasExistingImages = Boolean(detail.images && detail.images.length > 0);
    if (hasExistingImages) {
      modeGroup.classList.remove('hidden');
      modeSelect.value = 'append';
    } else {
      modeGroup.classList.add('hidden');
      modeSelect.value = 'append';
    }

    document.getElementById('submitHomeworkModal').classList.remove('hidden');
  }

  function closeSubmitHomeworkModal() {
    clearStagedFiles();
    state.activeHwTarget = null;
    document.getElementById('submitHomeworkModal').classList.add('hidden');
  }

  async function handleIncomingHwFiles(fileList) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    if (state.stagedFiles.length + files.length > 10) {
      showToast('Mỗi lần chỉ gửi tối đa 10 ảnh bài làm.', 'error');
      return;
    }

    showToast('Đang nén tối ưu ảnh bài làm để tải nhanh...', 'info');
    for (const rawFile of files) {
      try {
        const compressed = await compressImageFile(rawFile, { maxSide: 1280, quality: 0.78 });
        const previewUrl = URL.createObjectURL(compressed);
        state.stagedFiles.push({ file: compressed, previewUrl });
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
    renderStagedHomeworkPreviews();
  }

  async function submitStagedHomework() {
    if (!state.activeHwTarget) return;
    if (state.stagedFiles.length === 0) {
      showToast('Vui lòng chụp hoặc chọn ít nhất 1 ảnh bài làm.', 'error');
      return;
    }

    const targetId = Number(state.activeHwTarget.target_id);
    const confirmBtn = document.getElementById('confirmSubmitHwBtn');
    const mode = document.getElementById('hwSubmitModeSelect').value;

    const formData = new FormData();
    formData.append('mode', mode);
    for (const item of state.stagedFiles) {
      formData.append('images', item.file);
    }

    try {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Đang tải ảnh bài làm lên...';

      const res = await apiRequest(`/student/homeworks/${targetId}/submit`, {
        method: 'POST',
        body: formData
      });

      showToast(res.message || 'Nộp bài tập thành công.', 'success');
      closeSubmitHomeworkModal();

      invalidateSwrCache('student_homeworks_list');
      invalidateSwrCache(`student_hw_detail_${targetId}`);
      state.hwDetailsMap.delete(targetId);
      state.hwSubTab = 'done';
      state.expandedHwIds.add(targetId);

      await Promise.all([
        loadStudentHomeworks({ background: true }),
        fetchAndRenderHomeworkDetail(targetId, false)
      ]);
      if (state.autoSync) state.autoSync.refreshBaseline();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Gửi bài làm';
    }
  }

  // =========================================================================
  // 4. KHO TAI LIEU HOC SINH (DUNG KHOI LOP, ACCORDION, KHONG TAI TRUOC ANH)
  // =========================================================================
  function buildMaterialDetailBodyHtml(matDetail) {
    const isImage = matDetail.file_type === 'image' && matDetail.file_url;
    const isPdf = matDetail.file_type === 'pdf';
    const previewHtml = isImage
      ? `<div class="form-group">
           <span class="form-label">Xem trước tài liệu hình ảnh (bấm vào ảnh để phóng to):</span>
           <div class="thumb-grid">
             <div class="thumb-box">
               <button type="button" class="thumb-img-btn js-zoom-img" data-url="${escapeHtml(matDetail.file_url)}" data-caption="${escapeHtml(matDetail.note)}">
                 <img class="thumb-img" src="${escapeHtml(matDetail.file_url)}" alt="${escapeHtml(matDetail.note)}" loading="lazy" decoding="async">
               </button>
             </div>
           </div>
         </div>`
      : '';

    return `
      <p class="card-meta">
        <strong>Ngày đăng:</strong> ${escapeHtml(formatVietnamDateTimeDisplay(matDetail.created_at))} (UTC+7)<br>
        <strong>Định dạng tệp:</strong> ${escapeHtml((matDetail.file_ext || '').toUpperCase())} |
        <strong>Dung lượng:</strong> ${escapeHtml(formatFileSize(matDetail.file_size))}
      </p>
      ${previewHtml}
      <div class="btn-group">
        ${
          isImage
            ? `<button type="button" class="btn btn-secondary js-zoom-img" data-url="${escapeHtml(matDetail.file_url)}" data-caption="${escapeHtml(matDetail.note)}">Phóng to ảnh</button>`
            : ''
        }
        ${
          isPdf
            ? `<button type="button" class="btn btn-secondary js-view-pdf-material" data-id="${matDetail.id}">Xem trực tiếp PDF</button>`
            : ''
        }
        <button type="button" class="btn btn-primary js-download-material" data-id="${matDetail.id}">
          Tải tài liệu về máy (${escapeHtml(matDetail.file_ext)})
        </button>
      </div>
    `;
  }

  function makeMaterialStamp(mat) {
    return `${mat.note || ''}|${mat.updated_at || ''}|${mat.file_size || 0}`;
  }

  function reconcileMaterialsAccordionList() {
    const container = document.getElementById('studentMaterialsList');
    const keyword = document.getElementById('studentMaterialSearchInput').value.trim().toLowerCase();
    const all = Array.isArray(state.materials) ? state.materials : [];
    const list = keyword
      ? all.filter((m) => String(m.note || '').toLowerCase().includes(keyword))
      : all;

    const myGrade = (state.user && state.user.grade) || '';
    if (list.length === 0) {
      container.innerHTML = `<div class="empty-state">${
        keyword
          ? 'Không tìm thấy tài liệu nào khớp từ khóa vừa nhập.'
          : `Chưa có tài liệu nào trong mục Lớp ${myGrade}.`
      }</div>`;
      return;
    }

    if (container.querySelector('.empty-state, .skeleton-stack')) {
      container.innerHTML = '';
    }

    const existingMap = new Map();
    container.querySelectorAll('.accordion-item[data-mat-id]').forEach((el) => {
      existingMap.set(Number(el.dataset.matId), el);
    });

    const desiredIds = new Set(list.map((m) => Number(m.id)));
    for (const [id, el] of existingMap.entries()) {
      if (!desiredIds.has(id)) {
        el.remove();
        existingMap.delete(id);
      }
    }

    list.forEach((mat, idx) => {
      const id = Number(mat.id);
      const isOpen = state.expandedMaterialIds.has(id);
      const stamp = makeMaterialStamp(mat);
      let itemEl = existingMap.get(id);

      if (!itemEl) {
        itemEl = document.createElement('div');
        itemEl.className = `accordion-item${isOpen ? ' is-open' : ''}`;
        itemEl.dataset.matId = String(id);
        itemEl.dataset.stamp = stamp;
        itemEl.innerHTML = `
          <button type="button" class="accordion-header js-toggle-mat-accordion" data-mat-id="${id}" aria-expanded="${isOpen ? 'true' : 'false'}">
            <span class="accordion-title-text">${escapeHtml(mat.note)}</span>
            <span class="accordion-toggle-text">${isOpen ? 'Thu gọn' : 'Chi tiết'}</span>
          </button>
          <div id="mat-acc-body-${id}" class="accordion-body${isOpen ? '' : ' hidden'}"></div>
        `;
        if (isOpen) {
          const cachedDetail = state.materialDetailsMap.get(id);
          const bodyEl = itemEl.querySelector(`#mat-acc-body-${id}`);
          if (cachedDetail) {
            bodyEl.innerHTML = buildMaterialDetailBodyHtml(cachedDetail);
          } else {
            fetchAndRenderMaterialDetail(id, false);
          }
        }
      } else {
        const prevStamp = itemEl.dataset.stamp;
        itemEl.classList.toggle('is-open', isOpen);
        const headerBtn = itemEl.querySelector('.accordion-header');
        const titleEl = itemEl.querySelector('.accordion-title-text');
        const toggleEl = itemEl.querySelector('.accordion-toggle-text');
        const bodyEl = itemEl.querySelector(`#mat-acc-body-${id}`);

        if (headerBtn) headerBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        if (titleEl && titleEl.textContent !== mat.note) titleEl.textContent = mat.note;
        if (toggleEl) toggleEl.textContent = isOpen ? 'Thu gọn' : 'Chi tiết';
        if (bodyEl) bodyEl.classList.toggle('hidden', !isOpen);

        if (prevStamp !== stamp) {
          itemEl.dataset.stamp = stamp;
          invalidateSwrCache(`student_mat_detail_${id}`);
          if (isOpen) {
            fetchAndRenderMaterialDetail(id, true);
          } else {
            state.materialDetailsMap.delete(id);
          }
        }
      }

      const currentChildAtIdx = container.children[idx];
      if (currentChildAtIdx !== itemEl) {
        container.insertBefore(itemEl, currentChildAtIdx || null);
      }
    });
  }

  async function fetchAndRenderMaterialDetail(materialId, backgroundRefresh = false) {
    const id = Number(materialId);
    const bodyEl = document.getElementById(`mat-acc-body-${id}`);
    if (!bodyEl) return;

    try {
      await swrFetch({
        cacheKey: `student_mat_detail_${id}`,
        endpoint: `/materials/${id}`,
        background: backgroundRefresh,
        onFirstLoadSkeleton: () => {
          bodyEl.innerHTML = renderSkeletonCardsHtml(1);
        },
        onData: (data) => {
          if (!data || !data.material) return;
          state.materialDetailsMap.set(id, data.material);
          const currentBody = document.getElementById(`mat-acc-body-${id}`);
          if (currentBody && state.expandedMaterialIds.has(id)) {
            currentBody.innerHTML = buildMaterialDetailBodyHtml(data.material);
          }
        }
      });
    } catch (err) {
      if (!backgroundRefresh && bodyEl) {
        bodyEl.innerHTML = `<p class="card-meta">${escapeHtml(err.message)}</p>`;
      }
    }
  }

  function toggleMaterialAccordion(materialId) {
    const id = Number(materialId);
    const itemEl = document.querySelector(`.accordion-item[data-mat-id="${id}"]`);
    const bodyEl = document.getElementById(`mat-acc-body-${id}`);
    if (!itemEl || !bodyEl) return;

    if (state.expandedMaterialIds.has(id)) {
      state.expandedMaterialIds.delete(id);
      itemEl.classList.remove('is-open');
      bodyEl.classList.add('hidden');
      const headerBtn = itemEl.querySelector('.accordion-header');
      const toggleEl = itemEl.querySelector('.accordion-toggle-text');
      if (headerBtn) headerBtn.setAttribute('aria-expanded', 'false');
      if (toggleEl) toggleEl.textContent = 'Chi tiết';
      return;
    }

    state.expandedMaterialIds.add(id);
    itemEl.classList.add('is-open');
    bodyEl.classList.remove('hidden');
    const headerBtn = itemEl.querySelector('.accordion-header');
    const toggleEl = itemEl.querySelector('.accordion-toggle-text');
    if (headerBtn) headerBtn.setAttribute('aria-expanded', 'true');
    if (toggleEl) toggleEl.textContent = 'Thu gọn';

    const cachedDetail = state.materialDetailsMap.get(id);
    if (cachedDetail) {
      bodyEl.innerHTML = buildMaterialDetailBodyHtml(cachedDetail);
      fetchAndRenderMaterialDetail(id, true);
    } else {
      fetchAndRenderMaterialDetail(id, false);
    }
  }

  async function loadStudentMaterials({ background = false } = {}) {
    try {
      await swrFetch({
        cacheKey: 'student_materials_list',
        endpoint: '/materials',
        background,
        onFirstLoadSkeleton: () => {
          document.getElementById('studentMaterialsList').innerHTML = renderSkeletonBarsHtml(4);
        },
        onData: (data) => {
          state.materials = (data && data.materials) || [];
          reconcileMaterialsAccordionList();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  function bindEvents() {
    document.getElementById('hwFilterPendingBtn').addEventListener('click', () => {
      if (state.hwSubTab === 'pending') return;
      state.hwSubTab = 'pending';
      reconcileHomeworkAccordionList();
    });

    document.getElementById('hwFilterDoneBtn').addEventListener('click', () => {
      if (state.hwSubTab === 'done') return;
      state.hwSubTab = 'done';
      reconcileHomeworkAccordionList();
    });

    document.getElementById('studentMaterialSearchInput').addEventListener('input', () => {
      clearTimeout(state.materialSearchTimer);
      state.materialSearchTimer = setTimeout(() => {
        reconcileMaterialsAccordionList();
      }, 120);
    });

    const camInput = document.getElementById('hwCameraInput');
    const galInput = document.getElementById('hwGalleryInput');

    document.getElementById('hwTakePhotoBtn').addEventListener('click', () => {
      camInput.value = '';
      camInput.click();
    });
    document.getElementById('hwPickGalleryBtn').addEventListener('click', () => {
      galInput.value = '';
      galInput.click();
    });

    camInput.addEventListener('change', (e) => handleIncomingHwFiles(e.target.files));
    galInput.addEventListener('change', (e) => handleIncomingHwFiles(e.target.files));

    document.getElementById('closeSubmitHwModalBtn').addEventListener('click', closeSubmitHomeworkModal);
    document.getElementById('cancelSubmitHwBtn').addEventListener('click', closeSubmitHomeworkModal);
    document.getElementById('confirmSubmitHwBtn').addEventListener('click', submitStagedHomework);

    document.body.addEventListener('click', async (e) => {
      const zoomBtn = e.target.closest('.js-zoom-img');
      if (zoomBtn) {
        openImageLightbox(zoomBtn.dataset.url, zoomBtn.dataset.caption || 'Xem ảnh');
        return;
      }

      const scoreChipBtn = e.target.closest('.js-student-score-chip');
      if (scoreChipBtn) {
        const clickedId = Number(scoreChipBtn.dataset.scoreId);
        state.selectedScoreId = state.selectedScoreId === clickedId ? null : clickedId;
        renderStudentScoresTable();
        return;
      }

      const toggleImgVerBtn = e.target.closest('.js-toggle-student-img-version');
      if (toggleImgVerBtn) {
        const imgId = Number(toggleImgVerBtn.dataset.imageId);
        const targetId = Number(toggleImgVerBtn.dataset.targetId);
        if (state.hwImageShowOriginal.has(imgId)) {
          state.hwImageShowOriginal.delete(imgId);
        } else {
          state.hwImageShowOriginal.add(imgId);
        }
        const detail = state.hwDetailsMap.get(targetId);
        const bodyEl = document.getElementById(`hw-acc-body-${targetId}`);
        if (detail && bodyEl && state.expandedHwIds.has(targetId)) {
          bodyEl.innerHTML = buildHomeworkDetailBodyHtml(detail);
        }
        return;
      }

      const hwAccBtn = e.target.closest('.js-toggle-hw-accordion');
      if (hwAccBtn) {
        toggleHomeworkAccordion(hwAccBtn.dataset.targetId);
        return;
      }

      const matAccBtn = e.target.closest('.js-toggle-mat-accordion');
      if (matAccBtn) {
        toggleMaterialAccordion(matAccBtn.dataset.matId);
        return;
      }

      const toggleCycleBtn = e.target.closest('.js-toggle-cycle-detail');
      if (toggleCycleBtn) {
        await toggleArchiveCycleDetail(toggleCycleBtn.dataset.cycleId);
        return;
      }

      const openSubmitBtn = e.target.closest('.js-open-submit-hw');
      if (openSubmitBtn) {
        openSubmitHomeworkModal(openSubmitBtn.dataset.targetId);
        return;
      }

      const removeStagedBtn = e.target.closest('.js-remove-staged-img');
      if (removeStagedBtn) {
        const idx = Number(removeStagedBtn.dataset.index);
        if (state.stagedFiles[idx]) {
          URL.revokeObjectURL(state.stagedFiles[idx].previewUrl);
          state.stagedFiles.splice(idx, 1);
          renderStagedHomeworkPreviews();
        }
        return;
      }

      const delSubmittedImgBtn = e.target.closest('.js-delete-submitted-img');
      if (delSubmittedImgBtn) {
        const targetId = Number(delSubmittedImgBtn.dataset.targetId);
        const imageId = Number(delSubmittedImgBtn.dataset.imageId);
        openConfirmDialog({
          title: 'Xóa ảnh bài làm',
          message: 'Bạn có chắc muốn xóa ảnh này khỏi bài đã nộp?',
          confirmText: 'Xóa ảnh',
          danger: true,
          onConfirm: async () => {
            try {
              const res = await apiRequest(`/student/homeworks/${targetId}/images/${imageId}`, {
                method: 'DELETE'
              });
              showToast(res.message, 'success');
              state.hwImageShowOriginal.delete(imageId);
              invalidateSwrCache('student_homeworks_list');
              invalidateSwrCache(`student_hw_detail_${targetId}`);
              state.hwDetailsMap.delete(targetId);

              await Promise.all([
                loadStudentHomeworks({ background: true }),
                state.expandedHwIds.has(targetId) ? fetchAndRenderHomeworkDetail(targetId, false) : Promise.resolve()
              ]);
              if (state.autoSync) state.autoSync.refreshBaseline();
            } catch (err) {
              showToast(err.message, 'error');
            }
          }
        });
        return;
      }

      const viewPdfBtn = e.target.closest('.js-view-pdf-material');
      if (viewPdfBtn) {
        await triggerMaterialInlineView(viewPdfBtn.dataset.id, viewPdfBtn);
        return;
      }

      const dlBtn = e.target.closest('.js-download-material');
      if (dlBtn) {
        await triggerMaterialDownload(dlBtn.dataset.id, dlBtn);
      }
    });
  }

  async function bootstrap() {
    const token = getAuthToken();
    if (!token) {
      window.location.href = 'index.html';
      return;
    }

    const storedUser = getStoredUser();
    if (storedUser && storedUser.role === 'student') {
      state.user = storedUser;
    }

    bindGlobalModals();
    setupTabs();
    bindEvents();

    try {
      const [me] = await Promise.all([
        apiRequest('/auth/me'),
        loadOverview({ background: false }),
        loadStudentScores({ background: true }),
        loadStudentHomeworks({ background: true }),
        loadStudentMaterials({ background: true })
      ]);

      if (!me.user || me.user.role !== 'student') {
        if (me.user && me.user.role === 'admin') {
          window.location.href = 'admin.html';
          return;
        }
        clearAuthSession();
        window.location.href = 'index.html';
        return;
      }

      state.user = me.user;
      saveAuthSession(token, me.user);

      state.autoSync = startAutoSync({
        intervalMs: 12000,
        onScopesChanged: async (changedScopes) => {
          const tasks = [];
          if (changedScopes.includes('overview')) {
            invalidateSwrCache('student_overview');
            tasks.push(loadOverview({ background: true }));
          }
          if (changedScopes.includes('scores')) {
            invalidateSwrCache('student_scores_5col');
            tasks.push(loadStudentScores({ background: true }));
          }
          if (changedScopes.includes('homeworks')) {
            invalidateSwrCache('student_homeworks_list');
            tasks.push(loadStudentHomeworks({ background: true }));
          }
          if (changedScopes.includes('materials')) {
            invalidateSwrCache('student_materials_list');
            tasks.push(loadStudentMaterials({ background: true }));
          }
          if (tasks.length > 0) {
            await Promise.all(tasks);
          }
        }
      });
    } catch (_) {
      clearAuthSession();
      window.location.href = 'index.html';
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
