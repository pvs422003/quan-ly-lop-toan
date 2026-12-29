// Cac ham dung chung cho xac thuc, goi API kem ETag, bo dem SWR, Skeleton va dong bo ngam
(function initAppCommon() {
  const TOKEN_KEY = 'qllt_auth_token';
  const USER_KEY = 'qllt_auth_user';
  const SWR_STORAGE_PREFIX = 'qllt_swr_v2_';
  const PIN_REGEX = /^\d{6}$/;

  const memoryCache = new Map();

  const DAY_NAMES = {
    1: 'Thứ Hai',
    2: 'Thứ Ba',
    3: 'Thứ Tư',
    4: 'Thứ Năm',
    5: 'Thứ Sáu',
    6: 'Thứ Bảy',
    7: 'Chủ Nhật'
  };

  const SCORE_TYPES = [
    { code: 'KTTX', label: 'Điểm KT thường xuyên' },
    { code: 'KTGK1', label: 'KT thử GK1' },
    { code: 'KTGK2', label: 'KT thử GK2' },
    { code: 'KTCK1', label: 'KT thử CK1' },
    { code: 'KTCK2', label: 'KT thử CK2' }
  ];

  const SCORE_TYPE_LABELS = {
    KTTX: 'Điểm KT thường xuyên',
    KTGK1: 'KT thử GK1',
    KTGK2: 'KT thử GK2',
    KTCK1: 'KT thử CK1',
    KTCK2: 'KT thử CK2'
  };

  function formatScoreNumber(val) {
    const num = Number(val);
    if (Number.isNaN(num)) return String(val ?? '');
    return Number(num.toFixed(2)).toString();
  }

  function buildVersionedImageUrl(url, versionStamp) {
    if (!url) return '';
    if (!versionStamp) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}v=${encodeURIComponent(String(versionStamp))}`;
  }

  function getAuthToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function getStoredUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveAuthSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearUserCaches() {
    memoryCache.clear();
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith('qllt_swr_')) {
          sessionStorage.removeItem(k);
        }
      }
      for (let i = localStorage.length - 1; i >= 0; i -= 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith('qllt_swr_')) {
          localStorage.removeItem(k);
        }
      }
    } catch (_) {
      // Bo qua neu trinh duyet chan storage
    }
  }

  function clearAuthSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    clearUserCaches();
  }

  function buildScopedCacheKey(cacheKey) {
    const user = getStoredUser();
    const uid = user && user.id ? user.id : 'anon';
    return `${SWR_STORAGE_PREFIX}u${uid}_${cacheKey}`;
  }

  function readSwrCache(cacheKey) {
    const scopedKey = buildScopedCacheKey(cacheKey);
    if (memoryCache.has(scopedKey)) {
      return memoryCache.get(scopedKey);
    }
    try {
      const raw = sessionStorage.getItem(scopedKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.data !== undefined) {
        memoryCache.set(scopedKey, parsed);
        return parsed;
      }
    } catch (_) {
      // Bo qua loi doc cache
    }
    return null;
  }

  function writeSwrCache(cacheKey, data, etag = '') {
    const scopedKey = buildScopedCacheKey(cacheKey);
    const rawJson = JSON.stringify(data);
    const entry = { data, rawJson, etag: etag || '' };
    memoryCache.set(scopedKey, entry);
    try {
      sessionStorage.setItem(scopedKey, JSON.stringify(entry));
    } catch (_) {
      // Neu vuot dung luong sessionStorage thi giu trong RAM
    }
    return entry;
  }

  function invalidateSwrCache(keyPrefix = '') {
    const basePrefix = buildScopedCacheKey(keyPrefix);
    for (const k of Array.from(memoryCache.keys())) {
      if (k.startsWith(basePrefix)) {
        memoryCache.delete(k);
      }
    }
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(basePrefix)) {
          sessionStorage.removeItem(k);
        }
      }
    } catch (_) {
      // Bo qua
    }
  }

  function isValidPin(pin) {
    return PIN_REGEX.test(String(pin || '').trim());
  }

  function sanitizeNumericPinInput(inputEl) {
    if (!inputEl) return;
    inputEl.addEventListener('input', () => {
      const digitsOnly = inputEl.value.replace(/\D/g, '').slice(0, 6);
      if (inputEl.value !== digitsOnly) {
        inputEl.value = digitsOnly;
      }
    });
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, type = 'info') {
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }

    const item = document.createElement('div');
    item.className = `toast-item toast-${type}`;
    item.textContent = message;
    container.appendChild(item);

    setTimeout(() => {
      if (item.parentNode) {
        item.parentNode.removeChild(item);
      }
    }, 3600);
  }

  async function apiRequestRaw(endpoint, options = {}) {
    const url = `${window.APP_CONFIG.API_BASE_URL}${endpoint}`;
    const token = getAuthToken();

    const headers = { ...(options.headers || {}) };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (options.ifNoneMatch) {
      headers['If-None-Match'] = options.ifNoneMatch;
    }

    const fetchOptions = {
      method: options.method || 'GET',
      headers
    };

    if (options.body !== undefined) {
      if (options.body instanceof FormData) {
        fetchOptions.body = options.body;
      } else {
        headers['Content-Type'] = 'application/json';
        fetchOptions.body = JSON.stringify(options.body);
      }
    }

    let response;
    try {
      response = await fetch(url, fetchOptions);
    } catch (_) {
      throw new Error('Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng hoặc cấu hình API.');
    }

    if (response.status === 304) {
      return {
        notModified: true,
        etag: response.headers.get('etag') || options.ifNoneMatch || '',
        data: null
      };
    }

    let data = {};
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json();
    }

    if (response.status === 401 && !endpoint.startsWith('/auth/login')) {
      clearAuthSession();
      window.location.href = 'index.html';
      throw new Error(data.message || 'Phiên đăng nhập đã hết hạn.');
    }

    if (!response.ok) {
      const err = new Error(data.message || `Yêu cầu thất bại (Mã ${response.status}).`);
      err.status = response.status;
      throw err;
    }

    return {
      notModified: false,
      etag: response.headers.get('etag') || '',
      data
    };
  }

  async function apiRequest(endpoint, options = {}) {
    const res = await apiRequestRaw(endpoint, options);
    return res.data;
  }

  /**
   * Chien luoc Stale-While-Revalidate (SWR) ket hop ETag 304:
   * - Neu da co cache theo user ID: hien thi tuc thi (0ms), sau do ngam kiem tra server.
   * - Neu lan dau chua co cache: goi onFirstLoadSkeleton() de hien khung cho toi gian.
   * - Chi cap nhat DOM khi du lieu JSON thuc su thay doi, tranh chop trang man hinh.
   */
  async function swrFetch({ cacheKey, endpoint, onData, onFirstLoadSkeleton, background = false }) {
    const cached = readSwrCache(cacheKey);

    if (!background) {
      if (cached) {
        onData(cached.data, { fromCache: true });
      } else if (typeof onFirstLoadSkeleton === 'function') {
        onFirstLoadSkeleton();
      }
    }

    const res = await apiRequestRaw(endpoint, {
      method: 'GET',
      ifNoneMatch: cached && cached.etag ? cached.etag : ''
    });

    if (res.notModified && cached) {
      return cached.data;
    }

    const freshJson = JSON.stringify(res.data);
    const hasChanged = !cached || cached.rawJson !== freshJson;
    writeSwrCache(cacheKey, res.data, res.etag);

    if (hasChanged || (!cached && background)) {
      onData(res.data, { fromCache: false });
    }

    return res.data;
  }

  function renderSkeletonBarsHtml(count = 4) {
    const bars = [];
    for (let i = 0; i < count; i += 1) {
      bars.push('<div class="skeleton-bar"></div>');
    }
    return `<div class="skeleton-stack" aria-busy="true">${bars.join('')}</div>`;
  }

  function renderSkeletonCardsHtml(count = 2) {
    const cards = [];
    for (let i = 0; i < count; i += 1) {
      cards.push(`
        <div class="skeleton-card" aria-busy="true">
          <div class="skeleton-line"></div>
          <div class="skeleton-line skeleton-line-short"></div>
        </div>
      `);
    }
    return `<div class="skeleton-stack">${cards.join('')}</div>`;
  }

  /**
   * Bo dieu khien tu dong dong bo ngam:
   * - Polling nhe /sync/version (ho tro ETag 304) khi tab dang hien thi.
   * - Tu dong kiem tra ngay khi quay lai tab / mo lai ung dung tu nen dien thoai (visibilitychange & focus).
   */
  function startAutoSync({ onScopesChanged, intervalMs = 12000 }) {
    let lastScopes = null;
    let versionEtag = '';
    let isChecking = false;
    let lastCheckAt = 0;

    async function checkVersion(forceCheck = false) {
      if (!getAuthToken() || isChecking) return;
      if (!forceCheck && document.visibilityState === 'hidden') return;

      const now = Date.now();
      if (!forceCheck && now - lastCheckAt < 1800) return;

      isChecking = true;
      lastCheckAt = now;
      try {
        const res = await apiRequestRaw('/sync/version', {
          method: 'GET',
          ifNoneMatch: versionEtag
        });

        if (res.notModified) {
          return;
        }

        versionEtag = res.etag || '';
        const nextScopes = (res.data && res.data.scopes) || {};

        if (!lastScopes) {
          lastScopes = { ...nextScopes };
          return;
        }

        const changed = [];
        for (const key of Object.keys(nextScopes)) {
          if (nextScopes[key] !== lastScopes[key]) {
            changed.push(key);
          }
        }
        lastScopes = { ...nextScopes };

        if (changed.length > 0 && typeof onScopesChanged === 'function') {
          await onScopesChanged(changed);
        }
      } catch (_) {
        // Khong hien thong bao loi khi kiem tra ngam de tranh lam phien nguoi dung
      } finally {
        isChecking = false;
      }
    }

    // Khoi tao moc phien ban ban dau
    checkVersion(true);

    const timerId = setInterval(() => {
      checkVersion(false);
    }, intervalMs);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkVersion(true);
      }
    });

    window.addEventListener('focus', () => {
      if (Date.now() - lastCheckAt > 2000) {
        checkVersion(true);
      }
    });

    return {
      refreshBaseline: () => {
        versionEtag = '';
        lastScopes = null;
        return checkVersion(true);
      },
      triggerNow: () => checkVersion(true),
      stop: () => clearInterval(timerId)
    };
  }

  // Dinh dang ngay gio theo mui gio Asia/Ho_Chi_Minh (UTC+7)
  function getVietnamNowParts() {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const parts = {};
    for (const p of formatter.formatToParts(new Date())) {
      parts[p.type] = p.value;
    }
    const hour = parts.hour === '24' ? '00' : parts.hour;
    return {
      date: `${parts.year}-${parts.month}-${parts.day}`,
      datetimeLocal: `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}`
    };
  }

  function formatVietnamDateTimeDisplay(mysqlDateTime) {
    if (!mysqlDateTime) return 'Chưa có';
    const clean = String(mysqlDateTime).trim().replace('T', ' ');
    const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
    if (!match) return clean;
    const [, y, m, d, hh, mm] = match;
    return `${hh}:${mm} - ${d}/${m}/${y}`;
  }

  function formatVietnamDateDisplay(dateStr) {
    if (!dateStr) return '';
    const match = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return dateStr;
    return `${match[3]}/${match[2]}/${match[1]}`;
  }

  function toDatetimeLocalValue(mysqlDateTime) {
    if (!mysqlDateTime) return getVietnamNowParts().datetimeLocal;
    const clean = String(mysqlDateTime).trim().replace(' ', 'T');
    return clean.slice(0, 16);
  }

  function formatFileSize(bytes) {
    const num = Number(bytes || 0);
    if (num < 1024) return `${num} B`;
    if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
    return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getProgressStepClass(count) {
    const clamped = Math.max(0, Math.min(12, Number(count || 0)));
    return `progress-step-${clamped}`;
  }

  function generateRequestId() {
    if (window.crypto && window.crypto.randomUUID) {
      return window.crypto.randomUUID();
    }
    return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function openImageLightbox(imageUrl, captionText = 'Xem ảnh phóng to') {
    const modal = document.getElementById('imageLightbox');
    const imgEl = document.getElementById('lightboxImage');
    const capEl = document.getElementById('lightboxCaption');
    if (!modal || !imgEl) return;

    imgEl.src = imageUrl;
    if (capEl) capEl.textContent = captionText;
    modal.classList.remove('hidden');
  }

  function closeImageLightbox() {
    const modal = document.getElementById('imageLightbox');
    const imgEl = document.getElementById('lightboxImage');
    if (!modal) return;
    modal.classList.add('hidden');
    if (imgEl) imgEl.src = '';
  }

  let pendingConfirmAction = null;

  function openConfirmDialog({ title, message, confirmText = 'Xác nhận', danger = false, onConfirm }) {
    const modal = document.getElementById('confirmModal');
    const titleEl = document.getElementById('confirmModalTitle');
    const msgEl = document.getElementById('confirmModalMessage');
    const btnEl = document.getElementById('confirmModalAcceptBtn');
    if (!modal || !btnEl) return;

    if (titleEl) titleEl.textContent = title || 'Xác nhận thao tác';
    if (msgEl) msgEl.textContent = message || 'Bạn có chắc chắn muốn thực hiện thao tác này?';
    btnEl.textContent = confirmText;
    btnEl.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    pendingConfirmAction = onConfirm;
    modal.classList.remove('hidden');
  }

  function closeConfirmDialog() {
    const modal = document.getElementById('confirmModal');
    if (modal) modal.classList.add('hidden');
    pendingConfirmAction = null;
  }

  function syncBodyModalLock() {
    const anyOpen = Array.from(
      document.querySelectorAll('.modal-backdrop, .lightbox-backdrop, .annotator-backdrop')
    ).some((el) => !el.classList.contains('hidden'));
    document.body.classList.toggle('modal-open', anyOpen);
  }

  function bindGlobalModals() {
    const modalNodes = document.querySelectorAll('.modal-backdrop, .lightbox-backdrop, .annotator-backdrop');
    if (typeof MutationObserver !== 'undefined') {
      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.attributeName === 'class') {
            const el = m.target;
            if (!el.classList.contains('hidden')) {
              const bodyEl = el.querySelector('.modal-body');
              if (bodyEl) bodyEl.scrollTop = 0;
            }
          }
        }
        syncBodyModalLock();
      });
      modalNodes.forEach((node) => observer.observe(node, { attributes: true, attributeFilter: ['class'] }));
    }

    const closeLbBtn = document.getElementById('lightboxCloseBtn');
    const lbBackdrop = document.getElementById('imageLightbox');
    if (closeLbBtn) {
      closeLbBtn.addEventListener('click', closeImageLightbox);
    }
    if (lbBackdrop) {
      lbBackdrop.addEventListener('click', (e) => {
        if (e.target === lbBackdrop) closeImageLightbox();
      });
    }

    const cancelConfirmBtn = document.getElementById('confirmModalCancelBtn');
    const acceptConfirmBtn = document.getElementById('confirmModalAcceptBtn');
    if (cancelConfirmBtn) {
      cancelConfirmBtn.addEventListener('click', closeConfirmDialog);
    }
    if (acceptConfirmBtn) {
      acceptConfirmBtn.addEventListener('click', async () => {
        if (typeof pendingConfirmAction === 'function') {
          const fn = pendingConfirmAction;
          closeConfirmDialog();
          await fn();
        } else {
          closeConfirmDialog();
        }
      });
    }

    const openPinBtn = document.getElementById('openChangePinBtn');
    const closePinBtn = document.getElementById('closeChangePinBtn');
    const cancelPinBtn = document.getElementById('cancelChangePinBtn');
    const changePinModal = document.getElementById('changePinModal');
    const changePinForm = document.getElementById('changePinForm');

    ['oldPinInput', 'newPinInput', 'confirmPinInput'].forEach((id) => {
      sanitizeNumericPinInput(document.getElementById(id));
    });

    if (openPinBtn && changePinModal) {
      openPinBtn.addEventListener('click', () => {
        if (changePinForm) changePinForm.reset();
        changePinModal.classList.remove('hidden');
      });
    }
    const hidePinModal = () => {
      if (changePinModal) changePinModal.classList.add('hidden');
    };
    if (closePinBtn) closePinBtn.addEventListener('click', hidePinModal);
    if (cancelPinBtn) cancelPinBtn.addEventListener('click', hidePinModal);

    if (changePinForm) {
      changePinForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const oldPin = document.getElementById('oldPinInput').value.trim();
        const newPin = document.getElementById('newPinInput').value.trim();
        const confirmPin = document.getElementById('confirmPinInput').value.trim();
        const submitBtn = document.getElementById('submitChangePinBtn');

        if (!isValidPin(oldPin) || !isValidPin(newPin) || !isValidPin(confirmPin)) {
          showToast('Mật mã cũ và mật mã mới phải gồm đúng 6 chữ số (0-9).', 'error');
          return;
        }
        if (newPin !== confirmPin) {
          showToast('Xác nhận mật mã mới không trùng khớp.', 'error');
          return;
        }

        try {
          submitBtn.disabled = true;
          const res = await apiRequest('/auth/change-pin', {
            method: 'POST',
            body: { oldPin, newPin, confirmPin }
          });
          showToast(res.message || 'Đổi mật mã thành công.', 'success');
          hidePinModal();
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          submitBtn.disabled = false;
        }
      });
    }

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        clearAuthSession();
        window.location.href = 'index.html';
      });
    }
  }

  async function triggerMaterialDownload(materialId, buttonEl) {
    try {
      if (buttonEl) buttonEl.disabled = true;
      const data = await apiRequest(`/materials/${materialId}/download-link`, {
        method: 'POST'
      });
      const fullDownloadUrl = `${window.APP_CONFIG.API_BASE_URL}${data.downloadPath}`;
      const link = document.createElement('a');
      link.href = fullDownloadUrl;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (buttonEl) buttonEl.disabled = false;
    }
  }

  async function triggerMaterialInlineView(materialId, buttonEl) {
    try {
      if (buttonEl) buttonEl.disabled = true;
      const data = await apiRequest(`/materials/${materialId}/download-link`, {
        method: 'POST'
      });
      const fullInlineUrl = `${window.APP_CONFIG.API_BASE_URL}${data.downloadPath}&inline=1`;
      window.open(fullInlineUrl, '_blank', 'noopener');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (buttonEl) buttonEl.disabled = false;
    }
  }

  window.AppCommon = {
    DAY_NAMES,
    SCORE_TYPES,
    SCORE_TYPE_LABELS,
    formatScoreNumber,
    buildVersionedImageUrl,
    getAuthToken,
    getStoredUser,
    saveAuthSession,
    clearAuthSession,
    readSwrCache,
    writeSwrCache,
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
    closeImageLightbox,
    openConfirmDialog,
    closeConfirmDialog,
    bindGlobalModals,
    triggerMaterialDownload,
    triggerMaterialInlineView
  };
})();
