const fs = require('fs');
const path = require('path');
const cloudinary = require('cloudinary').v2;
const crypto = require('crypto');
require('dotenv').config();

const LOCAL_UPLOAD_ROOT = path.join(__dirname, '..', 'local_uploads');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true
});

function isPlaceholder(val) {
  const s = String(val || '').trim();
  return !s || s === 'ten_cloud_cua_ban' || s === 'api_key_cua_ban' || s === 'api_secret_cua_ban';
}

function isCloudinaryConfigured() {
  return (
    !isPlaceholder(process.env.CLOUDINARY_CLOUD_NAME) &&
    !isPlaceholder(process.env.CLOUDINARY_API_KEY) &&
    !isPlaceholder(process.env.CLOUDINARY_API_SECRET)
  );
}

function canUseLocalDevFallback() {
  return (process.env.NODE_ENV || 'development') !== 'production';
}

/**
 * Tai buffer tep len Cloudinary.
 * Tren Production (Render): bat buoc dung Cloudinary ben vung.
 * Tren may ca nhan (development) khi chua dien khoa Cloudinary: tu dong luu thu nghiem cuc bo de chay ngay.
 */
function uploadBufferToCloudinary(buffer, { subFolder = 'general', resourceType = 'image', extension = '' }) {
  return new Promise((resolve, reject) => {
    const uniqueId = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const cleanExt = extension
      ? extension.startsWith('.')
        ? extension.toLowerCase()
        : `.${extension.toLowerCase()}`
      : resourceType === 'image'
        ? '.jpg'
        : '';

    if (!isCloudinaryConfigured()) {
      if (!canUseLocalDevFallback()) {
        return reject(
          new Error(
            'Chưa cấu hình thông tin lưu trữ Cloudinary trên máy chủ Production (CLOUDINARY_CLOUD_NAME, API_KEY, API_SECRET).'
          )
        );
      }

      try {
        const targetDir = path.join(LOCAL_UPLOAD_ROOT, subFolder);
        fs.mkdirSync(targetDir, { recursive: true });
        const fileName = `${uniqueId}${cleanExt}`;
        const fullPath = path.join(targetDir, fileName);
        fs.writeFileSync(fullPath, buffer);

        return resolve({
          secureUrl: `/local-uploads/${subFolder}/${fileName}`,
          publicId: `local:${subFolder}/${fileName}`,
          resourceType,
          bytes: buffer.length
        });
      } catch (fsErr) {
        return reject(new Error(`Lỗi lưu tệp thử nghiệm cục bộ: ${fsErr.message}`));
      }
    }

    const rootFolder = (process.env.CLOUDINARY_ROOT_FOLDER || 'quan_ly_lop_toan').replace(/\/+$/, '');
    const folder = `${rootFolder}/${subFolder}`;
    const publicId = resourceType === 'raw' && cleanExt ? `${uniqueId}${cleanExt}` : uniqueId;

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        resource_type: resourceType,
        overwrite: true
      },
      (error, result) => {
        if (error) {
          return reject(new Error(`Lỗi tải tệp lên Cloudinary: ${error.message}`));
        }
        resolve({
          secureUrl: result.secure_url,
          publicId: result.public_id,
          resourceType: result.resource_type || resourceType,
          bytes: result.bytes
        });
      }
    );

    uploadStream.end(buffer);
  });
}

async function deleteFromCloudinary(publicId, resourceType = 'image') {
  if (!publicId) return;

  if (String(publicId).startsWith('local:')) {
    const rel = String(publicId).slice('local:'.length);
    const safePath = path.normalize(path.join(LOCAL_UPLOAD_ROOT, rel));
    if (safePath.startsWith(LOCAL_UPLOAD_ROOT) && fs.existsSync(safePath)) {
      try {
        fs.unlinkSync(safePath);
      } catch (_) {
        // Bo qua neu tep da xoa
      }
    }
    return;
  }

  if (!isCloudinaryConfigured()) return;
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType || 'image',
      invalidate: true
    });
  } catch (err) {
    console.error('Khong the xoa tep tren Cloudinary:', publicId, err.message);
  }
}

module.exports = {
  LOCAL_UPLOAD_ROOT,
  cloudinary,
  isCloudinaryConfigured,
  uploadBufferToCloudinary,
  deleteFromCloudinary
};
