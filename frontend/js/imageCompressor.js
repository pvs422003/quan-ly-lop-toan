// Module nen va thu nho anh tren trinh duyet di dong bang HTML5 Canvas
// Canh dai toi da 1280px, chat luong JPEG 0.78 giup tai nhanh tren 4G va tiet kiem dung luong
(function initImageCompressor() {
  const ALLOWED_IMAGE_EXT_REGEX = /\.(jpg|jpeg|png|webp)$/i;
  const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  const MAX_FINAL_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
  const MAX_WORD_BYTES = 15 * 1024 * 1024; // 15 MB

  function isValidImageFile(file) {
    if (!file) return false;
    const nameOk = ALLOWED_IMAGE_EXT_REGEX.test(file.name || '');
    const mimeOk = ALLOWED_IMAGE_MIMES.includes((file.type || '').toLowerCase());
    return nameOk || mimeOk;
  }

  function validateMaterialInputFile(file) {
    if (!file) {
      throw new Error('Vui lòng chọn tệp tài liệu cần tải lên.');
    }
    const name = (file.name || '').toLowerCase();
    const isImg = /\.(jpg|jpeg|png|webp)$/.test(name);
    const isWord = /\.(doc|docx)$/.test(name);
    const isPdf = /\.pdf$/.test(name);

    if (!isImg && !isWord && !isPdf) {
      throw new Error('Chỉ chấp nhận hình ảnh (.jpg, .jpeg, .png, .webp), tệp PDF (.pdf) hoặc tệp Word (.doc, .docx).');
    }

    if (isImg && file.size > MAX_FINAL_IMAGE_BYTES) {
      throw new Error('Tệp hình ảnh tài liệu vượt quá giới hạn tối đa 5 MB/tệp.');
    }

    if ((isWord || isPdf) && file.size > MAX_WORD_BYTES) {
      throw new Error('Tệp PDF hoặc Word vượt quá giới hạn tối đa 15 MB/tệp.');
    }

    return { isImage: isImg, isWord, isPdf };
  }

  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Không thể đọc dữ liệu tệp hình ảnh. Vui lòng chọn ảnh khác.'));
      };
      img.src = objectUrl;
    });
  }

  async function compressImageFile(file, options = {}) {
    if (!isValidImageFile(file)) {
      throw new Error('Định dạng ảnh không hợp lệ. Chỉ cho phép .jpg, .jpeg, .png hoặc .webp.');
    }

    const maxSide = options.maxSide || 1280;
    const quality = options.quality || 0.78;

    const img = await loadImageElement(file);
    let targetWidth = img.naturalWidth || img.width;
    let targetHeight = img.naturalHeight || img.height;

    const longestSide = Math.max(targetWidth, targetHeight);
    if (longestSide > maxSide) {
      const scale = maxSide / longestSide;
      targetWidth = Math.round(targetWidth * scale);
      targetHeight = Math.round(targetHeight * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    // To nen trang truoc khi ve de tranh nen den neu anh goc la PNG trong suot
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (!b) return reject(new Error('Không thể nén hình ảnh trên trình duyệt này.'));
          resolve(b);
        },
        'image/jpeg',
        quality
      );
    });

    if (blob.size > MAX_FINAL_IMAGE_BYTES) {
      throw new Error('Ảnh sau khi tối ưu vẫn vượt quá 5 MB. Vui lòng chọn ảnh có dung lượng nhỏ hơn.');
    }

    const baseName = (file.name || 'anh_tai_len').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now()
    });
  }

  window.ImageCompressor = {
    isValidImageFile,
    validateMaterialInputFile,
    compressImageFile,
    MAX_FINAL_IMAGE_BYTES,
    MAX_WORD_BYTES
  };
})();
