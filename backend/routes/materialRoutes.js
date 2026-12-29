const express = require('express');
const { Readable } = require('stream');
const pool = require('../config/db');
const {
  authenticate,
  requireAdmin,
  signDownloadToken,
  verifyDownloadToken
} = require('../middleware/auth');
const { uploadMaterialFile } = require('../middleware/upload');
const { uploadBufferToCloudinary, deleteFromCloudinary } = require('../config/cloudinary');
const { getVietnamNow } = require('../utils/time');

const router = express.Router();
const VALID_GRADES = new Set([6, 7, 8, 9]);

function buildDownloadFilename(note, originalName, fileExt) {
  const ext = fileExt.startsWith('.') ? fileExt.toLowerCase() : `.${fileExt.toLowerCase()}`;
  let base = String(note || originalName || 'tai_lieu_toan')
    .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!base) base = 'tai_lieu_toan';
  if (base.toLowerCase().endsWith(ext)) {
    base = base.slice(0, -ext.length).trim();
  }
  const utf8Filename = `${base}${ext}`;

  const asciiBase = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9._ -]/g, '')
    .trim()
    .replace(/\s+/g, '_');

  const asciiFallback = `${asciiBase || 'tai_lieu_toan'}${ext}`;
  return { utf8Filename, asciiFallback };
}

// Danh sach tai lieu nhe: chi SELECT cac cot tieu de can thiet, khong tra file_url trong danh sach
// Hoc sinh bat buoc bi khoa dung khoi lop cua minh (neu yeu cau lop khac -> 403 Forbidden)
router.get('/', authenticate, async (req, res) => {
  try {
    const hasGradeParam = req.query.grade !== undefined && String(req.query.grade).trim() !== '';
    let requestedGrade = hasGradeParam ? Number(req.query.grade) : null;
    const search = String(req.query.search || '').trim();

    if (req.user.role === 'student') {
      const studentGrade = Number(req.user.studentGrade);
      if (hasGradeParam && requestedGrade !== studentGrade) {
        return res.status(403).json({
          message: `Bạn không có quyền truy cập tài liệu ngoài khối Lớp ${studentGrade}.`
        });
      }
      requestedGrade = studentGrade;
    }

    let sql = `
      SELECT
        id,
        grade,
        note,
        file_ext,
        file_type,
        file_size,
        created_at,
        updated_at
      FROM materials
      WHERE 1 = 1
    `;
    const params = [];

    if (requestedGrade && VALID_GRADES.has(requestedGrade)) {
      sql += ' AND grade = ?';
      params.push(requestedGrade);
    }

    if (search) {
      sql += ' AND (note LIKE ? OR original_filename LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    sql += ' ORDER BY created_at DESC, id DESC';

    const [materials] = await pool.query(sql, params);
    return res.json({ materials });
  } catch (error) {
    console.error('Loi lay kho tai lieu:', error);
    return res.status(500).json({ message: 'Không thể tải danh sách tài liệu học tập.' });
  }
});

// Chi tiet 1 tai lieu (nap luoi khi nguoi dung bam mo xo xuong hoac xem truoc anh)
router.get('/:id', authenticate, async (req, res) => {
  try {
    const materialId = Number(req.params.id);
    if (!Number.isInteger(materialId) || materialId <= 0) {
      return res.status(400).json({ message: 'Mã tài liệu không hợp lệ.' });
    }

    const [rows] = await pool.query(
      `SELECT
         id,
         grade,
         note,
         original_filename,
         file_ext,
         file_type,
         mime_type,
         file_size,
         file_url,
         created_at,
         updated_at
       FROM materials
       WHERE id = ?
       LIMIT 1`,
      [materialId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy tài liệu.' });
    }

    const material = rows[0];
    if (req.user.role === 'student' && Number(material.grade) !== Number(req.user.studentGrade)) {
      return res.status(403).json({
        message: 'Bạn không có quyền xem tài liệu của khối lớp khác.'
      });
    }

    return res.json({ material });
  } catch (error) {
    console.error('Loi lay chi tiet tai lieu:', error);
    return res.status(500).json({ message: 'Không thể tải chi tiết tài liệu.' });
  }
});

// Tai len tai lieu hinh anh (<= 5MB), PDF (<= 15MB) hoac Word .doc/.docx (<= 15MB)
router.post('/', authenticate, requireAdmin, ...uploadMaterialFile, async (req, res) => {
  try {
    const grade = Number(req.body.grade);
    const note = String(req.body.note || '').trim();

    if (!VALID_GRADES.has(grade)) {
      return res.status(400).json({ message: 'Vui lòng chọn mục Lớp 6, Lớp 7, Lớp 8 hoặc Lớp 9.' });
    }
    if (!note) {
      return res.status(400).json({ message: 'Vui lòng nhập ghi chú hoặc tên hiển thị cho tài liệu.' });
    }
    if (!req.file) {
      return res.status(400).json({ message: 'Vui lòng chọn tệp hình ảnh, PDF hoặc Word cần tải lên.' });
    }

    const isWord = req.file.detectedType === 'word';
    const isPdf = req.file.detectedType === 'pdf';
    const resourceType = isWord || isPdf ? 'raw' : 'image';

    const uploaded = await uploadBufferToCloudinary(req.file.buffer, {
      subFolder: `tai_lieu_lop_${grade}`,
      resourceType,
      extension: req.file.detectedExt
    });

    const now = getVietnamNow();
    const mimeType = isPdf
      ? 'application/pdf'
      : isWord
        ? req.file.detectedExt === '.docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/msword'
        : req.file.mimetype;

    const [insertRes] = await pool.query(
      `INSERT INTO materials
        (grade, note, original_filename, file_ext, file_type, mime_type, file_size, file_url, public_id, resource_type, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        grade,
        note.slice(0, 255),
        req.file.decodedName.slice(0, 255),
        req.file.detectedExt,
        req.file.detectedType,
        mimeType,
        req.file.size,
        uploaded.secureUrl,
        uploaded.publicId,
        uploaded.resourceType,
        now,
        now
      ]
    );

    return res.status(201).json({
      message: `Đã tải tài liệu lên mục Lớp ${grade} thành công.`,
      materialId: insertRes.insertId
    });
  } catch (error) {
    console.error('Loi upload tai lieu:', error);
    return res.status(500).json({ message: error.message || 'Lỗi máy chủ khi tải tài liệu lên.' });
  }
});

// Sua ghi chu hoac chuyen muc lop cua tai lieu
router.put('/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const materialId = Number(req.params.id);
    const note = String(req.body.note || '').trim();
    const grade = req.body.grade ? Number(req.body.grade) : null;

    if (!note) {
      return res.status(400).json({ message: 'Ghi chú tên tài liệu không được để trống.' });
    }
    if (grade !== null && !VALID_GRADES.has(grade)) {
      return res.status(400).json({ message: 'Mục khối lớp không hợp lệ.' });
    }

    const [rows] = await pool.query('SELECT id, grade FROM materials WHERE id = ? LIMIT 1', [materialId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy tài liệu cần chỉnh sửa.' });
    }

    const nextGrade = grade || rows[0].grade;
    const now = getVietnamNow();

    await pool.query('UPDATE materials SET note = ?, grade = ?, updated_at = ? WHERE id = ?', [
      note.slice(0, 255),
      nextGrade,
      now,
      materialId
    ]);

    return res.json({ message: 'Cập nhật ghi chú tài liệu thành công.' });
  } catch (error) {
    console.error('Loi sua tai lieu:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi cập nhật tài liệu.' });
  }
});

router.delete('/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const materialId = Number(req.params.id);
    const [rows] = await pool.query(
      'SELECT id, note, public_id, resource_type FROM materials WHERE id = ? LIMIT 1',
      [materialId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy tài liệu cần xóa.' });
    }

    await pool.query('DELETE FROM materials WHERE id = ?', [materialId]);
    await deleteFromCloudinary(rows[0].public_id, rows[0].resource_type);

    return res.json({ message: `Đã xóa tài liệu "${rows[0].note}".` });
  } catch (error) {
    console.error('Loi xoa tai lieu:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xóa tài liệu.' });
  }
});

// Tao duong dan tai tep ngan han (bat buoc kiem tra dung khoi lop 403 doi voi hoc sinh)
router.post('/:id/download-link', authenticate, async (req, res) => {
  try {
    const materialId = Number(req.params.id);
    const [rows] = await pool.query('SELECT id, grade FROM materials WHERE id = ? LIMIT 1', [materialId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy tài liệu.' });
    }

    if (req.user.role === 'student' && Number(rows[0].grade) !== Number(req.user.studentGrade)) {
      return res.status(403).json({
        message: 'Bạn không có quyền tải tài liệu của khối lớp khác.'
      });
    }

    const dlToken = signDownloadToken({
      materialId,
      userId: req.user.id,
      role: req.user.role,
      studentGrade: req.user.studentGrade
    });

    return res.json({
      downloadPath: `/materials/${materialId}/download?token=${encodeURIComponent(dlToken)}`
    });
  } catch (error) {
    console.error('Loi tao link tai tai lieu:', error);
    return res.status(500).json({ message: 'Không thể khởi tạo liên kết tải tài liệu.' });
  }
});

router.get('/:id/download', async (req, res) => {
  try {
    const materialId = Number(req.params.id);
    const token = String(req.query.token || '').trim();
    if (!token) {
      return res.status(401).send('Thiếu mã xác thực tải tài liệu.');
    }

    let decoded;
    try {
      decoded = verifyDownloadToken(token);
    } catch (_) {
      return res.status(401).send('Liên kết tải tài liệu đã hết hạn. Vui lòng bấm tải lại.');
    }

    if (Number(decoded.materialId) !== materialId) {
      return res.status(403).send('Mã tải tài liệu không khớp.');
    }

    const [rows] = await pool.query(
      'SELECT id, grade, note, original_filename, file_ext, mime_type, file_url FROM materials WHERE id = ? LIMIT 1',
      [materialId]
    );
    if (rows.length === 0) {
      return res.status(404).send('Tài liệu không tồn tại.');
    }

    const mat = rows[0];
    if (decoded.role === 'student' && Number(mat.grade) !== Number(decoded.studentGrade)) {
      return res.status(403).send('Bạn không có quyền tải tài liệu của khối lớp khác.');
    }

    const targetUrl = mat.file_url.startsWith('/')
      ? `http://127.0.0.1:${process.env.PORT || 3000}${mat.file_url}`
      : mat.file_url;

    const upstream = await fetch(targetUrl);
    if (!upstream.ok || !upstream.body) {
      return res.status(502).send('Không thể kết nối kho lưu trữ để tải tệp.');
    }

    const { utf8Filename, asciiFallback } = buildDownloadFilename(
      mat.note,
      mat.original_filename,
      mat.file_ext
    );

    const dispositionMode = String(req.query.inline || '') === '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', mat.mime_type || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${dispositionMode}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(utf8Filename)}`
    );

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }

    Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    console.error('Loi tai tep tai lieu:', error);
    if (!res.headersSent) {
      return res.status(500).send('Lỗi máy chủ khi tải tài liệu.');
    }
  }
});

module.exports = router;
