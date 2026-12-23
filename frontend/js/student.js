(function initStudentPortal() {
  const {
    DAY_NAMES,
    getAuthToken,
    clearAuthSession,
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
    triggerMaterialDownload
  } = window.AppCommon;

  const { compressImageFile } = window.ImageCompressor;

  const state = {
    user: null,
    overview: null,
    homeworks: [],
    selectedMaterialGrade: null,
    allowCrossGradeMaterials: false,
    activeHwTarget: null,
    stagedFiles: [] // [{ file, previewUrl }]
  };

  function setupTabs() {
    const tabBtns = document.querySelectorAll('.nav-tab');
    const panels = document.querySelectorAll('.tab-panel');

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
        panels.forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${target}`));
        window.scrollTo(0, 0);

        if (target === 'homework') {
          loadStudentHomeworks();
        } else if (target === 'materials') {
          loadStudentMaterials();
        }
      });
    });
  }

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
               <img class="thumb-img" src="${escapeHtml(sess.image_url)}" alt="Ảnh minh chứng điểm danh">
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
          const sessionsHtml =
            cyc.sessions && cyc.sessions.length > 0
              ? cyc.sessions.map(renderSessionItemHtml).join('')
              : '<p class="card-meta">Không có dữ liệu buổi học.</p>';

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
                Xem / Ẩn chi tiết ${cyc.sessions_count} buổi học
              </button>
              <div id="student-cycle-detail-${cyc.id}" class="hidden">
                <hr class="divider">
                ${sessionsHtml}
              </div>
            </div>
          `;
        })
        .join('');
    }

    // Render Lich hoc co dinh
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

    // Render Diem kiem tra thu
    const scoreEl = document.getElementById('studentMockScoresContainer');
    if (!data.mock_scores || data.mock_scores.length === 0) {
      scoreEl.innerHTML = '<div class="empty-state">Chưa có điểm kiểm tra thử nào được ghi nhận.</div>';
    } else {
      scoreEl.innerHTML = data.mock_scores
        .map(
          (sc) => `
            <div class="card">
              <div class="card-header-row">
                <strong>Điểm số: ${escapeHtml(sc.score)} / 10</strong>
                <span class="badge badge-grade">${sc.exam_date ? 'Ngày: ' + escapeHtml(formatVietnamDateDisplay(sc.exam_date)) : 'Kiểm tra thử'}</span>
              </div>
              ${sc.note ? `<p class="card-meta">Ghi chú: ${escapeHtml(sc.note)}</p>` : ''}
            </div>
          `
        )
        .join('');
    }
  }

  async function loadOverview() {
    try {
      const data = await apiRequest('/student/overview');
      state.overview = data;
      if (!state.selectedMaterialGrade && data.student) {
        state.selectedMaterialGrade = data.student.grade;
      }
      renderOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function getHwStatusBadge(status) {
    if (status === 'reviewed') {
      return '<span class="badge badge-success">Đã kiểm tra</span>';
    }
    if (status === 'submitted') {
      return '<span class="badge badge-warning">Đã nộp - chờ kiểm tra</span>';
    }
    return '<span class="badge badge-danger">Chưa nộp</span>';
  }

  function renderStudentHomeworks() {
    const container = document.getElementById('studentHomeworkList');
    if (!state.homeworks || state.homeworks.length === 0) {
      container.innerHTML = '<div class="empty-state">Hiện tại chưa có bài tập về nhà nào được giao.</div>';
      return;
    }

    container.innerHTML = state.homeworks
      .map((hw) => {
        const canEditSubmission = hw.status !== 'reviewed';
        const problemImgHtml = hw.attachment_url
          ? `<div class="form-group">
               <span class="form-label">Ảnh đề bài đính kèm (bấm để phóng to):</span>
               <div class="thumb-grid">
                 <div class="thumb-box">
                   <button type="button" class="thumb-img-btn js-zoom-img" data-url="${escapeHtml(hw.attachment_url)}" data-caption="Đề bài: ${escapeHtml(hw.title)}">
                     <img class="thumb-img" src="${escapeHtml(hw.attachment_url)}" alt="Ảnh đề bài">
                   </button>
                 </div>
               </div>
             </div>`
          : '';

        const submittedImgsHtml =
          hw.images && hw.images.length > 0
            ? `<div class="form-group">
                 <span class="form-label">Ảnh bài làm bạn đã nộp (${hw.images.length} ảnh):</span>
                 <div class="thumb-grid">
                   ${hw.images
                     .map(
                       (img, idx) => `
                         <div class="thumb-box">
                           <button type="button" class="thumb-img-btn js-zoom-img" data-url="${escapeHtml(img.image_url)}" data-caption="Bài làm ${escapeHtml(hw.title)} - Ảnh ${idx + 1}">
                             <img class="thumb-img" src="${escapeHtml(img.image_url)}" alt="Ảnh bài làm ${idx + 1}">
                           </button>
                           ${
                             canEditSubmission
                               ? `<button type="button" class="thumb-delete-btn js-delete-submitted-img" data-target-id="${hw.target_id}" data-image-id="${img.id}">Xóa ảnh</button>`
                               : ''
                           }
                         </div>
                       `
                     )
                     .join('')}
                 </div>
               </div>`
            : '';

        const commentHtml = hw.teacher_comment
          ? `<div class="comment-box">
               <strong>Nhận xét của giáo viên:</strong><br>
               ${escapeHtml(hw.teacher_comment)}
               ${hw.reviewed_at ? `<div class="form-hint">Chấm lúc: ${escapeHtml(formatVietnamDateTimeDisplay(hw.reviewed_at))} (UTC+7)</div>` : ''}
             </div>`
          : '';

        const actionBtnHtml = canEditSubmission
          ? `<div class="btn-group">
               <button type="button" class="btn btn-primary js-open-submit-hw" data-target-id="${hw.target_id}">
                 ${hw.images && hw.images.length > 0 ? 'Bổ sung / Nộp lại ảnh bài làm' : 'Chụp / Nộp ảnh bài làm'}
               </button>
             </div>`
          : '<p class="form-hint">Bài làm đã được giáo viên chấm và khóa nộp lại.</p>';

        return `
          <article class="card">
            <div class="card-header-row">
              <h3 class="card-title">${escapeHtml(hw.title)}</h3>
              ${getHwStatusBadge(hw.status)}
            </div>
            <p class="card-meta"><strong>Hạn nộp:</strong> ${escapeHtml(formatVietnamDateTimeDisplay(hw.due_at))} (UTC+7)</p>
            ${
              hw.submitted_at
                ? `<p class="card-meta"><strong>Thời gian nộp gần nhất:</strong> ${escapeHtml(formatVietnamDateTimeDisplay(hw.submitted_at))} (UTC+7)</p>`
                : ''
            }
            <p>${escapeHtml(hw.description).replace(/\n/g, '<br>')}</p>
            ${problemImgHtml}
            ${submittedImgsHtml}
            ${commentHtml}
            <hr class="divider">
            ${actionBtnHtml}
          </article>
        `;
      })
      .join('');
  }

  async function loadStudentHomeworks() {
    try {
      const data = await apiRequest('/student/homeworks');
      state.homeworks = data.homeworks || [];
      renderStudentHomeworks();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // Modal nop BTVN co nen Canvas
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
              <img class="thumb-img" src="${escapeHtml(item.previewUrl)}" alt="Ảnh chuẩn bị nộp">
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
    const hw = state.homeworks.find((x) => x.target_id === Number(targetId));
    if (!hw) return;

    state.activeHwTarget = hw;
    clearStagedFiles();
    renderStagedHomeworkPreviews();

    document.getElementById('submitHwModalTitle').textContent = `Nộp bài: ${hw.title}`;
    document.getElementById('submitHwModalDesc').textContent = `Hạn nộp: ${formatVietnamDateTimeDisplay(hw.due_at)} (UTC+7)`;

    const modeGroup = document.getElementById('hwModeGroup');
    const modeSelect = document.getElementById('hwSubmitModeSelect');
    if (hw.images && hw.images.length > 0) {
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

      const res = await apiRequest(`/student/homeworks/${state.activeHwTarget.target_id}/submit`, {
        method: 'POST',
        body: formData
      });

      showToast(res.message || 'Nộp bài tập thành công.', 'success');
      closeSubmitHomeworkModal();
      await loadStudentHomeworks();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Gửi bài làm';
    }
  }

  // Kho tai lieu phia hoc sinh
  function updateGradeTabsUi() {
    const tabsWrap = document.getElementById('studentGradeTabs');
    const noteEl = document.getElementById('studentMaterialPermissionNote');
    const myGrade = state.user ? state.user.grade : 6;

    if (state.allowCrossGradeMaterials) {
      tabsWrap.classList.remove('hidden');
      noteEl.textContent = `Mặc định hiển thị mục Lớp ${myGrade}. Bạn có thể chuyển xem tài liệu các khối Lớp 6 đến Lớp 9.`;
    } else {
      tabsWrap.classList.add('hidden');
      state.selectedMaterialGrade = myGrade;
      noteEl.textContent = `Danh sách tài liệu học tập dành cho Lớp ${myGrade}.`;
    }

    tabsWrap.querySelectorAll('.grade-tab-btn').forEach((btn) => {
      const g = Number(btn.dataset.grade);
      btn.classList.toggle('active', g === Number(state.selectedMaterialGrade));
    });
  }

  async function loadStudentMaterials() {
    try {
      const grade = state.selectedMaterialGrade || (state.user && state.user.grade) || 6;
      const search = document.getElementById('studentMaterialSearchInput').value.trim();
      const params = new URLSearchParams({ grade: String(grade) });
      if (search) params.set('search', search);

      const data = await apiRequest(`/materials?${params.toString()}`);
      state.allowCrossGradeMaterials = Boolean(data.allowCrossGradeMaterials);
      updateGradeTabsUi();

      const listEl = document.getElementById('studentMaterialsList');
      const items = data.materials || [];
      if (items.length === 0) {
        listEl.innerHTML = `<div class="empty-state">Chưa có tài liệu nào trong mục Lớp ${grade}.</div>`;
        return;
      }

      listEl.innerHTML = items
        .map((mat) => {
          const isImage = mat.file_type === 'image';
          const previewHtml = isImage
            ? `<div class="thumb-grid">
                 <div class="thumb-box">
                   <button type="button" class="thumb-img-btn js-zoom-img" data-url="${escapeHtml(mat.file_url)}" data-caption="${escapeHtml(mat.note)}">
                     <img class="thumb-img" src="${escapeHtml(mat.file_url)}" alt="${escapeHtml(mat.note)}">
                   </button>
                 </div>
               </div>`
            : '';

          return `
            <article class="card">
              <div class="card-header-row">
                <div>
                  <h3 class="card-title">${escapeHtml(mat.note)}</h3>
                  <p class="card-meta">
                    Định dạng: <strong>${escapeHtml(mat.file_ext.toUpperCase())}</strong> |
                    Dung lượng: ${escapeHtml(formatFileSize(mat.file_size))} |
                    Ngày đăng: ${escapeHtml(formatVietnamDateTimeDisplay(mat.created_at))}
                  </p>
                </div>
                <span class="badge badge-grade">Lớp ${mat.grade}</span>
              </div>
              ${previewHtml}
              <div class="btn-group">
                ${
                  isImage
                    ? `<button type="button" class="btn btn-secondary js-zoom-img" data-url="${escapeHtml(mat.file_url)}" data-caption="${escapeHtml(mat.note)}">Xem trước ảnh</button>`
                    : ''
                }
                <button type="button" class="btn btn-primary js-download-material" data-id="${mat.id}">
                  Tải tài liệu về máy (${escapeHtml(mat.file_ext)})
                </button>
              </div>
            </article>
          `;
        })
        .join('');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function bindEvents() {
    document.getElementById('refreshOverviewBtn').addEventListener('click', loadOverview);
    document.getElementById('refreshStudentHwBtn').addEventListener('click', loadStudentHomeworks);

    document.getElementById('studentMaterialSearchBtn').addEventListener('click', loadStudentMaterials);
    document.getElementById('studentMaterialSearchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadStudentMaterials();
      }
    });

    document.querySelectorAll('#studentGradeTabs .grade-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedMaterialGrade = Number(btn.dataset.grade);
        updateGradeTabsUi();
        loadStudentMaterials();
      });
    });

    // Modal nop BTVN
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

    // Uy quyen su kien click toan trang
    document.body.addEventListener('click', async (e) => {
      const zoomBtn = e.target.closest('.js-zoom-img');
      if (zoomBtn) {
        openImageLightbox(zoomBtn.dataset.url, zoomBtn.dataset.caption || 'Xem ảnh');
        return;
      }

      const toggleCycleBtn = e.target.closest('.js-toggle-cycle-detail');
      if (toggleCycleBtn) {
        const cycleId = toggleCycleBtn.dataset.cycleId;
        const box = document.getElementById(`student-cycle-detail-${cycleId}`);
        if (box) box.classList.toggle('hidden');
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
        const targetId = delSubmittedImgBtn.dataset.targetId;
        const imageId = delSubmittedImgBtn.dataset.imageId;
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
              await loadStudentHomeworks();
            } catch (err) {
              showToast(err.message, 'error');
            }
          }
        });
        return;
      }

      const dlBtn = e.target.closest('.js-download-material');
      if (dlBtn) {
        await triggerMaterialDownload(dlBtn.dataset.id, dlBtn);
      }
    });
  }

  async function bootstrap() {
    if (!getAuthToken()) {
      window.location.href = 'index.html';
      return;
    }

    try {
      const me = await apiRequest('/auth/me');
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
      state.selectedMaterialGrade = me.user.grade;

      bindGlobalModals();
      setupTabs();
      bindEvents();
      await loadOverview();
    } catch (_) {
      clearAuthSession();
      window.location.href = 'index.html';
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
