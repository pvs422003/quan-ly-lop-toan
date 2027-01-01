(function initAdminDashboard() {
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
    isValidPin,
    sanitizeNumericPinInput,
    escapeHtml,
    showToast,
    apiRequest,
    getVietnamNowParts,
    formatVietnamDateTimeDisplay,
    formatVietnamDateDisplay,
    toDatetimeLocalValue,
    formatFileSize,
    getProgressStepClass,
    generateRequestId,
    openImageLightbox,
    openConfirmDialog,
    bindGlobalModals,
    triggerMaterialDownload,
    triggerMaterialInlineView
  } = window.AppCommon;

  const { compressImageFile, validateMaterialInputFile } = window.ImageCompressor;

  const state = {
    user: null,
    activeTab: 'calendar',
    allStudents: [],
    filteredStudents: [],
    calendarMode: 'week',
    calendarAnchorDate: getVietnamNowParts().date,
    calendarItems: [],
    tuitionFilter: 'all',
    tuitionStudents: [],
    activeTuitionDetailStudentId: null,
    attCompressedFile: null,
    attPreviewUrl: '',
    attRemoveExistingImage: false,
    hwStagedAttachments: [],
    homeworksList: [],
    hwDetailCache: new Map(),
    submissionsList: [],
    expandedSubmissionIds: new Set(),
    submissionImagesCache: new Map(),
    adminOriginalViewImageIds: new Set(),
    commentDrafts: new Map(),
    selectedScoreStudentId: '',
    currentStudentScores: [],
    materialGrade: 6,
    materialsList: [],
    materialDetailCache: new Map(),
    autoSync: null
  };

  function parseYmd(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }

  function formatYmd(dt) {
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getIsoDow(dt) {
    const jsDay = dt.getUTCDay();
    return jsDay === 0 ? 7 : jsDay;
  }

  function computeCalendarRange(anchorYmd, mode) {
    const dt = parseYmd(anchorYmd);
    if (mode === 'week') {
      const dow = getIsoDow(dt);
      const monday = new Date(dt.getTime());
      monday.setUTCDate(dt.getUTCDate() - (dow - 1));
      const sunday = new Date(monday.getTime());
      sunday.setUTCDate(monday.getUTCDate() + 6);
      return {
        startDate: formatYmd(monday),
        endDate: formatYmd(sunday),
        gridStart: formatYmd(monday),
        gridEnd: formatYmd(sunday),
        monthNum: dt.getUTCMonth() + 1,
        yearNum: dt.getUTCFullYear()
      };
    }

    const firstOfMonth = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), 1));
    const lastOfMonth = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0));

    const firstDow = getIsoDow(firstOfMonth);
    const gridStartDt = new Date(firstOfMonth.getTime());
    gridStartDt.setUTCDate(firstOfMonth.getUTCDate() - (firstDow - 1));

    const lastDow = getIsoDow(lastOfMonth);
    const gridEndDt = new Date(lastOfMonth.getTime());
    gridEndDt.setUTCDate(lastOfMonth.getUTCDate() + (7 - lastDow));

    return {
      startDate: formatYmd(firstOfMonth),
      endDate: formatYmd(lastOfMonth),
      gridStart: formatYmd(gridStartDt),
      gridEnd: formatYmd(gridEndDt),
      monthNum: dt.getUTCMonth() + 1,
      yearNum: dt.getUTCFullYear()
    };
  }

  function enumerateRangeDates(startYmd, endYmd) {
    const list = [];
    const cur = parseYmd(startYmd);
    const end = parseYmd(endYmd);
    while (cur <= end) {
      list.push(formatYmd(cur));
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return list;
  }

  function shiftCalendarAnchor(direction) {
    const dt = parseYmd(state.calendarAnchorDate);
    if (state.calendarMode === 'week') {
      dt.setUTCDate(dt.getUTCDate() + direction * 7);
    } else {
      dt.setUTCMonth(dt.getUTCMonth() + direction, 1);
    }
    state.calendarAnchorDate = formatYmd(dt);
  }

  // Dieu huong 5 phan he Admin (goi song song Promise.all & hien thi tuc thi tu SWR cache)
  function setupTabs() {
    const tabBtns = document.querySelectorAll('.nav-tab');
    const panels = document.querySelectorAll('.tab-panel');

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = btn.dataset.tab;
        state.activeTab = target;
        tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
        panels.forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${target}`));
        window.scrollTo(0, 0);

        if (target === 'calendar') {
          await Promise.all([
            loadAllStudentsQuiet({ background: state.allStudents.length > 0 }),
            loadCalendarData({ background: state.calendarItems.length > 0 })
          ]);
        } else if (target === 'tuition') {
          await loadTuitionStats({ background: state.tuitionStudents.length > 0 });
        } else if (target === 'students') {
          await loadStudentsTab({ background: state.filteredStudents.length > 0 });
        } else if (target === 'scores') {
          await loadAllStudentsQuiet({ background: state.allStudents.length > 0 });
          populateScoreStudentSelect();
          await loadAdminStudentScores({ background: state.currentStudentScores.length > 0 });
        } else if (target === 'homework') {
          await Promise.all([
            loadAllStudentsQuiet({ background: state.allStudents.length > 0 }),
            loadAdminHomeworks({ background: state.homeworksList.length > 0 }),
            loadAdminSubmissions({ background: state.submissionsList.length > 0 })
          ]);
        } else if (target === 'materials') {
          await loadAdminMaterials({ background: state.materialsList.length > 0 });
        }
      });
    });
  }

  async function loadAllStudentsQuiet({ background = true } = {}) {
    try {
      await swrFetch({
        cacheKey: 'admin_all_students',
        endpoint: '/admin/students',
        background,
        onData: (data) => {
          state.allStudents = (data && data.students) || [];
          populateStudentFilterDropdowns();
          populateScoreStudentSelect();
          const attModalOpen = !document.getElementById('attendanceModal').classList.contains('hidden');
          if (!attModalOpen) {
            populateAttendanceStudentSelect();
          }
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  function populateAttendanceStudentSelect(selectedId = '') {
    const sel = document.getElementById('attStudentSelect');
    if (!sel) return;
    if (state.allStudents.length === 0) {
      sel.innerHTML = '<option value="">Chưa có học sinh nào (hãy thêm ở mục Học sinh)</option>';
      return;
    }
    sel.innerHTML = state.allStudents
      .map(
        (s) =>
          `<option value="${s.id}" ${String(s.id) === String(selectedId) ? 'selected' : ''}>${escapeHtml(
            s.full_name
          )} - Lớp ${s.grade}</option>`
      )
      .join('');
  }

  function populateStudentFilterDropdowns() {
    const sel = document.getElementById('subFilterStudent');
    if (!sel) return;
    const current = sel.value;
    sel.innerHTML =
      '<option value="">Tất cả học sinh</option>' +
      state.allStudents
        .map(
          (s) =>
            `<option value="${s.id}" ${String(s.id) === String(current) ? 'selected' : ''}>${escapeHtml(
              s.full_name
            )} (Lớp ${s.grade})</option>`
        )
        .join('');
  }

  // =========================================================================
  // 1. LICH DAY TRUC QUAN & DIEM DANH ANH MINH CHUNG
  // =========================================================================
  function getSessionTypeBadgeHtml(sessionType) {
    if (sessionType === 'extra') return '<span class="badge badge-grade">Tăng cường</span>';
    if (sessionType === 'makeup') return '<span class="badge badge-warning">Dạy bù</span>';
    return '';
  }

  function renderSlotButtonHtml(item, idx) {
    const isAttended = item.status === 'attended';
    const statusText = isAttended ? 'Đã điểm danh' : 'Chưa điểm danh';
    const badgeClass = isAttended ? 'badge-success' : 'badge-warning';
    const typeBadge = getSessionTypeBadgeHtml(item.session_type);

    return `
      <button
        type="button"
        class="schedule-slot-btn ${isAttended ? 'slot-attended' : 'slot-unattended'} js-calendar-slot"
        data-item-index="${idx}"
      >
        <span class="slot-top-line">
          <span>${escapeHtml(item.student_name)} (Lớp ${item.grade})</span>
        </span>
        <span class="slot-sub-line">Khung giờ: ${escapeHtml(item.slot_label)}</span>
        <span class="btn-group">
          <span class="badge ${badgeClass}">${statusText}</span>
          ${typeBadge}
        </span>
      </button>
    `;
  }

  function renderCalendar() {
    const range = computeCalendarRange(state.calendarAnchorDate, state.calendarMode);
    const todayStr = getVietnamNowParts().date;

    const weekBtn = document.getElementById('calModeWeekBtn');
    const monthBtn = document.getElementById('calModeMonthBtn');
    weekBtn.className = state.calendarMode === 'week' ? 'btn btn-primary' : 'btn btn-secondary';
    monthBtn.className = state.calendarMode === 'month' ? 'btn btn-primary' : 'btn btn-secondary';

    const labelEl = document.getElementById('calRangeLabel');
    if (state.calendarMode === 'week') {
      labelEl.textContent = `Tuần: ${formatVietnamDateDisplay(range.startDate)} - ${formatVietnamDateDisplay(range.endDate)}`;
    } else {
      labelEl.textContent = `Tháng ${String(range.monthNum).padStart(2, '0')} / ${range.yearNum}`;
    }

    const itemsByDate = new Map();
    state.calendarItems.forEach((item, index) => {
      if (!itemsByDate.has(item.date)) itemsByDate.set(item.date, []);
      itemsByDate.get(item.date).push({ item, index });
    });

    const gridDates = enumerateRangeDates(range.gridStart, range.gridEnd);
    const desktopEl = document.getElementById('calendarDesktopGrid');
    const headersHtml = [1, 2, 3, 4, 5, 6, 7]
      .map((d) => `<div class="cal-col-header">${DAY_NAMES[d]}</div>`)
      .join('');

    const cellsHtml = gridDates
      .map((dateStr) => {
        const isCurrentPeriod = dateStr >= range.startDate && dateStr <= range.endDate;
        const isToday = dateStr === todayStr;
        const dayEntries = itemsByDate.get(dateStr) || [];

        const cellClasses = [
          'cal-cell',
          isToday ? 'cal-cell-today' : '',
          !isCurrentPeriod ? 'cal-cell-muted' : ''
        ]
          .filter(Boolean)
          .join(' ');

        const slotsHtml =
          dayEntries.length > 0
            ? dayEntries.map((e) => renderSlotButtonHtml(e.item, e.index)).join('')
            : '<span class="form-hint">Trống lịch</span>';

        return `
          <div class="${cellClasses}">
            <div class="cal-date-num">${formatVietnamDateDisplay(dateStr)}${isToday ? ' (Hôm nay)' : ''}</div>
            ${slotsHtml}
          </div>
        `;
      })
      .join('');

    desktopEl.innerHTML = headersHtml + cellsHtml;

    const activeDates = enumerateRangeDates(range.startDate, range.endDate);
    const mobileEl = document.getElementById('calendarMobileList');

    const mobileCards = activeDates
      .filter((dateStr) => {
        if (state.calendarMode === 'week') return true;
        return dateStr === todayStr || (itemsByDate.get(dateStr) || []).length > 0;
      })
      .map((dateStr) => {
        const dow = getIsoDow(parseYmd(dateStr));
        const isToday = dateStr === todayStr;
        const dayEntries = itemsByDate.get(dateStr) || [];

        const slotsHtml =
          dayEntries.length > 0
            ? dayEntries.map((e) => renderSlotButtonHtml(e.item, e.index)).join('')
            : '<p class="card-meta">Không có ca dạy cố định trong ngày này.</p>';

        return `
          <div class="day-card ${isToday ? 'day-card-today' : ''}">
            <div class="day-card-header">
              <span>${DAY_NAMES[dow]} - ${formatVietnamDateDisplay(dateStr)}</span>
              ${isToday ? '<span class="badge badge-grade">Hôm nay</span>' : ''}
            </div>
            ${slotsHtml}
          </div>
        `;
      });

    mobileEl.innerHTML =
      mobileCards.length > 0
        ? mobileCards.join('')
        : '<div class="empty-state">Chưa có lịch dạy nào trong khoảng thời gian này.</div>';
  }

  async function loadCalendarData({ background = false } = {}) {
    const range = computeCalendarRange(state.calendarAnchorDate, state.calendarMode);
    const cacheKey = `admin_cal_${state.calendarMode}_${range.gridStart}_${range.gridEnd}`;
    const endpoint = `/admin/calendar?startDate=${encodeURIComponent(range.gridStart)}&endDate=${encodeURIComponent(range.gridEnd)}`;

    try {
      await swrFetch({
        cacheKey,
        endpoint,
        background,
        onFirstLoadSkeleton: () => {
          document.getElementById('calendarMobileList').innerHTML = renderSkeletonCardsHtml(3);
        },
        onData: (data) => {
          state.calendarItems = (data && data.items) || [];
          renderCalendar();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  function clearAttendanceImageState() {
    if (state.attPreviewUrl && state.attPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(state.attPreviewUrl);
    }
    state.attCompressedFile = null;
    state.attPreviewUrl = '';
    state.attRemoveExistingImage = false;
  }

  function updateAttendancePreviewUi() {
    const box = document.getElementById('attImagePreviewBox');
    const img = document.getElementById('attImagePreviewEl');
    if (state.attPreviewUrl) {
      img.src = state.attPreviewUrl;
      box.classList.remove('hidden');
    } else {
      img.src = '';
      box.classList.add('hidden');
    }
  }

  function updateAttendanceAutoTimeSummary() {
    const slotSelect = document.getElementById('attScheduleSlotSelect');
    const customSlotGroup = document.getElementById('attCustomSlotGroup');
    const customSlotInput = document.getElementById('attScheduleSlotInput');
    const summaryEl = document.getElementById('attAutoTimeSummary');
    const dtInput = document.getElementById('attDatetimeInput');
    const customCheck = document.getElementById('attCustomTimeCheckbox');
    const isEdit = Boolean(document.getElementById('attSessionIdInput').value.trim());

    if (!slotSelect) return;

    const isCustomSlot = slotSelect.value === '__custom__';
    customSlotGroup.classList.toggle('hidden', !isCustomSlot);

    const activeSlot = isCustomSlot ? customSlotInput.value.trim() : slotSelect.value;
    const baseDate = (dtInput.value || getVietnamNowParts().datetimeLocal).slice(0, 10);
    const startMatch = activeSlot.match(/^(\d{2}:\d{2})/);

    if (!isEdit && !customCheck.checked && startMatch) {
      dtInput.value = `${baseDate}T${startMatch[1]}`;
    }

    if (activeSlot) {
      summaryEl.textContent = `Tự động ghi nhận theo lịch: ${activeSlot} ngày ${formatVietnamDateDisplay(baseDate)} (UTC+7).`;
    } else {
      summaryEl.textContent = 'Học sinh chưa có lịch cố định, vui lòng nhập khung giờ hoặc chọn ngày giờ bên dưới.';
    }
  }

  function syncAttendanceScheduleOptions(studentId, preferredSlot = '', targetDateStr = '') {
    const slotSelect = document.getElementById('attScheduleSlotSelect');
    const customSlotInput = document.getElementById('attScheduleSlotInput');
    if (!slotSelect) return;

    const student = state.allStudents.find((s) => String(s.id) === String(studentId));
    const schedules = student && Array.isArray(student.schedules) ? student.schedules : [];
    const dateStr = targetDateStr || getVietnamNowParts().date;
    const targetDow = getIsoDow(parseYmd(dateStr));

    const optionsHtml = schedules.map((sch) => {
      const slotVal = `${sch.start_time} - ${sch.end_time}`;
      return `<option value="${escapeHtml(slotVal)}" data-dow="${sch.day_of_week}">${escapeHtml(
        DAY_NAMES[sch.day_of_week] || ''
      )}: ${escapeHtml(slotVal)}</option>`;
    });
    optionsHtml.push('<option value="__custom__">Khung giờ khác (tự nhập)</option>');
    slotSelect.innerHTML = optionsHtml.join('');

    let chosenValue = '__custom__';
    if (preferredSlot) {
      const matchPref = schedules.find((s) => `${s.start_time} - ${s.end_time}` === preferredSlot);
      if (matchPref) {
        chosenValue = preferredSlot;
      } else {
        chosenValue = '__custom__';
        customSlotInput.value = preferredSlot;
      }
    } else if (schedules.length > 0) {
      const matchDay = schedules.find((s) => Number(s.day_of_week) === targetDow) || schedules[0];
      chosenValue = `${matchDay.start_time} - ${matchDay.end_time}`;
    }

    slotSelect.value = chosenValue;
    updateAttendanceAutoTimeSummary();
  }

  function openNewAttendanceModal({ studentId = '', slotLabel = '', presetDate = '', sessionType = 'regular' } = {}) {
    if (state.allStudents.length === 0) {
      showToast('Vui lòng thêm ít nhất một học sinh trước khi điểm danh.', 'error');
      return;
    }

    clearAttendanceImageState();
    document.getElementById('attendanceModalTitle').textContent = 'Điểm danh buổi học (Ảnh minh chứng)';
    document.getElementById('attSessionIdInput').value = '';
    document.getElementById('attRequestIdInput').value = generateRequestId();

    const chosenStudentId = studentId || state.allStudents[0].id;
    populateAttendanceStudentSelect(chosenStudentId);
    document.getElementById('attStudentSelect').disabled = false;
    document.getElementById('attSessionTypeSelect').value = sessionType || 'regular';
    document.getElementById('attScheduleSlotInput').value = '';
    document.getElementById('attNoteInput').value = '';

    const todayStr = getVietnamNowParts().date;
    const effectiveDate = presetDate || todayStr;
    const customCheck = document.getElementById('attCustomTimeCheckbox');
    const dtGroup = document.getElementById('attDatetimeGroup');
    const dtInput = document.getElementById('attDatetimeInput');

    if (presetDate && presetDate !== todayStr) {
      const startTime = slotLabel && /^\d{2}:\d{2}/.test(slotLabel) ? slotLabel.slice(0, 5) : '09:30';
      customCheck.checked = true;
      dtGroup.classList.remove('hidden');
      dtInput.value = `${presetDate}T${startTime}`;
    } else {
      customCheck.checked = false;
      dtGroup.classList.add('hidden');
      dtInput.value = getVietnamNowParts().datetimeLocal;
    }

    syncAttendanceScheduleOptions(chosenStudentId, slotLabel || '', effectiveDate);

    document.getElementById('deleteAttendanceSessionBtn').classList.add('hidden');
    document.getElementById('saveAttendanceBtn').textContent = 'Lưu điểm danh';
    updateAttendancePreviewUi();

    document.getElementById('attendanceModal').classList.remove('hidden');
  }

  function openEditAttendanceModal(sessionObj, studentId, studentName) {
    clearAttendanceImageState();
    document.getElementById('attendanceModalTitle').textContent = `Chi tiết / Chỉnh sửa điểm danh${studentName ? ': ' + studentName : ''}`;
    document.getElementById('attSessionIdInput').value = String(sessionObj.id);
    document.getElementById('attRequestIdInput').value = '';

    populateAttendanceStudentSelect(studentId);
    document.getElementById('attStudentSelect').disabled = true;
    document.getElementById('attSessionTypeSelect').value = sessionObj.session_type || 'regular';
    document.getElementById('attScheduleSlotInput').value = '';
    document.getElementById('attNoteInput').value = sessionObj.note || '';

    const customCheck = document.getElementById('attCustomTimeCheckbox');
    const dtGroup = document.getElementById('attDatetimeGroup');
    const dtInput = document.getElementById('attDatetimeInput');

    customCheck.checked = true;
    dtGroup.classList.remove('hidden');
    dtInput.value = toDatetimeLocalValue(sessionObj.attended_at);

    syncAttendanceScheduleOptions(
      studentId,
      sessionObj.schedule_slot || '',
      String(sessionObj.session_date || sessionObj.attended_at || '').slice(0, 10)
    );

    if (sessionObj.image_url) {
      state.attPreviewUrl = sessionObj.image_url;
    }
    updateAttendancePreviewUi();

    document.getElementById('deleteAttendanceSessionBtn').classList.remove('hidden');
    document.getElementById('saveAttendanceBtn').textContent = 'Cập nhật buổi học';
    document.getElementById('attendanceModal').classList.remove('hidden');
  }

  async function openEditAttendanceById(attendanceId, studentId, studentName) {
    try {
      const data = await apiRequest(`/admin/attendance/${attendanceId}`);
      if (data && data.session) {
        openEditAttendanceModal(data.session, studentId, studentName);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function closeAttendanceModal() {
    clearAttendanceImageState();
    document.getElementById('attendanceModal').classList.add('hidden');
  }

  async function handleAttendanceFileChosen(fileList) {
    if (!fileList || fileList.length === 0) return;
    const rawFile = fileList[0];
    try {
      showToast('Đang nén ảnh điểm danh cho mạng di động...', 'info');
      const compressed = await compressImageFile(rawFile, { maxSide: 1280, quality: 0.78 });
      if (state.attPreviewUrl && state.attPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(state.attPreviewUrl);
      }
      state.attCompressedFile = compressed;
      state.attPreviewUrl = URL.createObjectURL(compressed);
      state.attRemoveExistingImage = false;
      updateAttendancePreviewUi();
      showToast(`Đã chuẩn bị ảnh (${formatFileSize(compressed.size)}).`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function refreshAfterAttendanceChange() {
    invalidateSwrCache('admin_cal_');
    invalidateSwrCache('admin_tuition_');
    invalidateSwrCache('admin_all_students');
    invalidateSwrCache('admin_students_');

    const tasks = [
      loadCalendarData({ background: true }),
      loadAllStudentsQuiet({ background: true })
    ];
    if (state.activeTab === 'tuition') {
      tasks.push(loadTuitionStats({ background: true }));
    }
    if (state.activeTab === 'students') {
      tasks.push(loadStudentsTab({ background: true }));
    }
    if (state.activeTuitionDetailStudentId) {
      tasks.push(openStudentTuitionDetail(state.activeTuitionDetailStudentId));
    }
    await Promise.all(tasks);
    if (state.autoSync) state.autoSync.refreshBaseline();
  }

  async function submitAttendanceForm(e) {
    e.preventDefault();
    const sessionId = document.getElementById('attSessionIdInput').value.trim();
    const isEdit = Boolean(sessionId);
    const studentId = document.getElementById('attStudentSelect').value;
    const sessionType = document.getElementById('attSessionTypeSelect').value || 'regular';
    const slotSelectVal = document.getElementById('attScheduleSlotSelect').value;
    const scheduleSlot =
      slotSelectVal === '__custom__'
        ? document.getElementById('attScheduleSlotInput').value.trim()
        : slotSelectVal;
    const note = document.getElementById('attNoteInput').value.trim();
    const dtVal = document.getElementById('attDatetimeInput').value.trim();
    const saveBtn = document.getElementById('saveAttendanceBtn');

    if (!studentId) {
      showToast('Vui lòng chọn học sinh.', 'error');
      return;
    }

    if (!isEdit && !state.attCompressedFile) {
      showToast('Vui lòng chụp hoặc chọn ảnh minh chứng điểm danh.', 'error');
      return;
    }

    const formData = new FormData();
    formData.append('student_id', studentId);
    formData.append('session_type', sessionType);
    formData.append('schedule_slot', scheduleSlot);
    formData.append('note', note);

    if (dtVal) {
      formData.append('attended_at', dtVal);
    }

    if (!isEdit) {
      formData.append('client_request_id', document.getElementById('attRequestIdInput').value);
    } else if (state.attRemoveExistingImage && !state.attCompressedFile) {
      formData.append('remove_image', 'true');
    }

    if (state.attCompressedFile) {
      formData.append('image', state.attCompressedFile);
    }

    try {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Đang lưu dữ liệu...';

      const endpoint = isEdit ? `/admin/attendance/${sessionId}` : '/admin/attendance';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await apiRequest(endpoint, { method, body: formData });
      showToast(res.message || 'Đã lưu điểm danh.', 'success');
      closeAttendanceModal();
      await refreshAfterAttendanceChange();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? 'Cập nhật buổi học' : 'Lưu điểm danh';
    }
  }

  // =========================================================================
  // 2. THONG KE CHU KY 12 BUOI & THU HOC PHI
  // =========================================================================
  function renderTuitionStats() {
    const allBtn = document.getElementById('tuitionFilterAllBtn');
    const dueBtn = document.getElementById('tuitionFilterDueBtn');
    allBtn.className = state.tuitionFilter === 'all' ? 'btn btn-primary' : 'btn btn-secondary';
    dueBtn.className = state.tuitionFilter === 'due' ? 'btn btn-primary' : 'btn btn-secondary';

    const container = document.getElementById('tuitionStatsList');
    if (state.tuitionStudents.length === 0) {
      container.innerHTML =
        state.tuitionFilter === 'due'
          ? '<div class="empty-state">Hiện không có học sinh nào đạt ngưỡng 12 buổi cần thu học phí.</div>'
          : '<div class="empty-state">Chưa có dữ liệu học sinh.</div>';
      return;
    }

    container.innerHTML = state.tuitionStudents
      .map((st) => {
        const count = st.current_sessions_count;
        const isDue = st.is_due;
        const stepClass = getProgressStepClass(count);

        return `
          <article class="card ${isDue ? 'card-due' : ''}">
            <div class="card-header-row">
              <div>
                <h3 class="card-title">${escapeHtml(st.full_name)} (Lớp ${st.grade})</h3>
                <p class="card-meta">${st.school ? 'Trường: ' + escapeHtml(st.school) + ' | ' : ''}Chu kỳ hiện tại: #${st.current_cycle_number}</p>
              </div>
              <span class="badge ${isDue ? 'badge-danger' : 'badge-grade'}">
                ${count}/12 buổi ${isDue ? '- CẦN THU HỌC PHÍ' : ''}
              </span>
            </div>

            <div class="progress-track">
              <div class="progress-fill ${isDue ? 'due' : ''} ${stepClass}"></div>
            </div>

            <ul class="info-list">
              <li><strong>SĐT Phụ huynh:</strong> ${st.parent_phone ? escapeHtml(st.parent_phone) : 'Chưa cập nhật'}</li>
              <li><strong>SĐT Học sinh:</strong> ${st.student_phone ? escapeHtml(st.student_phone) : 'Chưa cập nhật'}</li>
              <li><strong>Buổi học gần nhất:</strong> ${st.last_attended_at ? escapeHtml(formatVietnamDateTimeDisplay(st.last_attended_at)) + ' (UTC+7)' : 'Chưa có buổi nào'}</li>
            </ul>

            <div class="btn-group-stack-mobile">
              <button type="button" class="btn btn-secondary js-view-tuition-detail" data-student-id="${st.student_id}">
                Xem chi tiết từng buổi (${count})
              </button>
              <button
                type="button"
                class="btn ${isDue ? 'btn-danger' : 'btn-primary'} js-close-tuition-cycle"
                data-student-id="${st.student_id}"
                data-student-name="${escapeHtml(st.full_name)}"
                data-count="${count}"
                ${count === 0 ? 'disabled' : ''}
              >
                Xác nhận đã thu học phí - Bắt đầu chu kỳ mới
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  async function loadTuitionStats({ background = false } = {}) {
    const cacheKey = `admin_tuition_${state.tuitionFilter}`;
    const endpoint = `/admin/tuition-stats?filter=${encodeURIComponent(state.tuitionFilter)}`;

    try {
      await swrFetch({
        cacheKey,
        endpoint,
        background,
        onFirstLoadSkeleton: () => {
          document.getElementById('tuitionStatsList').innerHTML = renderSkeletonCardsHtml(2);
        },
        onData: (data) => {
          document.getElementById('dueCountLabel').textContent = String((data && data.dueCount) || 0);
          state.tuitionStudents = (data && data.students) || [];
          renderTuitionStats();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  function renderAdminSessionDetailCard(sess, studentId, studentName) {
    const timeLabel = formatVietnamDateTimeDisplay(sess.attended_at);
    const imgBlock = sess.image_url
      ? `<div class="thumb-grid">
           <div class="thumb-box">
             <button type="button" class="thumb-img-btn js-zoom-img" data-url="${escapeHtml(sess.image_url)}" data-caption="${escapeHtml(studentName)} - ${escapeHtml(timeLabel)}">
               <img class="thumb-img" src="${escapeHtml(sess.image_url)}" alt="Ảnh minh chứng" loading="lazy" decoding="async">
             </button>
           </div>
         </div>`
      : '<p class="card-meta">Chưa đính kèm ảnh minh chứng.</p>';

    const encodedSess = encodeURIComponent(JSON.stringify(sess));
    const typeBadge = getSessionTypeBadgeHtml(sess.session_type);

    return `
      <div class="card">
        <div class="card-header-row">
          <div>
            <strong>${escapeHtml(timeLabel)} (UTC+7)</strong> ${typeBadge}
            ${sess.schedule_slot ? `<div class="card-meta">Khung giờ: ${escapeHtml(sess.schedule_slot)}</div>` : ''}
            ${sess.note ? `<div class="card-meta">Ghi chú: ${escapeHtml(sess.note)}</div>` : ''}
          </div>
          <button
            type="button"
            class="btn btn-secondary js-edit-attendance-from-detail"
            data-session="${encodedSess}"
            data-student-id="${studentId}"
            data-student-name="${escapeHtml(studentName)}"
          >
            Sửa giờ / Ảnh
          </button>
        </div>
        ${imgBlock}
      </div>
    `;
  }

  async function openStudentTuitionDetail(studentId) {
    try {
      const data = await apiRequest(`/admin/tuition-stats/${studentId}`);
      state.activeTuitionDetailStudentId = Number(studentId);

      const st = data.student;
      document.getElementById('tuitionDetailModalTitle').textContent = `${st.full_name} (Lớp ${st.grade}) - Chu kỳ #${st.current_cycle_number}`;

      const currentHtml =
        data.current_sessions.length > 0
          ? data.current_sessions.map((s) => renderAdminSessionDetailCard(s, st.id, st.full_name)).join('')
          : '<div class="empty-state">Chưa có buổi học nào trong chu kỳ hiện tại (0/12).</div>';

      const historyHtml =
        data.history_cycles.length > 0
          ? data.history_cycles
              .map(
                (cyc) => `
                  <div class="card">
                    <div class="card-header-row">
                      <div>
                        <strong>Chu kỳ ${cyc.cycle_number} (${cyc.sessions_count} buổi)</strong>
                        <p class="card-meta">Đã chốt thu học phí lúc: ${escapeHtml(formatVietnamDateTimeDisplay(cyc.closed_at))} (UTC+7)</p>
                      </div>
                      <span class="badge badge-neutral">Đã lưu lịch sử</span>
                    </div>
                    <button type="button" class="btn btn-secondary js-toggle-admin-cycle" data-cycle-id="${cyc.id}">
                      Xem / Ẩn ${cyc.sessions_count} buổi đã lưu
                    </button>
                    <div id="admin-cycle-box-${cyc.id}" class="hidden">
                      <hr class="divider">
                      ${cyc.sessions.map((s) => renderAdminSessionDetailCard(s, st.id, st.full_name)).join('')}
                    </div>
                  </div>
                `
              )
              .join('')
          : '<div class="empty-state">Chưa có chu kỳ học phí cũ nào được đóng.</div>';

      document.getElementById('tuitionDetailModalBody').innerHTML = `
        <h4 class="card-title">Chu kỳ hiện tại: ${data.current_sessions_count}/12 buổi</h4>
        ${currentHtml}
        <hr class="divider">
        <h4 class="card-title">Lịch sử các chu kỳ cũ đã thu học phí</h4>
        ${historyHtml}
      `;

      document.getElementById('studentTuitionDetailModal').classList.remove('hidden');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // =========================================================================
  // 3. QUAN LY HOC SINH (THEM, SUA, XOA, LICH HOC, DIEM THU, RESET PIN)
  // =========================================================================
  function createScheduleRowElement(data = { day_of_week: 2, start_time: '17:30', end_time: '19:00' }) {
    const row = document.createElement('div');
    row.className = 'dynamic-row js-schedule-row';

    const dayOptions = [1, 2, 3, 4, 5, 6, 7]
      .map(
        (d) =>
          `<option value="${d}" ${Number(data.day_of_week) === d ? 'selected' : ''}>${DAY_NAMES[d]}</option>`
      )
      .join('');

    row.innerHTML = `
      <select class="form-control js-sch-day" aria-label="Chọn thứ">${dayOptions}</select>
      <input type="time" class="form-control js-sch-start" value="${escapeHtml(data.start_time || '17:30')}" aria-label="Giờ bắt đầu" required>
      <input type="time" class="form-control js-sch-end" value="${escapeHtml(data.end_time || '19:00')}" aria-label="Giờ kết thúc" required>
      <button type="button" class="btn btn-danger-outline js-remove-dynamic-row">Xóa buổi</button>
    `;
    return row;
  }

  function createMockScoreRowElement(data = { score: '', exam_date: '', note: '' }) {
    const row = document.createElement('div');
    row.className = 'dynamic-row js-score-row';
    row.innerHTML = `
      <input
        type="number"
        step="0.25"
        min="0"
        max="10"
        class="form-control js-sc-val"
        placeholder="Điểm (0-10)"
        value="${data.score !== undefined && data.score !== null ? escapeHtml(data.score) : ''}"
      >
      <input
        type="date"
        class="form-control js-sc-date"
        value="${data.exam_date ? escapeHtml(String(data.exam_date).slice(0, 10)) : ''}"
      >
      <input
        type="text"
        class="form-control js-sc-note"
        placeholder="Ghi chú đợt thi thử..."
        value="${escapeHtml(data.note || '')}"
      >
      <button type="button" class="btn btn-danger-outline js-remove-dynamic-row">Xóa điểm</button>
    `;
    return row;
  }

  function openStudentModal(studentObj = null) {
    const isEdit = Boolean(studentObj);
    document.getElementById('studentFormModalTitle').textContent = isEdit
      ? `Chỉnh sửa học sinh: ${studentObj.full_name}`
      : 'Thêm học sinh mới';

    document.getElementById('stIdInput').value = isEdit ? String(studentObj.id) : '';
    document.getElementById('stFullNameInput').value = isEdit ? studentObj.full_name : '';
    document.getElementById('stGradeSelect').value = isEdit ? String(studentObj.grade) : '6';
    document.getElementById('stSchoolInput').value = isEdit ? studentObj.school || '' : '';
    document.getElementById('stParentPhoneInput').value = isEdit ? studentObj.parent_phone || '' : '';
    document.getElementById('stStudentPhoneInput').value = isEdit ? studentObj.student_phone || '' : '';
    document.getElementById('stAddressInput').value = isEdit ? studentObj.address || '' : '';
    document.getElementById('stUsernameInput').value = isEdit ? studentObj.username : '';

    const pinGroup = document.getElementById('stInitialPinGroup');
    const pinInput = document.getElementById('stPinInput');
    if (isEdit) {
      pinGroup.classList.add('hidden');
      pinInput.value = '';
    } else {
      pinGroup.classList.remove('hidden');
      pinInput.value = '';
    }

    const schContainer = document.getElementById('scheduleRowsContainer');
    schContainer.innerHTML = '';
    const schedules = isEdit && studentObj.schedules ? studentObj.schedules : [];
    if (schedules.length === 0 && !isEdit) {
      schContainer.appendChild(createScheduleRowElement());
    } else {
      schedules.forEach((s) => schContainer.appendChild(createScheduleRowElement(s)));
    }

    const scoreContainer = document.getElementById('mockScoreRowsContainer');
    scoreContainer.innerHTML = '';
    const scores = isEdit && studentObj.mock_scores ? studentObj.mock_scores : [];
    scores.forEach((sc) => scoreContainer.appendChild(createMockScoreRowElement(sc)));

    document.getElementById('studentFormModal').classList.remove('hidden');
  }

  function closeStudentModal() {
    document.getElementById('studentFormModal').classList.add('hidden');
  }

  async function refreshAfterStudentChange() {
    invalidateSwrCache('admin_all_students');
    invalidateSwrCache('admin_students_');
    invalidateSwrCache('admin_cal_');
    invalidateSwrCache('admin_tuition_');

    await Promise.all([
      loadStudentsTab({ background: true }),
      loadAllStudentsQuiet({ background: true }),
      loadCalendarData({ background: true })
    ]);
    if (state.autoSync) state.autoSync.refreshBaseline();
  }

  async function submitStudentForm(e) {
    e.preventDefault();
    const studentId = document.getElementById('stIdInput').value.trim();
    const isEdit = Boolean(studentId);

    const fullName = document.getElementById('stFullNameInput').value.trim();
    const grade = Number(document.getElementById('stGradeSelect').value);
    const school = document.getElementById('stSchoolInput').value.trim();
    const parentPhone = document.getElementById('stParentPhoneInput').value.trim();
    const studentPhone = document.getElementById('stStudentPhoneInput').value.trim();
    const address = document.getElementById('stAddressInput').value.trim();
    const username = document.getElementById('stUsernameInput').value.trim().toLowerCase();
    const pin = document.getElementById('stPinInput').value.trim();

    if (!fullName) {
      showToast('Vui lòng nhập họ và tên học sinh.', 'error');
      return;
    }
    if (!username) {
      showToast('Vui lòng nhập tên đăng nhập cho học sinh.', 'error');
      return;
    }
    if (!isEdit && !isValidPin(pin)) {
      showToast('Mật mã ban đầu của học sinh phải gồm đúng 6 chữ số (0-9).', 'error');
      return;
    }

    const schedules = [];
    const schRows = document.querySelectorAll('#scheduleRowsContainer .js-schedule-row');
    for (const r of schRows) {
      const day = Number(r.querySelector('.js-sch-day').value);
      const start = r.querySelector('.js-sch-start').value;
      const end = r.querySelector('.js-sch-end').value;
      if (start >= end) {
        showToast('Giờ kết thúc buổi học phải lớn hơn giờ bắt đầu.', 'error');
        return;
      }
      schedules.push({ day_of_week: day, start_time: start, end_time: end });
    }

    const mockScores = [];
    const scoreRows = document.querySelectorAll('#mockScoreRowsContainer .js-score-row');
    for (const r of scoreRows) {
      const valRaw = r.querySelector('.js-sc-val').value.trim();
      if (valRaw === '') continue;
      const valNum = Number(valRaw);
      if (Number.isNaN(valNum) || valNum < 0 || valNum > 10) {
        showToast('Điểm kiểm tra thử phải từ 0 đến 10.', 'error');
        return;
      }
      mockScores.push({
        score: valNum,
        exam_date: r.querySelector('.js-sc-date').value || null,
        note: r.querySelector('.js-sc-note').value.trim()
      });
    }

    const payload = {
      full_name: fullName,
      grade,
      school,
      parent_phone: parentPhone,
      student_phone: studentPhone,
      address,
      username,
      schedules,
      mock_scores: mockScores
    };
    if (!isEdit) {
      payload.pin = pin;
    }

    const saveBtn = document.getElementById('saveStudentFormBtn');
    try {
      saveBtn.disabled = true;
      const res = await apiRequest(isEdit ? `/admin/students/${studentId}` : '/admin/students', {
        method: isEdit ? 'PUT' : 'POST',
        body: payload
      });
      showToast(res.message, 'success');
      closeStudentModal();
      await refreshAfterStudentChange();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  }

  function renderStudentsList() {
    const container = document.getElementById('studentsListContainer');
    if (state.filteredStudents.length === 0) {
      container.innerHTML = '<div class="empty-state">Không tìm thấy học sinh nào khớp điều kiện lọc.</div>';
      return;
    }

    container.innerHTML = state.filteredStudents
      .map((st) => {
        const schText =
          st.schedules && st.schedules.length > 0
            ? st.schedules
                .map((s) => `${DAY_NAMES[s.day_of_week]} (${s.start_time}-${s.end_time})`)
                .join('; ')
            : 'Chưa xếp lịch cố định';

        const latestScoresText =
          st.mock_scores && st.mock_scores.length > 0
            ? st.mock_scores
                .slice(0, 3)
                .map(
                  (sc) =>
                    `${sc.score}đ${sc.exam_date ? ' (' + formatVietnamDateDisplay(sc.exam_date) + ')' : ''}${
                      sc.note ? ' - ' + sc.note : ''
                    }`
                )
                .join(' | ')
            : 'Chưa có điểm thử';

        return `
          <article class="card">
            <div class="card-header-row">
              <div>
                <h3 class="card-title">${escapeHtml(st.full_name)}</h3>
                <p class="card-meta">Tài khoản: <strong>${escapeHtml(st.username)}</strong> | Chu kỳ hiện tại: <strong>${st.current_sessions_count}/12 buổi</strong></p>
              </div>
              <span class="badge badge-grade">Lớp ${st.grade}</span>
            </div>

            <ul class="info-list">
              <li><strong>Trường đang học:</strong> ${st.school ? escapeHtml(st.school) : 'Chưa cập nhật'}</li>
              <li><strong>SĐT Phụ huynh:</strong> ${st.parent_phone ? escapeHtml(st.parent_phone) : 'Chưa cập nhật'}</li>
              <li><strong>SĐT Học sinh:</strong> ${st.student_phone ? escapeHtml(st.student_phone) : 'Chưa cập nhật'}</li>
              <li><strong>Địa chỉ:</strong> ${st.address ? escapeHtml(st.address) : 'Chưa cập nhật'}</li>
              <li><strong>Lịch học hàng tuần:</strong> ${escapeHtml(schText)}</li>
              <li><strong>Điểm kiểm tra thử:</strong> ${escapeHtml(latestScoresText)}</li>
            </ul>

            <div class="btn-group">
              <button type="button" class="btn btn-primary js-quick-att-student" data-id="${st.id}">Điểm danh</button>
              <button type="button" class="btn btn-secondary js-open-student-scores" data-id="${st.id}">Bảng điểm</button>
              <button type="button" class="btn btn-secondary js-edit-student" data-id="${st.id}">Sửa hồ sơ</button>
              <button type="button" class="btn btn-secondary js-reset-student-pin" data-id="${st.id}" data-name="${escapeHtml(st.full_name)}" data-username="${escapeHtml(st.username)}">
                Đặt lại mật mã
              </button>
              <button type="button" class="btn btn-danger-outline js-delete-student" data-id="${st.id}" data-name="${escapeHtml(st.full_name)}">
                Xóa
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  async function loadStudentsTab({ background = false } = {}) {
    const search = document.getElementById('studentSearchInput').value.trim();
    const grade = document.getElementById('studentGradeFilter').value;
    const school = document.getElementById('studentSchoolFilter').value.trim();

    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (grade) params.set('grade', grade);
    if (school) params.set('school', school);

    const queryStr = params.toString();
    const cacheKey = `admin_students_${queryStr || 'all'}`;
    const endpoint = `/admin/students${queryStr ? '?' + queryStr : ''}`;

    try {
      await swrFetch({
        cacheKey,
        endpoint,
        background,
        onFirstLoadSkeleton: () => {
          document.getElementById('studentsListContainer').innerHTML = renderSkeletonCardsHtml(2);
        },
        onData: (data) => {
          state.filteredStudents = (data && data.students) || [];
          renderStudentsList();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  // =========================================================================
  // 3B. QUAN LY BANG DIEM 5 COT (KTTX | KTGK1 | KTGK2 | KTCK1 | KTCK2)
  // =========================================================================
  function parseScoreDecimalInput(rawVal) {
    if (rawVal === undefined || rawVal === null) return null;
    const cleaned = String(rawVal).trim().replace(/,/g, '.');
    if (!cleaned || !/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0 || num > 10) return null;
    return Math.round(num * 100) / 100;
  }

  function populateScoreStudentSelect(preferredStudentId = '') {
    const sel = document.getElementById('scoreStudentSelect');
    if (!sel) return;

    const dateInput = document.getElementById('scoreDateInput');
    if (dateInput && !dateInput.value) {
      dateInput.value = getVietnamNowParts().date;
    }

    if (state.allStudents.length === 0) {
      state.selectedScoreStudentId = '';
      sel.innerHTML = '<option value="">Chưa có học sinh nào (hãy thêm ở mục Học sinh)</option>';
      return;
    }

    const candidate = preferredStudentId || state.selectedScoreStudentId || sel.value;
    const matched = state.allStudents.find((s) => String(s.id) === String(candidate));
    const chosenId = matched ? String(matched.id) : String(state.allStudents[0].id);
    state.selectedScoreStudentId = chosenId;

    sel.innerHTML = state.allStudents
      .map(
        (s) =>
          `<option value="${s.id}" ${String(s.id) === chosenId ? 'selected' : ''}>${escapeHtml(
            s.full_name
          )} - Lớp ${s.grade}</option>`
      )
      .join('');
  }

  function renderAdminScoreTable() {
    const labelEl = document.getElementById('adminScoreSelectedStudentLabel');
    const container = document.getElementById('adminScoreTableContainer');
    if (!container) return;

    if (!state.selectedScoreStudentId || state.allStudents.length === 0) {
      if (labelEl) labelEl.textContent = 'Bảng điểm hiện tại của học sinh';
      container.innerHTML = '<div class="empty-state">Chưa có học sinh để hiển thị bảng điểm.</div>';
      return;
    }

    const student = state.allStudents.find((s) => String(s.id) === String(state.selectedScoreStudentId));
    if (labelEl && student) {
      labelEl.textContent = `Bảng điểm hiện tại: ${student.full_name} - Lớp ${student.grade}`;
    }

    const grouped = {};
    SCORE_TYPES.forEach((t) => {
      grouped[t.code] = [];
    });

    state.currentStudentScores.forEach((row) => {
      if (grouped[row.score_type]) {
        grouped[row.score_type].push(row);
      }
    });

    const headersHtml = SCORE_TYPES.map((t) => `<th scope="col">${escapeHtml(t.code)}</th>`).join('');
    const cellsHtml = SCORE_TYPES.map((t) => {
      const code = t.code;
      const items = grouped[code];
      if (!items || items.length === 0) {
        return '<td><span class="score-empty-dash">-</span></td>';
      }
      const chips = items
        .map((sc) => {
          const displayScore = formatScoreNumber(sc.score);
          const dateLabel = sc.exam_date ? formatVietnamDateDisplay(String(sc.exam_date).slice(0, 10)) : '';
          const titleHint = `${SCORE_TYPE_LABELS[code] || code}: ${displayScore}${
            dateLabel ? ' - Ngày ' + dateLabel : ''
          }${sc.note ? ' (' + sc.note + ')' : ''}`;
          return `
            <button
              type="button"
              class="score-chip-btn js-admin-score-chip"
              data-score-id="${sc.id}"
              title="${escapeHtml(titleHint)}"
            >
              ${escapeHtml(displayScore)}
            </button>
          `;
        })
        .join('');
      return `<td><div class="score-cell-stack">${chips}</div></td>`;
    }).join('');

    container.innerHTML = `
      <div class="score-table-wrap">
        <table class="score-table" aria-label="Bảng điểm 5 cột của học sinh">
          <thead>
            <tr>${headersHtml}</tr>
          </thead>
          <tbody>
            <tr>${cellsHtml}</tr>
          </tbody>
        </table>
      </div>
    `;
  }

  async function loadAdminStudentScores({ background = false } = {}) {
    const container = document.getElementById('adminScoreTableContainer');
    const studentId = state.selectedScoreStudentId;
    if (!studentId) {
      state.currentStudentScores = [];
      renderAdminScoreTable();
      return;
    }

    const cacheKey = `admin_scores_student_${studentId}`;
    const endpoint = `/admin/scores?student_id=${encodeURIComponent(studentId)}`;

    try {
      await swrFetch({
        cacheKey,
        endpoint,
        background,
        onFirstLoadSkeleton: () => {
          if (container) container.innerHTML = renderSkeletonBarsHtml(2);
        },
        onData: (data) => {
          if (String(state.selectedScoreStudentId) !== String(studentId)) return;
          state.currentStudentScores = (data && data.scores) || [];
          renderAdminScoreTable();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  async function refreshAfterScoreChange(studentId) {
    invalidateSwrCache(`admin_scores_student_${studentId}`);
    await loadAdminStudentScores({ background: true });
    if (state.autoSync) state.autoSync.refreshBaseline();
  }

  async function submitAdminScoreForm(e) {
    e.preventDefault();
    const studentSel = document.getElementById('scoreStudentSelect');
    const typeSel = document.getElementById('scoreTypeSelect');
    const valInput = document.getElementById('scoreValueInput');
    const dateInput = document.getElementById('scoreDateInput');
    const noteInput = document.getElementById('scoreNoteInput');
    const saveBtn = document.getElementById('saveScoreBtn');

    const studentId = Number(studentSel.value);
    const scoreType = typeSel.value;
    const rawScore = valInput.value;
    const parsedScore = parseScoreDecimalInput(rawScore);
    const examDate = dateInput.value.trim() || getVietnamNowParts().date;
    const note = noteInput.value.trim();

    if (!studentId) {
      showToast('Vui lòng chọn học sinh cần nhập điểm.', 'error');
      return;
    }
    if (!SCORE_TYPE_LABELS[scoreType]) {
      showToast('Loại điểm không hợp lệ.', 'error');
      return;
    }
    if (parsedScore === null) {
      showToast('Điểm kiểm tra phải nằm trong khoảng từ 0 đến 10 (tối đa 2 chữ số thập phân).', 'error');
      valInput.focus();
      return;
    }

    try {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Đang lưu điểm...';

      const res = await apiRequest('/admin/scores', {
        method: 'POST',
        body: {
          student_id: studentId,
          score_type: scoreType,
          score: parsedScore,
          exam_date: examDate,
          note
        }
      });

      showToast(res.message || 'Đã lưu điểm kiểm tra.', 'success');
      // Giu nguyen hoc sinh va loai diem dang chon de giao vien nhap lien tiep
      state.selectedScoreStudentId = String(studentId);
      valInput.value = '';
      noteInput.value = '';
      await refreshAfterScoreChange(studentId);
      valInput.focus();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Lưu điểm';
    }
  }

  function openEditScoreModal(scoreId) {
    const sc = state.currentStudentScores.find((item) => Number(item.id) === Number(scoreId));
    if (!sc) return;

    const student = state.allStudents.find((s) => String(s.id) === String(sc.student_id));
    document.getElementById('editScoreModalTitle').textContent = student
      ? `Sửa điểm: ${student.full_name} (Lớp ${student.grade})`
      : 'Chỉnh sửa điểm kiểm tra';

    document.getElementById('editScoreIdInput').value = String(sc.id);
    document.getElementById('editScoreTypeSelect').value = sc.score_type;
    document.getElementById('editScoreValueInput').value = formatScoreNumber(sc.score);
    document.getElementById('editScoreDateInput').value = sc.exam_date
      ? String(sc.exam_date).slice(0, 10)
      : getVietnamNowParts().date;
    document.getElementById('editScoreNoteInput').value = sc.note || '';

    document.getElementById('editScoreModal').classList.remove('hidden');
  }

  function closeEditScoreModal() {
    document.getElementById('editScoreModal').classList.add('hidden');
  }

  async function submitEditScoreForm(e) {
    e.preventDefault();
    const scoreId = Number(document.getElementById('editScoreIdInput').value);
    const scoreType = document.getElementById('editScoreTypeSelect').value;
    const rawVal = document.getElementById('editScoreValueInput').value;
    const parsedScore = parseScoreDecimalInput(rawVal);
    const examDate = document.getElementById('editScoreDateInput').value.trim() || getVietnamNowParts().date;
    const note = document.getElementById('editScoreNoteInput').value.trim();
    const submitBtn = document.getElementById('submitEditScoreBtn');

    if (!scoreId) return;
    if (!SCORE_TYPE_LABELS[scoreType]) {
      showToast('Loại điểm không hợp lệ.', 'error');
      return;
    }
    if (parsedScore === null) {
      showToast('Điểm kiểm tra phải nằm trong khoảng từ 0 đến 10 (tối đa 2 chữ số thập phân).', 'error');
      return;
    }

    try {
      submitBtn.disabled = true;
      const res = await apiRequest(`/admin/scores/${scoreId}`, {
        method: 'PUT',
        body: {
          score_type: scoreType,
          score: parsedScore,
          exam_date: examDate,
          note
        }
      });
      showToast(res.message || 'Đã cập nhật điểm kiểm tra.', 'success');
      closeEditScoreModal();
      await refreshAfterScoreChange(state.selectedScoreStudentId);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
    }
  }

  function confirmDeleteCurrentScore() {
    const scoreId = Number(document.getElementById('editScoreIdInput').value);
    if (!scoreId) return;
    const sc = state.currentStudentScores.find((item) => Number(item.id) === scoreId);
    const scoreLabel = sc
      ? `${formatScoreNumber(sc.score)} (${SCORE_TYPE_LABELS[sc.score_type] || sc.score_type})`
      : 'này';

    openConfirmDialog({
      title: 'Xác nhận xóa điểm',
      message: `Bạn có chắc chắn muốn xóa con điểm ${scoreLabel} khỏi bảng điểm của học sinh?`,
      confirmText: 'Xóa điểm',
      danger: true,
      onConfirm: async () => {
        try {
          const res = await apiRequest(`/admin/scores/${scoreId}`, { method: 'DELETE' });
          showToast(res.message || 'Đã xóa điểm kiểm tra.', 'success');
          closeEditScoreModal();
          await refreshAfterScoreChange(state.selectedScoreStudentId);
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });
  }

  // =========================================================================
  // 4. QUAN LY BAI TAP VE NHA (BTVN) - HO TRO NHIEU ANH DE BAI & NAP LUOI
  // =========================================================================
  const MAX_HW_ATTACHMENTS = 10;

  function renderHwAttachPreviews() {
    const countEl = document.getElementById('hwAttachCount');
    const boxEl = document.getElementById('hwAttachPreviewBox');
    const gridEl = document.getElementById('hwAttachPreviewGrid');

    if (countEl) countEl.textContent = String(state.hwStagedAttachments.length);
    if (!boxEl || !gridEl) return;

    if (state.hwStagedAttachments.length === 0) {
      gridEl.innerHTML = '';
      boxEl.classList.add('hidden');
      return;
    }

    boxEl.classList.remove('hidden');
    gridEl.innerHTML = state.hwStagedAttachments
      .map(
        (item, idx) => `
          <div class="thumb-box">
            <button
              type="button"
              class="thumb-img-btn js-zoom-img"
              data-url="${escapeHtml(item.previewUrl)}"
              data-caption="Ảnh đề bài dự kiến (${idx + 1}/${state.hwStagedAttachments.length})"
            >
              <img class="thumb-img" src="${escapeHtml(item.previewUrl)}" alt="Ảnh đề bài ${idx + 1}">
            </button>
            <button
              type="button"
              class="thumb-delete-btn js-remove-hw-staged-attach"
              data-index="${idx}"
            >
              Xóa ảnh ${idx + 1}
            </button>
          </div>
        `
      )
      .join('');
  }

  function clearHwAttachment() {
    for (const item of state.hwStagedAttachments) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    state.hwStagedAttachments = [];
    renderHwAttachPreviews();
  }

  function removeHwStagedAttachmentAt(idx) {
    const i = Number(idx);
    if (i < 0 || i >= state.hwStagedAttachments.length) return;
    const removed = state.hwStagedAttachments.splice(i, 1)[0];
    if (removed && removed.previewUrl) {
      URL.revokeObjectURL(removed.previewUrl);
    }
    renderHwAttachPreviews();
  }

  function openCreateHomeworkModal() {
    document.getElementById('createHomeworkForm').reset();
    clearHwAttachment();

    const nowDt = new Date(Date.now() + 3 * 24 * 3600 * 1000);
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    const parts = {};
    for (const p of formatter.formatToParts(nowDt)) parts[p.type] = p.value;
    document.getElementById('hwDueAtInput').value = `${parts.year}-${parts.month}-${parts.day}T21:00`;

    document.getElementById('hwTargetTypeSelect').value = 'grade';
    document.getElementById('hwTargetGradeGroup').classList.remove('hidden');
    document.getElementById('hwTargetCustomGroup').classList.add('hidden');

    const checklist = document.getElementById('hwCustomStudentsChecklist');
    if (state.allStudents.length === 0) {
      checklist.innerHTML = '<p class="card-meta">Chưa có học sinh nào trên hệ thống.</p>';
    } else {
      checklist.innerHTML = state.allStudents
        .map(
          (st) => `
            <label class="checkbox-row">
              <input type="checkbox" class="js-hw-student-check" value="${st.id}">
              <span>${escapeHtml(st.full_name)} - Lớp ${st.grade}</span>
            </label>
          `
        )
        .join('');
    }

    document.getElementById('createHomeworkModal').classList.remove('hidden');
  }

  function closeCreateHomeworkModal() {
    clearHwAttachment();
    document.getElementById('createHomeworkModal').classList.add('hidden');
  }

  async function handleHwAttachFiles(fileList) {
    if (!fileList || fileList.length === 0) return;

    const remainingSlots = MAX_HW_ATTACHMENTS - state.hwStagedAttachments.length;
    if (remainingSlots <= 0) {
      showToast(`Mỗi bài tập chỉ đính kèm tối đa ${MAX_HW_ATTACHMENTS} ảnh đề bài.`, 'error');
      return;
    }

    const picked = Array.from(fileList);
    if (picked.length > remainingSlots) {
      showToast(`Chỉ thêm được tối đa ${remainingSlots} ảnh nữa (giới hạn ${MAX_HW_ATTACHMENTS} ảnh/bài).`, 'info');
    }

    const toProcess = picked.slice(0, remainingSlots);
    let addedCount = 0;

    for (const rawFile of toProcess) {
      try {
        const compressed = await compressImageFile(rawFile, { maxSide: 1280, quality: 0.78 });
        state.hwStagedAttachments.push({
          file: compressed,
          previewUrl: URL.createObjectURL(compressed)
        });
        addedCount += 1;
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    if (addedCount > 0) {
      renderHwAttachPreviews();
      showToast(`Đã thêm ${addedCount} ảnh đề bài (tổng ${state.hwStagedAttachments.length}/${MAX_HW_ATTACHMENTS} ảnh).`, 'success');
    }
  }

  async function refreshAfterHomeworkChange() {
    invalidateSwrCache('admin_homeworks_');
    invalidateSwrCache('admin_submissions_');
    await Promise.all([
      loadAdminHomeworks({ background: true }),
      loadAdminSubmissions({ background: true })
    ]);
    if (state.autoSync) state.autoSync.refreshBaseline();
  }

  async function submitCreateHomework(e) {
    e.preventDefault();
    const title = document.getElementById('hwTitleInput').value.trim();
    const description = document.getElementById('hwDescInput').value.trim();
    const dueAt = document.getElementById('hwDueAtInput').value.trim();
    const targetType = document.getElementById('hwTargetTypeSelect').value;
    const targetGrade = document.getElementById('hwTargetGradeSelect').value;
    const submitBtn = document.getElementById('submitCreateHwBtn');

    const formData = new FormData();
    formData.append('title', title);
    formData.append('description', description);
    formData.append('due_at', dueAt);
    formData.append('target_type', targetType);

    if (targetType === 'grade') {
      formData.append('target_grade', targetGrade);
    } else {
      const checkedIds = Array.from(document.querySelectorAll('.js-hw-student-check:checked')).map((el) =>
        Number(el.value)
      );
      if (checkedIds.length === 0) {
        showToast('Vui lòng đánh dấu chọn ít nhất một học sinh.', 'error');
        return;
      }
      formData.append('student_ids', JSON.stringify(checkedIds));
    }

    for (const item of state.hwStagedAttachments) {
      formData.append('images', item.file);
    }

    try {
      submitBtn.disabled = true;
      submitBtn.textContent =
        state.hwStagedAttachments.length > 0 ? 'Đang tải ảnh & giao bài...' : 'Đang giao bài...';
      const res = await apiRequest('/admin/homeworks', {
        method: 'POST',
        body: formData
      });
      showToast(res.message, 'success');
      closeCreateHomeworkModal();
      await refreshAfterHomeworkChange();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Giao bài tập';
    }
  }

  function renderAdminHomeworksSummary() {
    const hwFilterSel = document.getElementById('subFilterHomework');
    const currentVal = hwFilterSel.value;
    hwFilterSel.innerHTML =
      '<option value="">Tất cả bài tập</option>' +
      state.homeworksList
        .map(
          (h) =>
            `<option value="${h.id}" ${String(h.id) === String(currentVal) ? 'selected' : ''}>${escapeHtml(
              h.title
            )}</option>`
        )
        .join('');

    const listEl = document.getElementById('adminHomeworksSummaryList');
    if (state.homeworksList.length === 0) {
      listEl.innerHTML = '<p class="card-meta">Chưa có bài tập về nhà nào được tạo.</p>';
      return;
    }

    listEl.innerHTML = state.homeworksList
      .map((h) => {
        const scopeLabel =
          h.target_type === 'grade' ? `Khối Lớp ${h.target_grade}` : 'Nhóm học sinh chọn riêng';
        const attCount = Number(h.attachment_count || (h.has_attachment ? 1 : 0));
        return `
          <div class="card">
            <div class="card-header-row">
              <div>
                <strong>${escapeHtml(h.title)}</strong>
                <p class="card-meta">Đối tượng: ${scopeLabel} | Hạn nộp: ${escapeHtml(formatVietnamDateTimeDisplay(h.due_at))} (UTC+7)</p>
              </div>
              <div class="btn-group">
                <span class="badge badge-danger">Chưa nộp: ${h.pending_count}</span>
                <span class="badge badge-warning">Chờ chấm: ${h.submitted_count}</span>
                <span class="badge badge-success">Đã kiểm tra: ${h.reviewed_count}</span>
              </div>
            </div>
            <div class="btn-group">
              <button type="button" class="btn btn-secondary js-filter-by-hw" data-id="${h.id}">Xem bài nộp đợt này</button>
              ${
                attCount > 0
                  ? `<button type="button" class="btn btn-secondary js-preview-hw-attachment" data-id="${h.id}" data-title="${escapeHtml(h.title)}">${
                      attCount > 1 ? `Xem ảnh đề (${attCount} ảnh)` : 'Xem ảnh đề'
                    }</button>`
                  : ''
              }
              <button type="button" class="btn btn-danger-outline js-delete-hw" data-id="${h.id}" data-title="${escapeHtml(h.title)}">Xóa BTVN</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  async function loadAdminHomeworks({ background = false } = {}) {
    try {
      await swrFetch({
        cacheKey: 'admin_homeworks_summary',
        endpoint: '/admin/homeworks',
        background,
        onFirstLoadSkeleton: () => {
          document.getElementById('adminHomeworksSummaryList').innerHTML = renderSkeletonBarsHtml(2);
        },
        onData: (data) => {
          state.homeworksList = (data && data.homeworks) || [];
          renderAdminHomeworksSummary();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  function getSubmissionBadgeHtml(status) {
    if (status === 'reviewed') return '<span class="badge badge-success">Đã kiểm tra</span>';
    if (status === 'submitted') return '<span class="badge badge-warning">Đã nộp - chờ kiểm tra</span>';
    return '<span class="badge badge-danger">Chưa nộp</span>';
  }

  function renderSubmissionImagesHtml(images, studentName, hwTitle, targetId) {
    if (!images || images.length === 0) {
      return '<p class="card-meta">Học sinh chưa tải ảnh bài làm lên.</p>';
    }
    return `
      <div class="sub-image-grid">
        ${images
          .map((img, idx) => {
            const hasAnnotated = Boolean(img.annotated_image_url);
            const showOriginal = !hasAnnotated || state.adminOriginalViewImageIds.has(Number(img.id));
            const annotatedVersionedUrl = hasAnnotated
              ? buildVersionedImageUrl(img.annotated_image_url, img.updated_at || img.annotated_at)
              : '';
            const displayUrl = showOriginal ? img.image_url : annotatedVersionedUrl;
            const versionLabel = hasAnnotated
              ? showOriginal
                ? 'Đang xem: Ảnh gốc'
                : 'Đã có bản chấm'
              : 'Ảnh gốc học sinh';
            const badgeClass = hasAnnotated
              ? showOriginal
                ? 'badge-neutral'
                : 'badge-success'
              : 'badge-neutral';
            const captionText = `${studentName} - ${hwTitle} (Ảnh ${idx + 1}${
              hasAnnotated ? (showOriginal ? ' - Ảnh gốc' : ' - Ảnh đã chấm') : ''
            })`;

            return `
              <div class="sub-image-card ${hasAnnotated ? 'is-annotated' : ''}">
                <button
                  type="button"
                  class="sub-image-preview-btn js-zoom-img"
                  data-url="${escapeHtml(displayUrl)}"
                  data-caption="${escapeHtml(captionText)}"
                >
                  <img
                    class="sub-image-preview-el"
                    src="${escapeHtml(displayUrl)}"
                    alt="Ảnh bài làm ${idx + 1}"
                    loading="lazy"
                    decoding="async"
                  >
                </button>
                <div class="sub-image-meta">
                  <span class="badge ${badgeClass}">${versionLabel}</span>
                  ${
                    hasAnnotated
                      ? `<button
                           type="button"
                           class="btn btn-secondary sub-image-btn js-toggle-admin-sub-img-ver"
                           data-target-id="${targetId}"
                           data-image-id="${img.id}"
                         >
                           ${showOriginal ? 'Xem ảnh đã chấm' : 'Xem ảnh gốc'}
                         </button>`
                      : ''
                  }
                  <button
                    type="button"
                    class="btn btn-primary sub-image-btn js-open-annotator"
                    data-target-id="${targetId}"
                    data-image-id="${img.id}"
                  >
                    Chấm / Vẽ trên ảnh
                  </button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderAdminSubmissionsList() {
    const listEl = document.getElementById('adminSubmissionsList');
    const activeEl = document.activeElement;
    if (activeEl && activeEl.classList && activeEl.classList.contains('js-comment-textarea')) {
      // Neu giao vien dang go nhan xet do tay thi khong ghi de DOM luc dong bo nen
      return;
    }

    if (state.submissionsList.length === 0) {
      listEl.innerHTML = '<div class="empty-state">Không có bài nộp nào khớp bộ lọc hiện tại.</div>';
      return;
    }

    listEl.innerHTML = state.submissionsList
      .map((sub) => {
        const tid = Number(sub.target_id);
        const isExpanded = state.expandedSubmissionIds.has(tid);
        const cachedImgs = state.submissionImagesCache.get(tid);
        const draftVal = state.commentDrafts.has(tid)
          ? state.commentDrafts.get(tid)
          : sub.teacher_comment || '';
        const annotatedCount = Number(sub.annotated_count || 0);
        const annotatedBadgeHtml =
          annotatedCount > 0
            ? `<span class="badge badge-grade">Đã chấm ${annotatedCount}/${sub.image_count} ảnh</span>`
            : '';

        const imagesSectionHtml =
          sub.image_count > 0
            ? `<div class="form-group">
                 <button type="button" class="btn btn-secondary js-toggle-sub-images" data-target-id="${tid}" data-count="${sub.image_count}">
                   ${isExpanded ? 'Ẩn ảnh bài nộp' : `Xem ảnh bài nộp (${sub.image_count} ảnh)`}
                 </button>
                 <div id="admin-sub-imgs-${tid}" class="${isExpanded ? '' : 'hidden'}">
                   ${
                     isExpanded
                       ? cachedImgs
                         ? renderSubmissionImagesHtml(cachedImgs, sub.student_name, sub.homework_title, tid)
                         : renderSkeletonCardsHtml(1)
                       : ''
                   }
                 </div>
               </div>`
            : '<p class="card-meta">Học sinh chưa tải ảnh bài làm lên.</p>';

        return `
          <article class="card" data-sub-target-id="${tid}">
            <div class="card-header-row">
              <div>
                <h4 class="card-title">${escapeHtml(sub.student_name)} (Lớp ${sub.student_grade}) - ${escapeHtml(sub.homework_title)}</h4>
                <p class="card-meta">
                  Hạn nộp: ${escapeHtml(formatVietnamDateTimeDisplay(sub.due_at))} (UTC+7) |
                  Thời gian nộp: <strong>${sub.submitted_at ? escapeHtml(formatVietnamDateTimeDisplay(sub.submitted_at)) + ' (UTC+7)' : 'Chưa nộp'}</strong>
                </p>
              </div>
              <div class="btn-group">
                ${annotatedBadgeHtml}
                ${getSubmissionBadgeHtml(sub.status)}
              </div>
            </div>

            ${imagesSectionHtml}

            <div class="form-group">
              <label class="form-label" for="comment-input-${tid}">Nhận xét của giáo viên</label>
              <textarea
                id="comment-input-${tid}"
                data-target-id="${tid}"
                class="form-control js-comment-textarea"
                placeholder="Nhập nhận xét bài làm cho học sinh..."
              >${escapeHtml(draftVal)}</textarea>
            </div>

            <div class="btn-group">
              <button type="button" class="btn btn-primary js-review-submission" data-target-id="${tid}" data-action="review">
                Đánh dấu đã kiểm tra & Lưu nhận xét
              </button>
              ${
                sub.status === 'reviewed'
                  ? `<button type="button" class="btn btn-secondary js-review-submission" data-target-id="${tid}" data-action="unlock">Mở khóa cho học sinh nộp lại</button>`
                  : ''
              }
            </div>
          </article>
        `;
      })
      .join('');
  }

  async function fetchAndRenderSubmissionImages(tid, showSkeleton = false) {
    const wrap = document.getElementById(`admin-sub-imgs-${tid}`);
    const subMeta = state.submissionsList.find((s) => Number(s.target_id) === tid);
    const stName = subMeta ? subMeta.student_name : '';
    const hwTitle = subMeta ? subMeta.homework_title : '';

    try {
      if (showSkeleton && wrap) {
        wrap.innerHTML = renderSkeletonCardsHtml(1);
      }
      const data = await apiRequest(`/admin/homeworks/submissions/${tid}`);
      const imgs = (data && data.submission && data.submission.images) || [];
      state.submissionImagesCache.set(tid, imgs);
      const liveWrap = document.getElementById(`admin-sub-imgs-${tid}`);
      if (state.expandedSubmissionIds.has(tid) && liveWrap) {
        liveWrap.innerHTML = renderSubmissionImagesHtml(imgs, stName, hwTitle, tid);
      }
    } catch (err) {
      if (wrap && showSkeleton) {
        wrap.innerHTML = `<p class="card-meta">${escapeHtml(err.message)}</p>`;
      }
    }
  }

  async function toggleSubmissionImages(targetId, imageCount) {
    const tid = Number(targetId);
    const wrap = document.getElementById(`admin-sub-imgs-${tid}`);
    const btn = document.querySelector(`.js-toggle-sub-images[data-target-id="${tid}"]`);
    if (!wrap) return;

    if (state.expandedSubmissionIds.has(tid)) {
      state.expandedSubmissionIds.delete(tid);
      wrap.classList.add('hidden');
      if (btn) btn.textContent = `Xem ảnh bài nộp (${imageCount} ảnh)`;
      return;
    }

    state.expandedSubmissionIds.add(tid);
    wrap.classList.remove('hidden');
    if (btn) btn.textContent = 'Ẩn ảnh bài nộp';

    await fetchAndRenderSubmissionImages(tid, true);
  }

  async function loadAdminSubmissions({ background = false } = {}) {
    const homeworkId = document.getElementById('subFilterHomework').value;
    const grade = document.getElementById('subFilterGrade').value;
    const studentId = document.getElementById('subFilterStudent').value;
    const status = document.getElementById('subFilterStatus').value;

    const params = new URLSearchParams();
    if (homeworkId) params.set('homework_id', homeworkId);
    if (grade) params.set('grade', grade);
    if (studentId) params.set('student_id', studentId);
    if (status) params.set('status', status);

    const qs = params.toString();
    const cacheKey = `admin_submissions_${qs || 'all'}`;
    const endpoint = `/admin/homeworks/submissions${qs ? '?' + qs : ''}`;

    try {
      await swrFetch({
        cacheKey,
        endpoint,
        background,
        onFirstLoadSkeleton: () => {
          document.getElementById('adminSubmissionsList').innerHTML = renderSkeletonCardsHtml(2);
        },
        onData: (data) => {
          state.submissionsList = (data && data.submissions) || [];
          renderAdminSubmissionsList();
          // Dong bo ngam danh sach anh cho cac o bai nop giao vien dang mo xo xuong ma khong lam chop trang
          const visibleIds = new Set(state.submissionsList.map((s) => Number(s.target_id)));
          state.expandedSubmissionIds.forEach((tid) => {
            if (visibleIds.has(tid)) {
              fetchAndRenderSubmissionImages(tid, false);
            }
          });
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  // =========================================================================
  // 5. QUAN LY TAI LIEU HOC TAP (4 MUC LOP 6, 7, 8, 9 - NAP LUOI ANH XEM TRUOC)
  // =========================================================================
  function renderAdminMaterialsList() {
    const container = document.getElementById('adminMaterialsList');
    if (state.materialsList.length === 0) {
      container.innerHTML = `<div class="empty-state">Chưa có tài liệu nào trong Mục Lớp ${state.materialGrade}.</div>`;
      return;
    }

    container.innerHTML = state.materialsList
      .map((mat) => {
        const isImg = mat.file_type === 'image';
        const isPdf = mat.file_type === 'pdf';
        return `
          <article class="card">
            <div class="card-header-row">
              <div>
                <h3 class="card-title">${escapeHtml(mat.note)}</h3>
                <p class="card-meta">
                  Định dạng: <strong>${escapeHtml((mat.file_ext || '').toUpperCase())}</strong> |
                  Dung lượng: ${escapeHtml(formatFileSize(mat.file_size))} |
                  Đăng lúc: ${escapeHtml(formatVietnamDateTimeDisplay(mat.created_at))}
                </p>
              </div>
              <span class="badge badge-grade">Lớp ${mat.grade}</span>
            </div>
            <div class="btn-group">
              ${
                isImg
                  ? `<button type="button" class="btn btn-secondary js-preview-admin-material" data-id="${mat.id}" data-note="${escapeHtml(mat.note)}">Xem trước ảnh</button>`
                  : ''
              }
              ${
                isPdf
                  ? `<button type="button" class="btn btn-secondary js-view-pdf-material" data-id="${mat.id}">Xem trực tiếp PDF</button>`
                  : ''
              }
              <button type="button" class="btn btn-primary js-download-material" data-id="${mat.id}">
                Tải về máy (${escapeHtml(mat.file_ext)})
              </button>
              <button type="button" class="btn btn-secondary js-edit-material" data-id="${mat.id}">Sửa ghi chú</button>
              <button type="button" class="btn btn-danger-outline js-delete-material" data-id="${mat.id}" data-note="${escapeHtml(mat.note)}">
                Xóa tài liệu
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  async function loadAdminMaterials({ background = false } = {}) {
    const search = document.getElementById('adminMaterialSearchInput').value.trim();
    const params = new URLSearchParams({ grade: String(state.materialGrade) });
    if (search) params.set('search', search);

    const qs = params.toString();
    const cacheKey = `admin_materials_${qs}`;
    const endpoint = `/materials?${qs}`;

    try {
      await swrFetch({
        cacheKey,
        endpoint,
        background,
        onFirstLoadSkeleton: () => {
          document.getElementById('adminMaterialsList').innerHTML = renderSkeletonBarsHtml(3);
        },
        onData: (data) => {
          state.materialsList = (data && data.materials) || [];
          renderAdminMaterialsList();
        }
      });
    } catch (err) {
      if (!background) showToast(err.message, 'error');
    }
  }

  async function previewAdminMaterialImage(materialId, noteText, btnEl) {
    const id = Number(materialId);
    if (state.materialDetailCache.has(id)) {
      const cached = state.materialDetailCache.get(id);
      if (cached && cached.file_url) {
        openImageLightbox(cached.file_url, noteText || cached.note);
        return;
      }
    }
    try {
      if (btnEl) btnEl.disabled = true;
      const data = await apiRequest(`/materials/${id}`);
      if (data && data.material && data.material.file_url) {
        state.materialDetailCache.set(id, data.material);
        openImageLightbox(data.material.file_url, noteText || data.material.note);
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  function showHomeworkAttachmentsPreview(homeworkObj, fallbackTitle) {
    const titleText = (homeworkObj && homeworkObj.title) || fallbackTitle || 'Bài tập về nhà';
    const list =
      homeworkObj && Array.isArray(homeworkObj.attachments) && homeworkObj.attachments.length > 0
        ? homeworkObj.attachments
        : homeworkObj && homeworkObj.attachment_url
          ? [{ id: 0, image_url: homeworkObj.attachment_url }]
          : [];

    if (list.length === 0) {
      showToast('Bài tập này không có ảnh đề bài đính kèm.', 'info');
      return;
    }

    if (list.length === 1) {
      openImageLightbox(list[0].image_url, `Ảnh đề: ${titleText}`);
      return;
    }

    document.getElementById('hwAttachmentsModalTitle').textContent = `Ảnh đề bài (${list.length} ảnh): ${titleText}`;
    document.getElementById('hwAttachmentsModalGrid').innerHTML = list
      .map(
        (att, idx) => `
          <div class="thumb-box">
            <button
              type="button"
              class="thumb-img-btn js-zoom-img"
              data-url="${escapeHtml(att.image_url)}"
              data-caption="Ảnh đề ${idx + 1}/${list.length}: ${escapeHtml(titleText)}"
            >
              <img class="thumb-img" src="${escapeHtml(att.image_url)}" alt="Ảnh đề ${idx + 1}" loading="lazy" decoding="async">
            </button>
          </div>
        `
      )
      .join('');
    document.getElementById('hwAttachmentsModal').classList.remove('hidden');
  }

  async function previewAdminHomeworkAttachment(homeworkId, titleText, btnEl) {
    const id = Number(homeworkId);
    if (state.hwDetailCache.has(id)) {
      const cached = state.hwDetailCache.get(id);
      if (cached) {
        showHomeworkAttachmentsPreview(cached, titleText);
        return;
      }
    }
    try {
      if (btnEl) btnEl.disabled = true;
      const data = await apiRequest(`/admin/homeworks/${id}`);
      if (data && data.homework) {
        state.hwDetailCache.set(id, data.homework);
        showHomeworkAttachmentsPreview(data.homework, titleText);
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  // --- Gan su kien toan trang ---
  function bindEvents() {
    sanitizeNumericPinInput(document.getElementById('stPinInput'));
    sanitizeNumericPinInput(document.getElementById('resetPinNewInput'));

    // Luu tam ban nhap nhan xet giao vien de khong bi mat khi dong bo nen
    document.body.addEventListener('input', (e) => {
      if (e.target && e.target.classList && e.target.classList.contains('js-comment-textarea')) {
        const tid = Number(e.target.dataset.targetId);
        if (tid) {
          state.commentDrafts.set(tid, e.target.value);
        }
      }
    });

    // Lich day
    document.getElementById('calModeWeekBtn').addEventListener('click', () => {
      state.calendarMode = 'week';
      loadCalendarData();
    });
    document.getElementById('calModeMonthBtn').addEventListener('click', () => {
      state.calendarMode = 'month';
      loadCalendarData();
    });
    document.getElementById('calPrevBtn').addEventListener('click', () => {
      shiftCalendarAnchor(-1);
      loadCalendarData();
    });
    document.getElementById('calNextBtn').addEventListener('click', () => {
      shiftCalendarAnchor(1);
      loadCalendarData();
    });
    document.getElementById('calTodayBtn').addEventListener('click', () => {
      state.calendarAnchorDate = getVietnamNowParts().date;
      loadCalendarData();
    });

    document.getElementById('openQuickAttendanceBtn').addEventListener('click', () => {
      openNewAttendanceModal();
    });

    // Modal diem danh
    document.getElementById('closeAttendanceModalBtn').addEventListener('click', closeAttendanceModal);
    document.getElementById('cancelAttendanceModalBtn').addEventListener('click', closeAttendanceModal);
    document.getElementById('attCustomTimeCheckbox').addEventListener('change', (e) => {
      document.getElementById('attDatetimeGroup').classList.toggle('hidden', !e.target.checked);
      updateAttendanceAutoTimeSummary();
    });
    document.getElementById('attStudentSelect').addEventListener('change', (e) => {
      const dtVal = document.getElementById('attDatetimeInput').value || getVietnamNowParts().datetimeLocal;
      syncAttendanceScheduleOptions(e.target.value, '', dtVal.slice(0, 10));
    });
    document.getElementById('attScheduleSlotSelect').addEventListener('change', () => {
      updateAttendanceAutoTimeSummary();
    });
    document.getElementById('attScheduleSlotInput').addEventListener('input', () => {
      updateAttendanceAutoTimeSummary();
    });
    document.getElementById('attDatetimeInput').addEventListener('change', () => {
      updateAttendanceAutoTimeSummary();
    });

    const attCam = document.getElementById('attCameraInput');
    const attGal = document.getElementById('attGalleryInput');
    document.getElementById('attTakePhotoBtn').addEventListener('click', () => {
      attCam.value = '';
      attCam.click();
    });
    document.getElementById('attPickGalleryBtn').addEventListener('click', () => {
      attGal.value = '';
      attGal.click();
    });
    attCam.addEventListener('change', (e) => handleAttendanceFileChosen(e.target.files));
    attGal.addEventListener('change', (e) => handleAttendanceFileChosen(e.target.files));

    document.getElementById('attZoomPreviewBtn').addEventListener('click', () => {
      if (state.attPreviewUrl) {
        openImageLightbox(state.attPreviewUrl, 'Ảnh minh chứng buổi học');
      }
    });
    document.getElementById('attRemoveImageBtn').addEventListener('click', () => {
      if (state.attPreviewUrl && state.attPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(state.attPreviewUrl);
      }
      state.attCompressedFile = null;
      state.attPreviewUrl = '';
      state.attRemoveExistingImage = true;
      updateAttendancePreviewUi();
    });

    document.getElementById('attendanceForm').addEventListener('submit', submitAttendanceForm);

    document.getElementById('deleteAttendanceSessionBtn').addEventListener('click', () => {
      const sessId = document.getElementById('attSessionIdInput').value;
      if (!sessId) return;
      openConfirmDialog({
        title: 'Xóa buổi điểm danh',
        message: 'Bạn có chắc chắn muốn xóa buổi điểm danh và ảnh minh chứng này?',
        confirmText: 'Xóa buổi học',
        danger: true,
        onConfirm: async () => {
          try {
            const res = await apiRequest(`/admin/attendance/${sessId}`, { method: 'DELETE' });
            showToast(res.message, 'success');
            closeAttendanceModal();
            await refreshAfterAttendanceChange();
          } catch (err) {
            showToast(err.message, 'error');
          }
        }
      });
    });

    // Chu ky 12 buoi
    document.getElementById('tuitionFilterAllBtn').addEventListener('click', () => {
      state.tuitionFilter = 'all';
      loadTuitionStats();
    });
    document.getElementById('tuitionFilterDueBtn').addEventListener('click', () => {
      state.tuitionFilter = 'due';
      loadTuitionStats();
    });
    const closeTuitionDetail = () => {
      state.activeTuitionDetailStudentId = null;
      document.getElementById('studentTuitionDetailModal').classList.add('hidden');
    };
    document.getElementById('closeTuitionDetailModalBtn').addEventListener('click', closeTuitionDetail);
    document.getElementById('closeTuitionDetailFooterBtn').addEventListener('click', closeTuitionDetail);

    // Quan ly hoc sinh
    document.getElementById('openAddStudentBtn').addEventListener('click', () => openStudentModal(null));
    document.getElementById('closeStudentFormModalBtn').addEventListener('click', closeStudentModal);
    document.getElementById('cancelStudentFormBtn').addEventListener('click', closeStudentModal);
    document.getElementById('addScheduleRowBtn').addEventListener('click', () => {
      const row = createScheduleRowElement();
      document.getElementById('scheduleRowsContainer').appendChild(row);
      row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    document.getElementById('addMockScoreRowBtn').addEventListener('click', () => {
      const row = createMockScoreRowElement();
      document.getElementById('mockScoreRowsContainer').appendChild(row);
      row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    document.getElementById('studentForm').addEventListener('submit', submitStudentForm);

    document.getElementById('applyStudentFilterBtn').addEventListener('click', () => loadStudentsTab());
    document.getElementById('studentGradeFilter').addEventListener('change', () => loadStudentsTab());
    document.getElementById('studentSearchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadStudentsTab();
      }
    });

    // Modal dat lai mat ma 6 so
    const hideResetPinModal = () => document.getElementById('resetStudentPinModal').classList.add('hidden');
    document.getElementById('closeResetPinModalBtn').addEventListener('click', hideResetPinModal);
    document.getElementById('cancelResetPinBtn').addEventListener('click', hideResetPinModal);

    // Bang diem 5 cot
    document.getElementById('scoreStudentSelect').addEventListener('change', (e) => {
      state.selectedScoreStudentId = e.target.value;
      loadAdminStudentScores({ background: false });
    });
    document.getElementById('adminScoreEntryForm').addEventListener('submit', submitAdminScoreForm);
    document.getElementById('closeEditScoreModalBtn').addEventListener('click', closeEditScoreModal);
    document.getElementById('cancelEditScoreBtn').addEventListener('click', closeEditScoreModal);
    document.getElementById('editScoreForm').addEventListener('submit', submitEditScoreForm);
    document.getElementById('deleteScoreBtn').addEventListener('click', confirmDeleteCurrentScore);
    document.getElementById('resetStudentPinForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const studentId = document.getElementById('resetPinStudentIdInput').value;
      const newPin = document.getElementById('resetPinNewInput').value.trim();
      const btn = document.getElementById('confirmResetPinBtn');

      if (!isValidPin(newPin)) {
        showToast('Mật mã mới phải gồm đúng 6 chữ số (0-9).', 'error');
        return;
      }

      try {
        btn.disabled = true;
        const res = await apiRequest(`/admin/students/${studentId}/reset-pin`, {
          method: 'POST',
          body: { newPin }
        });
        showToast(res.message, 'success');
        hideResetPinModal();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // BTVN
    document.getElementById('openCreateHomeworkBtn').addEventListener('click', openCreateHomeworkModal);
    document.getElementById('closeCreateHwModalBtn').addEventListener('click', closeCreateHomeworkModal);
    document.getElementById('cancelCreateHwBtn').addEventListener('click', closeCreateHomeworkModal);
    document.getElementById('hwTargetTypeSelect').addEventListener('change', (e) => {
      const isGrade = e.target.value === 'grade';
      document.getElementById('hwTargetGradeGroup').classList.toggle('hidden', !isGrade);
      document.getElementById('hwTargetCustomGroup').classList.toggle('hidden', isGrade);
    });

    const hwCam = document.getElementById('hwAttachCameraInput');
    const hwGal = document.getElementById('hwAttachGalleryInput');
    document.getElementById('hwAttachCameraBtn').addEventListener('click', () => {
      hwCam.value = '';
      hwCam.click();
    });
    document.getElementById('hwAttachGalleryBtn').addEventListener('click', () => {
      hwGal.value = '';
      hwGal.click();
    });
    hwCam.addEventListener('change', (e) => handleHwAttachFiles(e.target.files));
    hwGal.addEventListener('change', (e) => handleHwAttachFiles(e.target.files));
    document.getElementById('hwRemoveAttachBtn').addEventListener('click', clearHwAttachment);

    const hideHwAttachmentsModal = () => document.getElementById('hwAttachmentsModal').classList.add('hidden');
    document.getElementById('closeHwAttachmentsModalBtn').addEventListener('click', hideHwAttachmentsModal);
    document.getElementById('closeHwAttachmentsFooterBtn').addEventListener('click', hideHwAttachmentsModal);

    document.getElementById('createHomeworkForm').addEventListener('submit', submitCreateHomework);
    document.getElementById('applySubmissionFilterBtn').addEventListener('click', () => loadAdminSubmissions());

    // Tai lieu hoc tap
    document.querySelectorAll('#adminMaterialGradeTabs .grade-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.materialGrade = Number(btn.dataset.grade);
        document
          .querySelectorAll('#adminMaterialGradeTabs .grade-tab-btn')
          .forEach((b) => b.classList.toggle('active', b === btn));
        loadAdminMaterials();
      });
    });

    document.getElementById('adminMaterialSearchBtn').addEventListener('click', () => loadAdminMaterials());
    document.getElementById('adminMaterialSearchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadAdminMaterials();
      }
    });

    const hideUploadMat = () => document.getElementById('uploadMaterialModal').classList.add('hidden');
    document.getElementById('openUploadMaterialBtn').addEventListener('click', () => {
      document.getElementById('uploadMaterialForm').reset();
      document.getElementById('matGradeSelect').value = String(state.materialGrade);
      document.getElementById('uploadMaterialModal').classList.remove('hidden');
    });
    document.getElementById('closeUploadMaterialBtn').addEventListener('click', hideUploadMat);
    document.getElementById('cancelUploadMaterialBtn').addEventListener('click', hideUploadMat);

    document.getElementById('uploadMaterialForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const grade = document.getElementById('matGradeSelect').value;
      const note = document.getElementById('matNoteInput').value.trim();
      const fileInput = document.getElementById('matFileInput');
      const rawFile = fileInput.files && fileInput.files[0];
      const submitBtn = document.getElementById('submitUploadMaterialBtn');

      if (!note) {
        showToast('Vui lòng nhập ghi chú tên tài liệu.', 'error');
        return;
      }

      let detected;
      try {
        detected = validateMaterialInputFile(rawFile);
      } catch (err) {
        showToast(err.message, 'error');
        return;
      }

      try {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang tải tệp lên...';

        let uploadFile = rawFile;
        if (detected.isImage) {
          uploadFile = await compressImageFile(rawFile, { maxSide: 1280, quality: 0.8 });
        }

        const formData = new FormData();
        formData.append('grade', grade);
        formData.append('note', note);
        formData.append('file', uploadFile);

        const res = await apiRequest('/materials', { method: 'POST', body: formData });
        showToast(res.message, 'success');
        hideUploadMat();

        state.materialGrade = Number(grade);
        document
          .querySelectorAll('#adminMaterialGradeTabs .grade-tab-btn')
          .forEach((b) => b.classList.toggle('active', Number(b.dataset.grade) === state.materialGrade));

        invalidateSwrCache('admin_materials_');
        await loadAdminMaterials({ background: true });
        if (state.autoSync) state.autoSync.refreshBaseline();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Tải tài liệu lên';
      }
    });

    const hideEditMat = () => document.getElementById('editMaterialModal').classList.add('hidden');
    document.getElementById('closeEditMaterialBtn').addEventListener('click', hideEditMat);
    document.getElementById('cancelEditMaterialBtn').addEventListener('click', hideEditMat);
    document.getElementById('editMaterialForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = Number(document.getElementById('editMatIdInput').value);
      const grade = Number(document.getElementById('editMatGradeSelect').value);
      const note = document.getElementById('editMatNoteInput').value.trim();
      const btn = document.getElementById('submitEditMaterialBtn');

      try {
        btn.disabled = true;
        const res = await apiRequest(`/materials/${id}`, {
          method: 'PUT',
          body: { grade, note }
        });
        showToast(res.message, 'success');
        hideEditMat();
        state.materialDetailCache.delete(id);
        invalidateSwrCache('admin_materials_');
        await loadAdminMaterials({ background: true });
        if (state.autoSync) state.autoSync.refreshBaseline();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Uy quyen su kien click cho cac phan tu danh sach dong
    document.body.addEventListener('click', async (e) => {
      const zoomBtn = e.target.closest('.js-zoom-img');
      if (zoomBtn) {
        openImageLightbox(zoomBtn.dataset.url, zoomBtn.dataset.caption || 'Xem ảnh');
        return;
      }

      const previewMatBtn = e.target.closest('.js-preview-admin-material');
      if (previewMatBtn) {
        await previewAdminMaterialImage(previewMatBtn.dataset.id, previewMatBtn.dataset.note, previewMatBtn);
        return;
      }

      const previewHwBtn = e.target.closest('.js-preview-hw-attachment');
      if (previewHwBtn) {
        await previewAdminHomeworkAttachment(previewHwBtn.dataset.id, previewHwBtn.dataset.title, previewHwBtn);
        return;
      }

      const removeStagedHwAttachBtn = e.target.closest('.js-remove-hw-staged-attach');
      if (removeStagedHwAttachBtn) {
        removeHwStagedAttachmentAt(removeStagedHwAttachBtn.dataset.index);
        return;
      }

      const toggleSubImgsBtn = e.target.closest('.js-toggle-sub-images');
      if (toggleSubImgsBtn) {
        await toggleSubmissionImages(toggleSubImgsBtn.dataset.targetId, toggleSubImgsBtn.dataset.count);
        return;
      }

      const toggleAdminSubImgVerBtn = e.target.closest('.js-toggle-admin-sub-img-ver');
      if (toggleAdminSubImgVerBtn) {
        const tid = Number(toggleAdminSubImgVerBtn.dataset.targetId);
        const imgId = Number(toggleAdminSubImgVerBtn.dataset.imageId);
        if (state.adminOriginalViewImageIds.has(imgId)) {
          state.adminOriginalViewImageIds.delete(imgId);
        } else {
          state.adminOriginalViewImageIds.add(imgId);
        }
        const cachedImgs = state.submissionImagesCache.get(tid);
        const wrap = document.getElementById(`admin-sub-imgs-${tid}`);
        const subMeta = state.submissionsList.find((s) => Number(s.target_id) === tid);
        if (cachedImgs && wrap) {
          wrap.innerHTML = renderSubmissionImagesHtml(
            cachedImgs,
            subMeta ? subMeta.student_name : '',
            subMeta ? subMeta.homework_title : '',
            tid
          );
        }
        return;
      }

      const openAnnotatorBtn = e.target.closest('.js-open-annotator');
      if (openAnnotatorBtn) {
        const tid = Number(openAnnotatorBtn.dataset.targetId);
        const imgId = Number(openAnnotatorBtn.dataset.imageId);
        const cachedImgs = state.submissionImagesCache.get(tid) || [];
        const imgRecord = cachedImgs.find((x) => Number(x.id) === imgId);
        if (!imgRecord || !window.HomeworkAnnotator) return;
        const subMeta = state.submissionsList.find((s) => Number(s.target_id) === tid);

        await window.HomeworkAnnotator.openAnnotator({
          imageRecord: imgRecord,
          studentName: subMeta ? subMeta.student_name : '',
          homeworkTitle: subMeta ? subMeta.homework_title : '',
          onSaved: async (updatedImg) => {
            state.adminOriginalViewImageIds.delete(imgId);
            if (updatedImg) {
              const list = state.submissionImagesCache.get(tid) || [];
              const nextList = list.map((item) =>
                Number(item.id) === Number(updatedImg.id) ? { ...item, ...updatedImg } : item
              );
              state.submissionImagesCache.set(tid, nextList);
              const wrap = document.getElementById(`admin-sub-imgs-${tid}`);
              if (wrap && state.expandedSubmissionIds.has(tid)) {
                wrap.innerHTML = renderSubmissionImagesHtml(
                  nextList,
                  subMeta ? subMeta.student_name : '',
                  subMeta ? subMeta.homework_title : '',
                  tid
                );
              }
            }
            invalidateSwrCache('admin_submissions_');
            await loadAdminSubmissions({ background: true });
            if (state.autoSync) state.autoSync.refreshBaseline();
          }
        });
        return;
      }

      const scoreChipBtn = e.target.closest('.js-admin-score-chip');
      if (scoreChipBtn) {
        openEditScoreModal(scoreChipBtn.dataset.scoreId);
        return;
      }

      const openStScoresBtn = e.target.closest('.js-open-student-scores');
      if (openStScoresBtn) {
        state.selectedScoreStudentId = String(openStScoresBtn.dataset.id);
        const scoreTabBtn = document.querySelector('.nav-tab[data-tab="scores"]');
        if (scoreTabBtn) {
          scoreTabBtn.click();
        }
        return;
      }

      const removeDynRow = e.target.closest('.js-remove-dynamic-row');
      if (removeDynRow) {
        const row = removeDynRow.closest('.dynamic-row');
        if (row && row.parentNode) row.parentNode.removeChild(row);
        return;
      }

      const slotBtn = e.target.closest('.js-calendar-slot');
      if (slotBtn) {
        const idx = Number(slotBtn.dataset.itemIndex);
        const item = state.calendarItems[idx];
        if (!item) return;

        if (item.status === 'attended' && item.attendance_id) {
          await openEditAttendanceById(item.attendance_id, item.student_id, item.student_name);
        } else {
          openNewAttendanceModal({
            studentId: item.student_id,
            slotLabel: item.slot_label,
            presetDate: item.date
          });
        }
        return;
      }

      const viewTuitionBtn = e.target.closest('.js-view-tuition-detail');
      if (viewTuitionBtn) {
        await openStudentTuitionDetail(viewTuitionBtn.dataset.studentId);
        return;
      }

      const toggleAdminCycleBtn = e.target.closest('.js-toggle-admin-cycle');
      if (toggleAdminCycleBtn) {
        const cid = toggleAdminCycleBtn.dataset.cycleId;
        const box = document.getElementById(`admin-cycle-box-${cid}`);
        if (box) box.classList.toggle('hidden');
        return;
      }

      const editAttDetailBtn = e.target.closest('.js-edit-attendance-from-detail');
      if (editAttDetailBtn) {
        const sess = JSON.parse(decodeURIComponent(editAttDetailBtn.dataset.session));
        openEditAttendanceModal(sess, editAttDetailBtn.dataset.studentId, editAttDetailBtn.dataset.studentName);
        return;
      }

      const closeCycleBtn = e.target.closest('.js-close-tuition-cycle');
      if (closeCycleBtn) {
        const studentId = closeCycleBtn.dataset.studentId;
        const studentName = closeCycleBtn.dataset.studentName;
        const count = closeCycleBtn.dataset.count;

        openConfirmDialog({
          title: 'Xác nhận đã thu học phí',
          message: `Xác nhận đã thu học phí cho học sinh ${studentName} (đóng chu kỳ ${count} buổi vừa qua vào lịch sử và đặt lại bộ đếm hiện tại về 0/12)?`,
          confirmText: 'Xác nhận thu học phí & Bắt đầu chu kỳ mới',
          danger: false,
          onConfirm: async () => {
            try {
              const res = await apiRequest(`/admin/tuition-stats/${studentId}/close-cycle`, {
                method: 'POST',
                body: {}
              });
              showToast(res.message, 'success');
              invalidateSwrCache('admin_tuition_');
              invalidateSwrCache('admin_all_students');
              invalidateSwrCache('admin_students_');
              await Promise.all([
                loadTuitionStats({ background: true }),
                loadAllStudentsQuiet({ background: true })
              ]);
              if (state.autoSync) state.autoSync.refreshBaseline();
            } catch (err) {
              showToast(err.message, 'error');
            }
          }
        });
        return;
      }

      const quickAttStudentBtn = e.target.closest('.js-quick-att-student');
      if (quickAttStudentBtn) {
        openNewAttendanceModal({ studentId: quickAttStudentBtn.dataset.id });
        return;
      }

      const editStBtn = e.target.closest('.js-edit-student');
      if (editStBtn) {
        const id = Number(editStBtn.dataset.id);
        const st =
          state.filteredStudents.find((x) => x.id === id) || state.allStudents.find((x) => x.id === id);
        if (st) openStudentModal(st);
        return;
      }

      const resetPinBtn = e.target.closest('.js-reset-student-pin');
      if (resetPinBtn) {
        document.getElementById('resetPinStudentIdInput').value = resetPinBtn.dataset.id;
        document.getElementById('resetPinStudentDesc').textContent = `Học sinh: ${resetPinBtn.dataset.name} (Tài khoản: ${resetPinBtn.dataset.username})`;
        document.getElementById('resetPinNewInput').value = '';
        document.getElementById('resetStudentPinModal').classList.remove('hidden');
        return;
      }

      const delStBtn = e.target.closest('.js-delete-student');
      if (delStBtn) {
        const id = delStBtn.dataset.id;
        const name = delStBtn.dataset.name;
        openConfirmDialog({
          title: 'Xác nhận xóa học sinh',
          message: `Bạn có chắc chắn muốn xóa toàn bộ hồ sơ, lịch sử buổi học và tài khoản của học sinh "${name}"? Thao tác này không thể hoàn tác.`,
          confirmText: 'Xóa vĩnh viễn',
          danger: true,
          onConfirm: async () => {
            try {
              const res = await apiRequest(`/admin/students/${id}`, { method: 'DELETE' });
              showToast(res.message, 'success');
              await refreshAfterStudentChange();
            } catch (err) {
              showToast(err.message, 'error');
            }
          }
        });
        return;
      }

      const filterByHwBtn = e.target.closest('.js-filter-by-hw');
      if (filterByHwBtn) {
        document.getElementById('subFilterHomework').value = filterByHwBtn.dataset.id;
        await loadAdminSubmissions();
        return;
      }

      const delHwBtn = e.target.closest('.js-delete-hw');
      if (delHwBtn) {
        const id = Number(delHwBtn.dataset.id);
        const title = delHwBtn.dataset.title;
        openConfirmDialog({
          title: 'Xóa đợt Bài tập về nhà',
          message: `Bạn có chắc muốn xóa bài tập "${title}" cùng toàn bộ ảnh bài nộp của học sinh trong đợt này?`,
          confirmText: 'Xóa bài tập',
          danger: true,
          onConfirm: async () => {
            try {
              const res = await apiRequest(`/admin/homeworks/${id}`, { method: 'DELETE' });
              showToast(res.message, 'success');
              state.hwDetailCache.delete(id);
              await refreshAfterHomeworkChange();
            } catch (err) {
              showToast(err.message, 'error');
            }
          }
        });
        return;
      }

      const reviewSubBtn = e.target.closest('.js-review-submission');
      if (reviewSubBtn) {
        const targetId = Number(reviewSubBtn.dataset.targetId);
        const action = reviewSubBtn.dataset.action;
        const commentEl = document.getElementById(`comment-input-${targetId}`);
        const comment = commentEl ? commentEl.value.trim() : '';

        try {
          reviewSubBtn.disabled = true;
          const res = await apiRequest(`/admin/homeworks/submissions/${targetId}/review`, {
            method: 'PUT',
            body: { teacher_comment: comment, action }
          });
          showToast(res.message, 'success');
          state.commentDrafts.delete(targetId);
          await refreshAfterHomeworkChange();
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          reviewSubBtn.disabled = false;
        }
        return;
      }

      const dlMatBtn = e.target.closest('.js-download-material');
      if (dlMatBtn) {
        await triggerMaterialDownload(dlMatBtn.dataset.id, dlMatBtn);
        return;
      }

      const viewPdfBtn = e.target.closest('.js-view-pdf-material');
      if (viewPdfBtn) {
        await triggerMaterialInlineView(viewPdfBtn.dataset.id, viewPdfBtn);
        return;
      }

      const editMatBtn = e.target.closest('.js-edit-material');
      if (editMatBtn) {
        const mat = state.materialsList.find((m) => m.id === Number(editMatBtn.dataset.id));
        if (!mat) return;
        document.getElementById('editMatIdInput').value = String(mat.id);
        document.getElementById('editMatGradeSelect').value = String(mat.grade);
        document.getElementById('editMatNoteInput').value = mat.note;
        document.getElementById('editMaterialModal').classList.remove('hidden');
        return;
      }

      const delMatBtn = e.target.closest('.js-delete-material');
      if (delMatBtn) {
        const id = Number(delMatBtn.dataset.id);
        const note = delMatBtn.dataset.note;
        openConfirmDialog({
          title: 'Xóa tài liệu học tập',
          message: `Bạn có chắc chắn muốn xóa tài liệu "${note}" khỏi hệ thống và kho lưu trữ?`,
          confirmText: 'Xóa tài liệu',
          danger: true,
          onConfirm: async () => {
            try {
              const res = await apiRequest(`/materials/${id}`, { method: 'DELETE' });
              showToast(res.message, 'success');
              state.materialDetailCache.delete(id);
              invalidateSwrCache('admin_materials_');
              await loadAdminMaterials({ background: true });
              if (state.autoSync) state.autoSync.refreshBaseline();
            } catch (err) {
              showToast(err.message, 'error');
            }
          }
        });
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
    if (storedUser && storedUser.role === 'admin') {
      state.user = storedUser;
      const headerEl = document.getElementById('adminHeaderInfo');
      if (headerEl) {
        headerEl.textContent = `Giáo viên (${storedUser.username})`;
      }
    }

    bindGlobalModals();
    setupTabs();
    bindEvents();

    try {
      // Goi song song Promise.all va hien thi ngay tu bo dem SWR
      const [me] = await Promise.all([
        apiRequest('/auth/me'),
        loadAllStudentsQuiet({ background: false }),
        loadCalendarData({ background: false })
      ]);

      if (!me.user || me.user.role !== 'admin') {
        if (me.user && me.user.role === 'student') {
          window.location.href = 'student.html';
          return;
        }
        clearAuthSession();
        window.location.href = 'index.html';
        return;
      }

      state.user = me.user;
      saveAuthSession(token, me.user);
      const headerEl = document.getElementById('adminHeaderInfo');
      if (headerEl) {
        headerEl.textContent = `Giáo viên (${me.user.username})`;
      }

      // Bat dong bo tu dong ngam khi hoc sinh nop BTVN hoac khi giao vien mo lai tab
      state.autoSync = startAutoSync({
        intervalMs: 12000,
        onScopesChanged: async (changedScopes) => {
          const tasks = [];
          if (changedScopes.includes('students')) {
            invalidateSwrCache('admin_all_students');
            invalidateSwrCache('admin_students_');
            tasks.push(loadAllStudentsQuiet({ background: true }));
            if (state.activeTab === 'students') {
              tasks.push(loadStudentsTab({ background: true }));
            }
          }
          if (changedScopes.includes('attendance')) {
            invalidateSwrCache('admin_cal_');
            invalidateSwrCache('admin_tuition_');
            if (state.activeTab === 'calendar') {
              tasks.push(loadCalendarData({ background: true }));
            } else if (state.activeTab === 'tuition') {
              tasks.push(loadTuitionStats({ background: true }));
            }
          }
          if (changedScopes.includes('scores')) {
            invalidateSwrCache('admin_scores_');
            if (state.activeTab === 'scores') {
              tasks.push(loadAdminStudentScores({ background: true }));
            }
          }
          if (changedScopes.includes('homeworks')) {
            invalidateSwrCache('admin_homeworks_');
            invalidateSwrCache('admin_submissions_');
            if (state.activeTab === 'homework') {
              tasks.push(loadAdminHomeworks({ background: true }));
              tasks.push(loadAdminSubmissions({ background: true }));
            }
          }
          if (changedScopes.includes('materials')) {
            invalidateSwrCache('admin_materials_');
            if (state.activeTab === 'materials') {
              tasks.push(loadAdminMaterials({ background: true }));
            }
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
