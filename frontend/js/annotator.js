// Cong cu ve khoanh vung loi va ghi chu chu tieng Viet tren anh bai lam BTVN (HTML5 Canvas + Pointer Events)
(function initHomeworkAnnotator() {
  const {
    getAuthToken,
    showToast,
    apiRequest,
    openConfirmDialog,
    buildVersionedImageUrl
  } = window.AppCommon;

  const MAX_EXPORT_SIDE = 1440;
  const EXPORT_QUALITY = 0.84;

  const COLORS = {
    red: '#dc2626',
    blue: '#2563eb',
    orange: '#ea580c'
  };

  const WIDTH_PRESETS = {
    thin: 2.5,
    medium: 4.5,
    thick: 7.5
  };

  const ZOOM_STEPS = [100, 125, 150, 200, 250];

  const editor = {
    isOpen: false,
    imageRecord: null, // { id, homework_target_id, image_url, annotated_image_url, updated_at, annotated_at }
    studentName: '',
    homeworkTitle: '',
    onSavedCallback: null,
    baseImageEl: null,
    usingAnnotatedBase: false,
    resetToOriginalRequested: false,
    logicalWidth: 960,
    logicalHeight: 1280,
    interactionMode: 'draw', // 'draw' | 'pan'
    activeTool: 'pen', // 'pen' | 'ellipse' | 'rect' | 'arrow' | 'text'
    activeColorKey: 'red',
    activeWidthKey: 'medium',
    zoomIndex: 0,
    operations: [],
    draftOp: null,
    activePointers: new Map(),
    isDrawing: false,
    drawingPointerId: null,
    isPanningMouse: false,
    panStartX: 0,
    panStartY: 0,
    panScrollLeft: 0,
    panScrollTop: 0,
    pendingTextPoint: null,
    isSaving: false,
    bound: false
  };

  function hasUnsavedChanges() {
    return editor.operations.length > 0 || editor.resetToOriginalRequested;
  }

  function getDom() {
    return {
      modal: document.getElementById('imageAnnotatorModal'),
      title: document.getElementById('annotatorModalTitle'),
      stage: document.getElementById('annotatorStage'),
      holder: document.getElementById('annotatorCanvasHolder'),
      canvas: document.getElementById('annotatorCanvas'),
      modeDrawBtn: document.getElementById('annModeDrawBtn'),
      modePanBtn: document.getElementById('annModePanBtn'),
      zoomOutBtn: document.getElementById('annZoomOutBtn'),
      zoomResetBtn: document.getElementById('annZoomResetBtn'),
      zoomInBtn: document.getElementById('annZoomInBtn'),
      undoBtn: document.getElementById('annUndoBtn'),
      clearBtn: document.getElementById('annClearStrokesBtn'),
      resetOrigBtn: document.getElementById('annResetOriginalBtn'),
      saveBtn: document.getElementById('annSaveBtn'),
      closeBtn: document.getElementById('annCloseBtn'),
      textModal: document.getElementById('annotatorTextModal'),
      textForm: document.getElementById('annotatorTextForm'),
      textInput: document.getElementById('annotatorTextInput'),
      textCancelBtn: document.getElementById('annotatorTextCancelBtn'),
      textCloseBtn: document.getElementById('annotatorTextCloseBtn')
    };
  }

  function loadCorsSafeImage(directUrl, proxyEndpoint) {
    return new Promise((resolve, reject) => {
      let triedProxy = false;

      async function fallbackToProxy() {
        if (triedProxy) {
          reject(new Error('Không thể tải ảnh bài làm vào trình vẽ.'));
          return;
        }
        triedProxy = true;
        try {
          const fullProxyUrl = `${window.APP_CONFIG.API_BASE_URL}${proxyEndpoint}`;
          const res = await fetch(fullProxyUrl, {
            headers: { Authorization: `Bearer ${getAuthToken()}` }
          });
          if (!res.ok) {
            throw new Error('Máy chủ không thể nạp ảnh vào trình vẽ.');
          }
          const blob = await res.blob();
          const objUrl = URL.createObjectURL(blob);
          const proxyImg = new Image();
          proxyImg.onload = () => {
            URL.revokeObjectURL(objUrl);
            resolve(proxyImg);
          };
          proxyImg.onerror = () => {
            URL.revokeObjectURL(objUrl);
            reject(new Error('Dữ liệu ảnh tải về bị lỗi.'));
          };
          proxyImg.src = objUrl;
        } catch (err) {
          reject(err);
        }
      }

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const testCanvas = document.createElement('canvas');
          testCanvas.width = 1;
          testCanvas.height = 1;
          const tCtx = testCanvas.getContext('2d');
          tCtx.drawImage(img, 0, 0, 1, 1);
          tCtx.getImageData(0, 0, 1, 1);
          resolve(img);
        } catch (_) {
          fallbackToProxy();
        }
      };
      img.onerror = () => {
        fallbackToProxy();
      };

      const sep = directUrl.includes('?') ? '&' : '?';
      img.src = `${directUrl}${sep}cors_cb=${Date.now()}`;
    });
  }

  function computeScaledDimensions(natW, natH) {
    let w = natW || 960;
    let h = natH || 1280;
    const longest = Math.max(w, h);
    if (longest > MAX_EXPORT_SIDE) {
      const ratio = MAX_EXPORT_SIDE / longest;
      w = Math.round(w * ratio);
      h = Math.round(h * ratio);
    }
    return { width: w, height: h };
  }

  function getScaleFactor() {
    return Math.max(0.85, Math.max(editor.logicalWidth, editor.logicalHeight) / 1000);
  }

  function wrapNoteLines(ctx, text, maxWidth) {
    const paragraphs = String(text || '').split(/\r?\n/);
    const lines = [];
    for (const para of paragraphs) {
      const words = para.trim().split(/\s+/).filter(Boolean);
      if (words.length === 0) continue;
      let current = words[0];
      for (let i = 1; i < words.length; i += 1) {
        const candidate = `${current} ${words[i]}`;
        if (ctx.measureText(candidate).width <= maxWidth) {
          current = candidate;
        } else {
          lines.push(current);
          current = words[i];
        }
      }
      lines.push(current);
    }
    return lines;
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawSingleOperation(ctx, op) {
    const scale = getScaleFactor();
    const strokePx = (WIDTH_PRESETS[op.widthKey] || WIDTH_PRESETS.medium) * scale;
    const colorHex = COLORS[op.colorKey] || COLORS.red;

    ctx.save();
    ctx.strokeStyle = colorHex;
    ctx.fillStyle = colorHex;
    ctx.lineWidth = strokePx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (op.type === 'pen') {
      const pts = op.points || [];
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, strokePx / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (pts.length > 1) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();
      }
    } else if (op.type === 'ellipse') {
      const cx = (op.x1 + op.x2) / 2;
      const cy = (op.y1 + op.y2) / 2;
      const rx = Math.max(2, Math.abs(op.x2 - op.x1) / 2);
      const ry = Math.max(2, Math.abs(op.y2 - op.y1) / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (op.type === 'rect') {
      const rx = Math.min(op.x1, op.x2);
      const ry = Math.min(op.y1, op.y2);
      const rw = Math.max(2, Math.abs(op.x2 - op.x1));
      const rh = Math.max(2, Math.abs(op.y2 - op.y1));
      ctx.strokeRect(rx, ry, rw, rh);
    } else if (op.type === 'arrow') {
      const dx = op.x2 - op.x1;
      const dy = op.y2 - op.y1;
      const dist = Math.hypot(dx, dy);
      if (dist > 3) {
        const headLen = Math.max(14 * scale, strokePx * 3.8);
        const angle = Math.atan2(dy, dx);
        ctx.beginPath();
        ctx.moveTo(op.x1, op.y1);
        ctx.lineTo(op.x2, op.y2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(op.x2, op.y2);
        ctx.lineTo(
          op.x2 - headLen * Math.cos(angle - Math.PI / 6),
          op.y2 - headLen * Math.sin(angle - Math.PI / 6)
        );
        ctx.lineTo(
          op.x2 - headLen * Math.cos(angle + Math.PI / 6),
          op.y2 - headLen * Math.sin(angle + Math.PI / 6)
        );
        ctx.closePath();
        ctx.fill();
      }
    } else if (op.type === 'text' && op.text) {
      const fontSize = Math.round(
        (op.widthKey === 'thick' ? 25 : op.widthKey === 'thin' ? 18 : 21) * scale
      );
      ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
      ctx.textBaseline = 'top';

      const maxBoxW = Math.max(220, editor.logicalWidth * 0.56);
      const lines = wrapNoteLines(ctx, op.text, maxBoxW);
      if (lines.length > 0) {
        const lineHeight = Math.round(fontSize * 1.32);
        const padX = Math.round(10 * scale);
        const padY = Math.round(7 * scale);
        let textW = 0;
        for (const ln of lines) {
          textW = Math.max(textW, ctx.measureText(ln).width);
        }
        const boxW = Math.ceil(textW + padX * 2);
        const boxH = Math.ceil(lines.length * lineHeight + padY * 2);

        const clampedX = Math.max(6, Math.min(editor.logicalWidth - boxW - 6, op.x));
        const clampedY = Math.max(6, Math.min(editor.logicalHeight - boxH - 6, op.y));

        drawRoundedRectPath(ctx, clampedX, clampedY, boxW, boxH, Math.round(8 * scale));
        ctx.fillStyle = 'rgba(255, 255, 255, 0.93)';
        ctx.fill();
        ctx.lineWidth = Math.max(1.8, 2.2 * scale);
        ctx.strokeStyle = colorHex;
        ctx.stroke();

        ctx.fillStyle = colorHex;
        lines.forEach((ln, idx) => {
          ctx.fillText(ln, clampedX + padX, clampedY + padY + idx * lineHeight);
        });
      }
    }

    ctx.restore();
  }

  function renderCanvas() {
    const { canvas } = getDom();
    if (!canvas || !editor.baseImageEl) return;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, editor.logicalWidth, editor.logicalHeight);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, editor.logicalWidth, editor.logicalHeight);
    ctx.drawImage(editor.baseImageEl, 0, 0, editor.logicalWidth, editor.logicalHeight);

    for (const op of editor.operations) {
      drawSingleOperation(ctx, op);
    }
    if (editor.draftOp) {
      drawSingleOperation(ctx, editor.draftOp);
    }
  }

  function updateToolbarUi() {
    const dom = getDom();
    if (!dom.modal) return;

    dom.modeDrawBtn.classList.toggle('active', editor.interactionMode === 'draw');
    dom.modePanBtn.classList.toggle('active', editor.interactionMode === 'pan');

    dom.canvas.classList.toggle('mode-draw', editor.interactionMode === 'draw');
    dom.canvas.classList.toggle('mode-pan', editor.interactionMode === 'pan');

    const currentZoom = ZOOM_STEPS[editor.zoomIndex] || 100;
    ZOOM_STEPS.forEach((z) => {
      dom.holder.classList.toggle(`zoom-${z}`, z === currentZoom);
    });
    dom.zoomResetBtn.textContent = `${currentZoom}%`;
    dom.zoomOutBtn.disabled = editor.zoomIndex === 0;
    dom.zoomInBtn.disabled = editor.zoomIndex === ZOOM_STEPS.length - 1;

    document.querySelectorAll('[data-ann-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.annTool === editor.activeTool);
    });

    document.querySelectorAll('[data-ann-color]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.annColor === editor.activeColorKey);
    });

    document.querySelectorAll('[data-ann-width]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.annWidth === editor.activeWidthKey);
    });

    dom.undoBtn.disabled = editor.operations.length === 0;
    dom.clearBtn.disabled = editor.operations.length === 0;

    const hadServerAnnotation = Boolean(editor.imageRecord && editor.imageRecord.annotated_image_url);
    dom.resetOrigBtn.classList.toggle('hidden', !hadServerAnnotation && editor.operations.length === 0);
  }

  function getCanvasCoordsFromEvent(evt) {
    const { canvas } = getDom();
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    const rawX = ((evt.clientX - rect.left) / rect.width) * editor.logicalWidth;
    const rawY = ((evt.clientY - rect.top) / rect.height) * editor.logicalHeight;
    return {
      x: Math.max(0, Math.min(editor.logicalWidth, rawX)),
      y: Math.max(0, Math.min(editor.logicalHeight, rawY))
    };
  }

  function openTextPromptAt(pt) {
    const dom = getDom();
    editor.pendingTextPoint = pt;
    dom.textInput.value = '';
    dom.textModal.classList.remove('hidden');
    setTimeout(() => {
      dom.textInput.focus();
    }, 40);
  }

  function closeTextPrompt() {
    const dom = getDom();
    editor.pendingTextPoint = null;
    dom.textModal.classList.add('hidden');
  }

  function handlePointerDown(e) {
    if (!editor.isOpen || !editor.baseImageEl) return;
    const dom = getDom();

    editor.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Neu dang o che do Di chuyen & Thu phong: ho tro keo chuot tren PC, con tren dien thoai dung cuon cam ung tu nhien
    if (editor.interactionMode === 'pan') {
      if (e.pointerType === 'mouse' && e.button === 0) {
        editor.isPanningMouse = true;
        editor.panStartX = e.clientX;
        editor.panStartY = e.clientY;
        editor.panScrollLeft = dom.stage.scrollLeft;
        editor.panScrollTop = dom.stage.scrollTop;
        dom.canvas.setPointerCapture(e.pointerId);
      }
      return;
    }

    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // Neu cham >= 2 ngon tay cung luc thi huy net ve don de tranh ve nham khi nguoi dung co thu phong
    if (editor.activePointers.size > 1) {
      editor.isDrawing = false;
      editor.draftOp = null;
      editor.drawingPointerId = null;
      renderCanvas();
      return;
    }

    e.preventDefault();
    const pt = getCanvasCoordsFromEvent(e);

    if (editor.activeTool === 'text') {
      openTextPromptAt(pt);
      return;
    }

    editor.isDrawing = true;
    editor.drawingPointerId = e.pointerId;
    try {
      dom.canvas.setPointerCapture(e.pointerId);
    } catch (_) {
      // Bo qua neu trinh duyet khong ho tro capture
    }

    if (editor.activeTool === 'pen') {
      editor.draftOp = {
        type: 'pen',
        colorKey: editor.activeColorKey,
        widthKey: editor.activeWidthKey,
        points: [pt]
      };
    } else {
      editor.draftOp = {
        type: editor.activeTool,
        colorKey: editor.activeColorKey,
        widthKey: editor.activeWidthKey,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y
      };
    }
    renderCanvas();
  }

  function handlePointerMove(e) {
    if (!editor.isOpen) return;
    const dom = getDom();

    if (editor.activePointers.has(e.pointerId)) {
      editor.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (editor.interactionMode === 'pan') {
      if (editor.isPanningMouse) {
        dom.stage.scrollLeft = editor.panScrollLeft - (e.clientX - editor.panStartX);
        dom.stage.scrollTop = editor.panScrollTop - (e.clientY - editor.panStartY);
      }
      return;
    }

    if (!editor.isDrawing || e.pointerId !== editor.drawingPointerId || !editor.draftOp) return;
    e.preventDefault();

    const pt = getCanvasCoordsFromEvent(e);
    if (editor.draftOp.type === 'pen') {
      const pts = editor.draftOp.points;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5) {
        pts.push(pt);
      }
    } else {
      editor.draftOp.x2 = pt.x;
      editor.draftOp.y2 = pt.y;
    }
    renderCanvas();
  }

  function finishPointerGesture(e) {
    editor.activePointers.delete(e.pointerId);

    if (editor.isPanningMouse) {
      editor.isPanningMouse = false;
    }

    if (!editor.isDrawing || e.pointerId !== editor.drawingPointerId) return;

    editor.isDrawing = false;
    editor.drawingPointerId = null;

    if (editor.draftOp) {
      const op = editor.draftOp;
      editor.draftOp = null;

      let shouldCommit = true;
      if (op.type !== 'pen') {
        const dist = Math.hypot((op.x2 || 0) - (op.x1 || 0), (op.y2 || 0) - (op.y1 || 0));
        if (dist < 4) shouldCommit = false;
      }

      if (shouldCommit) {
        editor.operations.push(op);
      }
      updateToolbarUi();
      renderCanvas();
    }
  }

  async function loadBaseImageIntoCanvas(useAnnotated) {
    if (!editor.imageRecord) return;
    const dom = getDom();
    const imgId = editor.imageRecord.id;
    const hasAnnotated = Boolean(editor.imageRecord.annotated_image_url);
    const loadAnnotated = Boolean(useAnnotated && hasAnnotated);

    const rawUrl = loadAnnotated
      ? buildVersionedImageUrl(
          editor.imageRecord.annotated_image_url,
          editor.imageRecord.updated_at || editor.imageRecord.annotated_at || Date.now()
        )
      : editor.imageRecord.image_url;

    const proxyPath = `/admin/homeworks/submission-images/${imgId}/proxy?source=${
      loadAnnotated ? 'annotated' : 'original'
    }&t=${Date.now()}`;

    const loadedImg = await loadCorsSafeImage(rawUrl, proxyPath);
    const dims = computeScaledDimensions(loadedImg.naturalWidth, loadedImg.naturalHeight);

    editor.baseImageEl = loadedImg;
    editor.usingAnnotatedBase = loadAnnotated;
    editor.logicalWidth = dims.width;
    editor.logicalHeight = dims.height;

    dom.canvas.width = dims.width;
    dom.canvas.height = dims.height;

    renderCanvas();
    updateToolbarUi();
  }

  async function handleSaveAnnotatedImage() {
    if (!editor.imageRecord || editor.isSaving) return;
    const dom = getDom();
    const imageId = editor.imageRecord.id;

    // Truong hop giao vien chon "Ve anh goc" tren anh da cham va khong ve them net nao -> xoa ban cham tren server
    if (
      editor.resetToOriginalRequested &&
      editor.operations.length === 0 &&
      editor.imageRecord.annotated_image_url
    ) {
      try {
        editor.isSaving = true;
        dom.saveBtn.disabled = true;
        dom.saveBtn.textContent = 'Đang lưu...';

        const res = await apiRequest(`/admin/homeworks/submission-images/${imageId}/annotate`, {
          method: 'DELETE'
        });
        showToast(res.message || 'Đã khôi phục về ảnh bài làm gốc.', 'success');
        editor.operations = [];
        editor.resetToOriginalRequested = false;
        const cb = editor.onSavedCallback;
        forceCloseModal();
        if (typeof cb === 'function') await cb(res.image);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        editor.isSaving = false;
        dom.saveBtn.disabled = false;
        dom.saveBtn.textContent = 'Lưu ảnh đã chấm';
      }
      return;
    }

    if (editor.operations.length === 0 && !editor.resetToOriginalRequested) {
      showToast('Bạn chưa vẽ khoanh lỗi hoặc thêm ghi chú mới nào trên ảnh.', 'info');
      return;
    }

    try {
      editor.isSaving = true;
      dom.saveBtn.disabled = true;
      dom.saveBtn.textContent = 'Đang lưu ảnh...';

      renderCanvas();
      const blob = await new Promise((resolve, reject) => {
        dom.canvas.toBlob(
          (b) => {
            if (!b) return reject(new Error('Không thể xuất dữ liệu ảnh từ Canvas.'));
            resolve(b);
          },
          'image/jpeg',
          EXPORT_QUALITY
        );
      });

      const file = new File([blob], `bai_cham_${imageId}_${Date.now()}.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now()
      });

      const formData = new FormData();
      formData.append('image', file);

      const res = await apiRequest(`/admin/homeworks/submission-images/${imageId}/annotate`, {
        method: 'POST',
        body: formData
      });

      showToast(res.message || 'Đã lưu ảnh đã chấm.', 'success');
      editor.operations = [];
      editor.resetToOriginalRequested = false;
      const cb = editor.onSavedCallback;
      forceCloseModal();
      if (typeof cb === 'function') {
        await cb(res.image);
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      editor.isSaving = false;
      dom.saveBtn.disabled = false;
      dom.saveBtn.textContent = 'Lưu ảnh đã chấm';
    }
  }

  function forceCloseModal() {
    const dom = getDom();
    editor.isOpen = false;
    editor.baseImageEl = null;
    editor.operations = [];
    editor.draftOp = null;
    editor.activePointers.clear();
    editor.resetToOriginalRequested = false;
    closeTextPrompt();
    if (dom.modal) dom.modal.classList.add('hidden');
  }

  function requestCloseModal() {
    if (editor.isSaving) return;
    if (!hasUnsavedChanges()) {
      forceCloseModal();
      return;
    }
    openConfirmDialog({
      title: 'Chưa lưu nét chấm mới',
      message: 'Bạn đang có nét vẽ hoặc ghi chú mới chưa bấm "Lưu ảnh đã chấm". Bạn có chắc muốn đóng và bỏ các thay đổi này?',
      confirmText: 'Đóng không lưu',
      danger: true,
      onConfirm: () => {
        forceCloseModal();
      }
    });
  }

  function bindAnnotatorEventsOnce() {
    if (editor.bound) return;
    const dom = getDom();
    if (!dom.modal || !dom.canvas) return;
    editor.bound = true;

    dom.modeDrawBtn.addEventListener('click', () => {
      editor.interactionMode = 'draw';
      updateToolbarUi();
    });

    dom.modePanBtn.addEventListener('click', () => {
      editor.interactionMode = 'pan';
      updateToolbarUi();
    });

    dom.zoomOutBtn.addEventListener('click', () => {
      if (editor.zoomIndex > 0) {
        editor.zoomIndex -= 1;
        updateToolbarUi();
      }
    });

    dom.zoomInBtn.addEventListener('click', () => {
      if (editor.zoomIndex < ZOOM_STEPS.length - 1) {
        editor.zoomIndex += 1;
        updateToolbarUi();
      }
    });

    dom.zoomResetBtn.addEventListener('click', () => {
      editor.zoomIndex = 0;
      updateToolbarUi();
    });

    document.querySelectorAll('[data-ann-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editor.activeTool = btn.dataset.annTool;
        editor.interactionMode = 'draw';
        updateToolbarUi();
      });
    });

    document.querySelectorAll('[data-ann-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editor.activeColorKey = btn.dataset.annColor;
        updateToolbarUi();
      });
    });

    document.querySelectorAll('[data-ann-width]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editor.activeWidthKey = btn.dataset.annWidth;
        updateToolbarUi();
      });
    });

    dom.undoBtn.addEventListener('click', () => {
      if (editor.operations.length > 0) {
        editor.operations.pop();
        updateToolbarUi();
        renderCanvas();
      }
    });

    dom.clearBtn.addEventListener('click', () => {
      if (editor.operations.length === 0) return;
      openConfirmDialog({
        title: 'Xóa các nét vừa vẽ',
        message: 'Bạn có chắc muốn xóa toàn bộ nét vẽ và ghi chú vừa thêm trong phiên chấm này?',
        confirmText: 'Xóa hết nét mới',
        danger: true,
        onConfirm: () => {
          editor.operations = [];
          updateToolbarUi();
          renderCanvas();
        }
      });
    });

    dom.resetOrigBtn.addEventListener('click', () => {
      openConfirmDialog({
        title: 'Khôi phục về ảnh bài làm gốc',
        message: 'Tải lại ảnh bài làm gốc ban đầu của học sinh lên bảng vẽ (xóa các nét chấm hiện tại trên khung vẽ)? Sau đó bấm "Lưu ảnh đã chấm" để áp dụng.',
        confirmText: 'Về ảnh gốc',
        danger: true,
        onConfirm: async () => {
          try {
            editor.operations = [];
            editor.resetToOriginalRequested = true;
            await loadBaseImageIntoCanvas(false);
            showToast('Đã nạp lại ảnh gốc của học sinh.', 'info');
          } catch (err) {
            showToast(err.message, 'error');
          }
        }
      });
    });

    dom.saveBtn.addEventListener('click', handleSaveAnnotatedImage);
    dom.closeBtn.addEventListener('click', requestCloseModal);

    dom.canvas.addEventListener('pointerdown', handlePointerDown);
    dom.canvas.addEventListener('pointermove', handlePointerMove);
    dom.canvas.addEventListener('pointerup', finishPointerGesture);
    dom.canvas.addEventListener('pointercancel', finishPointerGesture);

    dom.textCancelBtn.addEventListener('click', closeTextPrompt);
    dom.textCloseBtn.addEventListener('click', closeTextPrompt);

    dom.textForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = dom.textInput.value.trim();
      if (!val || !editor.pendingTextPoint) {
        closeTextPrompt();
        return;
      }
      editor.operations.push({
        type: 'text',
        colorKey: editor.activeColorKey,
        widthKey: editor.activeWidthKey,
        x: editor.pendingTextPoint.x,
        y: editor.pendingTextPoint.y,
        text: val
      });
      closeTextPrompt();
      updateToolbarUi();
      renderCanvas();
    });
  }

  async function openAnnotator({ imageRecord, studentName, homeworkTitle, onSaved }) {
    bindAnnotatorEventsOnce();
    const dom = getDom();
    if (!dom.modal) return;

    editor.imageRecord = imageRecord;
    editor.studentName = studentName || '';
    editor.homeworkTitle = homeworkTitle || '';
    editor.onSavedCallback = onSaved || null;
    editor.operations = [];
    editor.draftOp = null;
    editor.resetToOriginalRequested = false;
    editor.interactionMode = 'draw';
    editor.activeTool = 'pen';
    editor.activeColorKey = 'red';
    editor.activeWidthKey = 'medium';
    editor.zoomIndex = 0;
    editor.isOpen = true;

    dom.title.textContent = `Chấm ảnh: ${editor.studentName}${editor.homeworkTitle ? ' - ' + editor.homeworkTitle : ''}`;
    dom.modal.classList.remove('hidden');
    updateToolbarUi();

    try {
      showToast('Đang nạp ảnh bài làm vào bảng chấm...', 'info');
      await loadBaseImageIntoCanvas(Boolean(imageRecord.annotated_image_url));
    } catch (err) {
      showToast(err.message, 'error');
      forceCloseModal();
    }
  }

  window.HomeworkAnnotator = {
    openAnnotator
  };
})();
