const express = require('express');
const { Readable } = require('stream');
const pool = require('../config/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { uploadSingleImage, uploadHomeworkAttachments } = require('../middleware/upload');
const { uploadBufferToCloudinary, deleteFromCloudinary } = require('../config/cloudinary');
const { getVietnamNow, normalizeVietnamDateTime } = require('../utils/time');

const router = express.Router();
router.use(authenticate, requireAdmin);

const VALID_GRADES = new Set([6, 7, 8, 9]);

function parseStudentIds(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  }
  const str = String(raw).trim();
  if (!str) return [];
  try {
    const parsed = JSON.parse(str);
    if (Array.isArray(parsed)) {
      return parsed.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    }
  } catch (_) {
    // Ho tro danh sach phan cach bang dau phay
  }
  return str
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

// Danh sach BTVN nhe: chi SELECT cac cot thong ke va tieu de
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT
         h.id,
         h.title,
         h.due_at,
         h.target_type,
         h.target_grade,
         (h.attachment_url IS NOT NULL) AS legacy_has_attachment,
         COALESCE(ha.attachment_count, 0) AS table_attachment_count,
         h.created_at,
         h.updated_at,
         COUNT(ht.id) AS total_assigned,
         SUM(CASE WHEN ht.status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
         SUM(CASE WHEN ht.status = 'submitted' THEN 1 ELSE 0 END) AS submitted_count,
         SUM(CASE WHEN ht.status = 'reviewed' THEN 1 ELSE 0 END) AS reviewed_count
       FROM homeworks h
       LEFT JOIN (
         SELECT homework_id, COUNT(*) AS attachment_count
         FROM homework_attachments
         GROUP BY homework_id
       ) ha ON ha.homework_id = h.id
       LEFT JOIN homework_targets ht ON ht.homework_id = h.id
       GROUP BY h.id, ha.attachment_count
       ORDER BY h.created_at DESC, h.id DESC`
    );

    return res.json({
      homeworks: rows.map((r) => {
        const tableCount = Number(r.table_attachment_count || 0);
        const attachmentCount = tableCount > 0 ? tableCount : r.legacy_has_attachment ? 1 : 0;
        return {
          id: r.id,
          title: r.title,
          due_at: r.due_at,
          target_type: r.target_type,
          target_grade: r.target_grade,
          has_attachment: attachmentCount > 0,
          attachment_count: attachmentCount,
          created_at: r.created_at,
          updated_at: r.updated_at,
          total_assigned: Number(r.total_assigned || 0),
          pending_count: Number(r.pending_count || 0),
          submitted_count: Number(r.submitted_count || 0),
          reviewed_count: Number(r.reviewed_count || 0)
        };
      })
    });
  } catch (error) {
    console.error('Loi lay danh sach BTVN:', error);
    return res.status(500).json({ message: 'Không thể tải danh sách bài tập về nhà.' });
  }
});

// Danh sach bai nop nhe cua hoc sinh (dem tong so anh va so anh da cham)
router.get('/submissions', async (req, res) => {
  try {
    const homeworkId = req.query.homework_id ? Number(req.query.homework_id) : null;
    const grade = req.query.grade ? Number(req.query.grade) : null;
    const studentId = req.query.student_id ? Number(req.query.student_id) : null;
    const status = String(req.query.status || '').trim();

    let sql = `
      SELECT
        ht.id AS target_id,
        ht.homework_id,
        ht.student_id,
        ht.status,
        ht.submitted_at,
        ht.teacher_comment,
        ht.reviewed_at,
        h.title AS homework_title,
        h.due_at,
        s.full_name AS student_name,
        s.grade AS student_grade,
        COUNT(hsi.id) AS image_count,
        SUM(CASE WHEN hsi.annotated_image_url IS NOT NULL THEN 1 ELSE 0 END) AS annotated_count
      FROM homework_targets ht
      INNER JOIN homeworks h ON h.id = ht.homework_id
      INNER JOIN students s ON s.id = ht.student_id
      LEFT JOIN homework_submission_images hsi ON hsi.homework_target_id = ht.id
      WHERE 1 = 1
    `;
    const params = [];

    if (homeworkId) {
      sql += ' AND ht.homework_id = ?';
      params.push(homeworkId);
    }
    if (grade && VALID_GRADES.has(grade)) {
      sql += ' AND s.grade = ?';
      params.push(grade);
    }
    if (studentId) {
      sql += ' AND ht.student_id = ?';
      params.push(studentId);
    }
    if (['pending', 'submitted', 'reviewed'].includes(status)) {
      sql += ' AND ht.status = ?';
      params.push(status);
    }

    sql += `
      GROUP BY ht.id, h.title, h.due_at, s.full_name, s.grade
      ORDER BY
        CASE ht.status
          WHEN 'submitted' THEN 1
          WHEN 'pending' THEN 2
          WHEN 'reviewed' THEN 3
        END ASC,
        COALESCE(ht.submitted_at, h.due_at) DESC,
        ht.id DESC
    `;

    const [rows] = await pool.query(sql, params);
    const submissions = rows.map((r) => ({
      ...r,
      image_count: Number(r.image_count || 0),
      annotated_count: Number(r.annotated_count || 0)
    }));

    return res.json({ submissions });
  } catch (error) {
    console.error('Loi tai danh sach bai nop:', error);
    return res.status(500).json({ message: 'Không thể tải danh sách nộp bài tập.' });
  }
});

// Chi tiet anh bai nop (bao gom anh goc va anh da khoanh loi / ghi chu)
router.get('/submissions/:targetId', async (req, res) => {
  try {
    const targetId = Number(req.params.targetId);
    const [[targets], [images]] = await Promise.all([
      pool.query(
        `SELECT
           ht.id AS target_id,
           ht.homework_id,
           ht.student_id,
           ht.status,
           ht.submitted_at,
           ht.teacher_comment,
           ht.reviewed_at,
           h.title AS homework_title,
           h.description AS homework_description,
           h.due_at,
           h.attachment_url,
           s.full_name AS student_name,
           s.grade AS student_grade
         FROM homework_targets ht
         INNER JOIN homeworks h ON h.id = ht.homework_id
         INNER JOIN students s ON s.id = ht.student_id
         WHERE ht.id = ?
         LIMIT 1`,
        [targetId]
      ),
      pool.query(
        `SELECT
           id,
           homework_target_id,
           image_url,
           annotated_image_url,
           annotated_at,
           uploaded_at,
           updated_at
         FROM homework_submission_images
         WHERE homework_target_id = ?
         ORDER BY id ASC`,
        [targetId]
      )
    ]);

    if (targets.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bản ghi nộp bài.' });
    }

    return res.json({
      submission: {
        ...targets[0],
        images
      }
    });
  } catch (error) {
    console.error('Loi tai chi tiet anh bai nop:', error);
    return res.status(500).json({ message: 'Không thể tải ảnh bài nộp của học sinh.' });
  }
});

// Proxy tai anh an toan danh cho Admin de ve tren HTML5 Canvas khong bi loi tainted canvas (CORS)
router.get('/submission-images/:imageId/proxy', async (req, res) => {
  try {
    const imageId = Number(req.params.imageId);
    const sourceType = String(req.query.source || 'original').trim();

    const [rows] = await pool.query(
      'SELECT id, image_url, annotated_image_url FROM homework_submission_images WHERE id = ? LIMIT 1',
      [imageId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy ảnh bài làm.' });
    }

    const rawUrl =
      sourceType === 'annotated' && rows[0].annotated_image_url
        ? rows[0].annotated_image_url
        : rows[0].image_url;

    const targetUrl = rawUrl.startsWith('/')
      ? `http://127.0.0.1:${process.env.PORT || 3000}${rawUrl}`
      : rawUrl;

    const upstream = await fetch(targetUrl);
    if (!upstream.ok || !upstream.body) {
      return res.status(502).json({ message: 'Không thể nạp ảnh từ kho lưu trữ.' });
    }

    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=60');
    const len = upstream.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);

    Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    console.error('Loi proxy anh Canvas:', error);
    if (!res.headersSent) {
      return res.status(500).json({ message: 'Lỗi máy chủ khi nạp ảnh vào trình vẽ.' });
    }
  }
});

// Luu anh bai lam da khoanh loi & ghi chu (giu nguyen anh goc image_url cua hoc sinh, thay the an toan ban cham cu)
router.post('/submission-images/:imageId/annotate', uploadSingleImage, async (req, res) => {
  try {
    const imageId = Number(req.params.imageId);
    if (!Number.isInteger(imageId) || imageId <= 0) {
      return res.status(400).json({ message: 'Mã ảnh bài nộp không hợp lệ.' });
    }
    if (!req.file) {
      return res.status(400).json({ message: 'Không nhận được dữ liệu ảnh đã chấm để lưu.' });
    }

    const [rows] = await pool.query(
      'SELECT id, homework_target_id, image_url, annotated_public_id FROM homework_submission_images WHERE id = ? LIMIT 1',
      [imageId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy ảnh bài nộp của học sinh.' });
    }

    const existing = rows[0];
    const uploaded = await uploadBufferToCloudinary(req.file.buffer, {
      subFolder: 'bai_lam_da_cham',
      resourceType: 'image'
    });

    const now = getVietnamNow();

    await pool.query(
      `UPDATE homework_submission_images
       SET annotated_image_url = ?, annotated_public_id = ?, annotated_at = ?, updated_at = ?
       WHERE id = ?`,
      [uploaded.secureUrl, uploaded.publicId, now, now, imageId]
    );

    if (existing.annotated_public_id) {
      deleteFromCloudinary(existing.annotated_public_id, 'image');
    }

    return res.json({
      message: 'Đã lưu ảnh chấm bài thành công.',
      image: {
        id: imageId,
        homework_target_id: existing.homework_target_id,
        image_url: existing.image_url,
        annotated_image_url: uploaded.secureUrl,
        annotated_at: now,
        updated_at: now
      }
    });
  } catch (error) {
    console.error('Loi luu anh da cham:', error);
    return res.status(500).json({ message: error.message || 'Lỗi máy chủ khi lưu ảnh đã chấm.' });
  }
});

// Xoa ban anh da cham de dua ve anh goc ban dau (khong xoa anh goc cua hoc sinh)
router.delete('/submission-images/:imageId/annotate', async (req, res) => {
  try {
    const imageId = Number(req.params.imageId);
    const [rows] = await pool.query(
      'SELECT id, homework_target_id, image_url, annotated_public_id FROM homework_submission_images WHERE id = ? LIMIT 1',
      [imageId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy ảnh bài nộp.' });
    }

    const existing = rows[0];
    const now = getVietnamNow();

    await pool.query(
      `UPDATE homework_submission_images
       SET annotated_image_url = NULL, annotated_public_id = NULL, annotated_at = NULL, updated_at = ?
       WHERE id = ?`,
      [now, imageId]
    );

    if (existing.annotated_public_id) {
      await deleteFromCloudinary(existing.annotated_public_id, 'image');
    }

    return res.json({
      message: 'Đã xóa bản chấm và khôi phục hiển thị ảnh bài làm gốc.',
      image: {
        id: imageId,
        homework_target_id: existing.homework_target_id,
        image_url: existing.image_url,
        annotated_image_url: null,
        annotated_at: null,
        updated_at: now
      }
    });
  } catch (error) {
    console.error('Loi xoa ban cham anh:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xóa bản chấm trên ảnh.' });
  }
});

// Giao vien danh dau da kiem tra (hoac mo khoa cho nop lai) va luu nhan xet
router.put('/submissions/:targetId/review', async (req, res) => {
  try {
    const targetId = Number(req.params.targetId);
    const teacherComment = String(req.body.teacher_comment || '').trim();
    const action = String(req.body.action || 'review').trim();

    const [rows] = await pool.query('SELECT id, status FROM homework_targets WHERE id = ? LIMIT 1', [targetId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bản ghi bài tập của học sinh.' });
    }

    const now = getVietnamNow();

    if (action === 'unlock') {
      const [imgs] = await pool.query(
        'SELECT COUNT(*) AS cnt FROM homework_submission_images WHERE homework_target_id = ?',
        [targetId]
      );
      const nextStatus = Number(imgs[0].cnt) > 0 ? 'submitted' : 'pending';
      await pool.query(
        'UPDATE homework_targets SET status = ?, teacher_comment = ?, reviewed_at = NULL WHERE id = ?',
        [nextStatus, teacherComment || null, targetId]
      );
      return res.json({ message: 'Đã mở khóa để học sinh có thể nộp bổ sung hoặc nộp lại bài.' });
    }

    await pool.query(
      "UPDATE homework_targets SET status = 'reviewed', teacher_comment = ?, reviewed_at = ? WHERE id = ?",
      [teacherComment || null, now, targetId]
    );

    return res.json({ message: 'Đã đánh dấu kiểm tra và lưu nhận xét cho học sinh.' });
  } catch (error) {
    console.error('Loi cham BTVN:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi lưu nhận xét bài tập.' });
  }
});

// Chi tiet 1 BTVN phia Admin (bao gom danh sach nhieu anh de bai dinh kem)
router.get('/:id', async (req, res) => {
  try {
    const homeworkId = Number(req.params.id);
    const [[rows], [attachmentRows]] = await Promise.all([
      pool.query(
        `SELECT id, title, description, due_at, target_type, target_grade, attachment_url, created_at, updated_at
         FROM homeworks
         WHERE id = ?
         LIMIT 1`,
        [homeworkId]
      ),
      pool.query(
        `SELECT id, image_url, created_at
         FROM homework_attachments
         WHERE homework_id = ?
         ORDER BY id ASC`,
        [homeworkId]
      )
    ]);

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bài tập.' });
    }

    const hw = rows[0];
    const attachments =
      attachmentRows.length > 0
        ? attachmentRows
        : hw.attachment_url
          ? [{ id: 0, image_url: hw.attachment_url, created_at: hw.created_at }]
          : [];

    return res.json({
      homework: {
        ...hw,
        attachments
      }
    });
  } catch (error) {
    console.error('Loi tai chi tiet BTVN:', error);
    return res.status(500).json({ message: 'Không thể tải chi tiết bài tập về nhà.' });
  }
});

// Giao BTVN moi (ho tro dinh kem nhieu anh de bai toi da 10 anh)
router.post('/', uploadHomeworkAttachments, async (req, res) => {
  const conn = await pool.getConnection();
  const uploadedAttachments = [];
  try {
    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    const dueAtRaw = String(req.body.due_at || '').trim();
    const targetType = String(req.body.target_type || '').trim();
    const targetGrade = req.body.target_grade ? Number(req.body.target_grade) : null;
    const customStudentIds = parseStudentIds(req.body.student_ids);

    if (!title) {
      return res.status(400).json({ message: 'Vui lòng nhập tiêu đề bài tập về nhà.' });
    }
    if (!description) {
      return res.status(400).json({ message: 'Vui lòng nhập nội dung yêu cầu bài tập.' });
    }

    const dueAt = normalizeVietnamDateTime(dueAtRaw);
    if (!dueAt) {
      return res.status(400).json({ message: 'Hạn nộp bài không đúng định dạng ngày giờ (UTC+7).' });
    }

    if (targetType !== 'grade' && targetType !== 'custom') {
      return res.status(400).json({ message: 'Vui lòng chọn hình thức giao bài theo khối lớp hoặc theo từng học sinh.' });
    }

    if (targetType === 'grade' && !VALID_GRADES.has(targetGrade)) {
      return res.status(400).json({ message: 'Vui lòng chọn khối lớp hợp lệ (Lớp 6, 7, 8 hoặc 9).' });
    }

    if (targetType === 'custom' && customStudentIds.length === 0) {
      return res.status(400).json({ message: 'Vui lòng chọn ít nhất một học sinh để giao bài tập.' });
    }

    let targetStudents = [];
    if (targetType === 'grade') {
      const [rows] = await conn.query('SELECT id FROM students WHERE grade = ?', [targetGrade]);
      targetStudents = rows.map((r) => r.id);
    } else {
      const [rows] = await conn.query('SELECT id FROM students WHERE id IN (?)', [customStudentIds]);
      targetStudents = rows.map((r) => r.id);
    }

    if (targetStudents.length === 0) {
      return res.status(400).json({
        message: 'Không có học sinh nào thuộc nhóm vừa chọn. Vui lòng thêm học sinh trước khi giao bài.'
      });
    }

    const incomingFiles = Array.isArray(req.files) ? req.files : [];
    if (incomingFiles.length > 0) {
      const results = await Promise.all(
        incomingFiles.map((file) =>
          uploadBufferToCloudinary(file.buffer, {
            subFolder: 'de_btvn',
            resourceType: 'image'
          })
        )
      );
      uploadedAttachments.push(...results);
    }

    const firstAttachment = uploadedAttachments[0] || null;
    const now = getVietnamNow();
    await conn.beginTransaction();

    const [hwRes] = await conn.query(
      `INSERT INTO homeworks
        (title, description, due_at, target_type, target_grade, attachment_url, attachment_public_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        description,
        dueAt,
        targetType,
        targetType === 'grade' ? targetGrade : null,
        firstAttachment ? firstAttachment.secureUrl : null,
        firstAttachment ? firstAttachment.publicId : null,
        now,
        now
      ]
    );

    const homeworkId = hwRes.insertId;

    if (uploadedAttachments.length > 0) {
      const bulkAttachments = uploadedAttachments.map((att) => [
        homeworkId,
        att.secureUrl,
        att.publicId,
        now
      ]);
      await conn.query(
        'INSERT INTO homework_attachments (homework_id, image_url, image_public_id, created_at) VALUES ?',
        [bulkAttachments]
      );
    }

    const bulkTargets = targetStudents.map((stId) => [homeworkId, stId, 'pending']);
    await conn.query('INSERT INTO homework_targets (homework_id, student_id, status) VALUES ?', [bulkTargets]);

    await conn.commit();
    const attachNote =
      uploadedAttachments.length > 0 ? ` (kèm ${uploadedAttachments.length} ảnh đề bài)` : '';
    return res.status(201).json({
      message: `Đã giao BTVN cho ${targetStudents.length} học sinh thành công${attachNote}.`,
      homeworkId
    });
  } catch (error) {
    await conn.rollback();
    if (uploadedAttachments.length > 0) {
      await Promise.allSettled(
        uploadedAttachments.map((att) => deleteFromCloudinary(att.publicId, 'image'))
      );
    }
    console.error('Loi giao BTVN:', error);
    return res.status(500).json({ message: error.message || 'Lỗi máy chủ khi giao bài tập về nhà.' });
  } finally {
    conn.release();
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const homeworkId = Number(req.params.id);
    const [[hws], [hwAtts], [subImgs]] = await Promise.all([
      pool.query('SELECT id, title, attachment_public_id FROM homeworks WHERE id = ? LIMIT 1', [homeworkId]),
      pool.query('SELECT image_public_id FROM homework_attachments WHERE homework_id = ?', [homeworkId]),
      pool.query(
        `SELECT hsi.image_public_id, hsi.annotated_public_id
         FROM homework_submission_images hsi
         INNER JOIN homework_targets ht ON ht.id = hsi.homework_target_id
         WHERE ht.homework_id = ?`,
        [homeworkId]
      )
    ]);

    if (hws.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bài tập cần xóa.' });
    }

    await pool.query('DELETE FROM homeworks WHERE id = ?', [homeworkId]);

    const allPublicIds = Array.from(
      new Set(
        [
          hws[0].attachment_public_id,
          ...hwAtts.map((x) => x.image_public_id),
          ...subImgs.flatMap((x) => [x.image_public_id, x.annotated_public_id])
        ].filter(Boolean)
      )
    );

    Promise.allSettled(allPublicIds.map((pid) => deleteFromCloudinary(pid, 'image')));

    return res.json({ message: `Đã xóa bài tập "${hws[0].title}".` });
  } catch (error) {
    console.error('Loi xoa BTVN:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xóa bài tập về nhà.' });
  }
});

module.exports = router;
