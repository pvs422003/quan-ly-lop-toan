const path = require('path');
const multer = require('multer');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_DOC_BYTES = 15 * 1024 * 1024; // 15 MB (ap dung cho Word va PDF)

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

const ALLOWED_WORD_EXTS = new Set(['.doc', '.docx']);
const ALLOWED_WORD_MIMES = new Set([
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/octet-stream',
  'application/zip'
]);

const ALLOWED_PDF_EXTS = new Set(['.pdf']);
const ALLOWED_PDF_MIMES = new Set([
  'application/pdf',
  'application/x-pdf',
  'application/octet-stream'
]);

function decodeOriginalFilename(rawName) {
  if (!rawName) return 'tep_dinh_kem';
  try {
    const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
    if (decoded.includes('\uFFFD')) {
      return rawName;
    }
    return decoded;
  } catch (_) {
    return rawName;
  }
}

const memoryStorage = multer.memoryStorage();

const uploadSingleImage = multer({
  storage: memoryStorage,
  limits: { fileSize: MAX_IMAGE_BYTES },
  fileFilter: (req, file, cb) => {
    const cleanName = decodeOriginalFilename(file.originalname);
    const ext = path.extname(cleanName).toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();

    if (!ALLOWED_IMAGE_EXTS.has(ext) || !ALLOWED_IMAGE_MIMES.has(mime)) {
      return cb(new Error('Chỉ chấp nhận tệp hình ảnh định dạng .jpg, .jpeg, .png hoặc .webp (tối đa 5 MB).'));
    }
    file.decodedName = cleanName;
    cb(null, true);
  }
}).single('image');

const uploadHomeworkAttachments = multer({
  storage: memoryStorage,
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 10
  },
  fileFilter: (req, file, cb) => {
    const cleanName = decodeOriginalFilename(file.originalname);
    const ext = path.extname(cleanName).toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();

    if (!ALLOWED_IMAGE_EXTS.has(ext) || !ALLOWED_IMAGE_MIMES.has(mime)) {
      return cb(new Error('Ảnh đề bài chỉ chấp nhận định dạng .jpg, .jpeg, .png hoặc .webp (tối đa 5 MB/ảnh).'));
    }
    file.decodedName = cleanName;
    cb(null, true);
  }
}).array('images', 10);

const uploadHomeworkSubmissionImages = multer({
  storage: memoryStorage,
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 10
  },
  fileFilter: (req, file, cb) => {
    const cleanName = decodeOriginalFilename(file.originalname);
    const ext = path.extname(cleanName).toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();

    if (!ALLOWED_IMAGE_EXTS.has(ext) || !ALLOWED_IMAGE_MIMES.has(mime)) {
      return cb(new Error('Ảnh bài làm chỉ chấp nhận định dạng .jpg, .jpeg, .png hoặc .webp (tối đa 5 MB/ảnh).'));
    }
    file.decodedName = cleanName;
    cb(null, true);
  }
}).array('images', 10);

const uploadMaterialFile = multer({
  storage: memoryStorage,
  limits: { fileSize: MAX_DOC_BYTES },
  fileFilter: (req, file, cb) => {
    const cleanName = decodeOriginalFilename(file.originalname);
    const ext = path.extname(cleanName).toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();

    const isImage = ALLOWED_IMAGE_EXTS.has(ext) && ALLOWED_IMAGE_MIMES.has(mime);
    const isWord = ALLOWED_WORD_EXTS.has(ext) && ALLOWED_WORD_MIMES.has(mime);
    const isPdf = ALLOWED_PDF_EXTS.has(ext) && ALLOWED_PDF_MIMES.has(mime);

    if (!isImage && !isWord && !isPdf) {
      return cb(
        new Error(
          'Định dạng không hợp lệ. Chỉ cho phép ảnh (.jpg, .jpeg, .png, .webp), PDF (.pdf) hoặc Word (.doc, .docx).'
        )
      );
    }

    file.decodedName = cleanName;
    file.detectedType = isImage ? 'image' : isPdf ? 'pdf' : 'word';
    file.detectedExt = ext;
    cb(null, true);
  }
}).single('file');

function validateMaterialSize(req, res, next) {
  if (!req.file) return next();
  if (req.file.detectedType === 'image' && req.file.size > MAX_IMAGE_BYTES) {
    return res.status(400).json({
      message: 'Tài liệu dạng hình ảnh vượt quá dung lượng tối đa 5 MB/tệp.'
    });
  }
  if ((req.file.detectedType === 'word' || req.file.detectedType === 'pdf') && req.file.size > MAX_DOC_BYTES) {
    return res.status(400).json({
      message: 'Tài liệu dạng PDF hoặc Word vượt quá dung lượng tối đa 15 MB/tệp.'
    });
  }
  next();
}

function wrapMulter(multerMiddleware) {
  return (req, res, next) => {
    multerMiddleware(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            message: 'Dung lượng tệp vượt quá giới hạn cho phép (Ảnh tối đa 5 MB, PDF và Word tối đa 15 MB).'
          });
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
          return res.status(400).json({
            message: 'Mỗi lần tải lên tối đa 10 ảnh.'
          });
        }
        return res.status(400).json({ message: `Lỗi tải tệp: ${err.message}` });
      }
      return res.status(400).json({ message: err.message || 'Tệp tải lên không hợp lệ.' });
    });
  };
}

module.exports = {
  MAX_IMAGE_BYTES,
  MAX_WORD_BYTES: MAX_DOC_BYTES,
  MAX_DOC_BYTES,
  decodeOriginalFilename,
  uploadSingleImage: wrapMulter(uploadSingleImage),
  uploadHomeworkAttachments: wrapMulter(uploadHomeworkAttachments),
  uploadHomeworkSubmissionImages: wrapMulter(uploadHomeworkSubmissionImages),
  uploadMaterialFile: [wrapMulter(uploadMaterialFile), validateMaterialSize]
};
