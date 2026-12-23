const express = require('express');
const pool = require('../config/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { uploadSingleImage } = require('../middleware/upload');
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

router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT
         h.id,
         h.title,
         h.description,
         h.due_at,
         h.target_type,
         h.target_grade,
         h.attachment_url,
         h.created_at,
         COUNT(ht.id) AS total_assigned,
         SUM(CASE WHEN ht.status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
         SUM(CASE WHEN ht.status = 'submitted' THEN 1 ELSE 0 END) AS submitted_count,
         SUM(CASE WHEN ht.status = 'reviewed' THEN 1 ELSE 0 END) AS reviewed_count
       FROM homeworks h
       LEFT JOIN homework_targets ht ON ht.homework_id = h.id
       GROUP BY h.id
       ORDER BY h.created_at DESC, h.id DESC`
    );

    return res.json({
      homeworks: rows.map((r) => ({
        ...r,
        total_assigned: Number(r.total_assigned || 0),
        pending_count: Number(r.pending_count || 0),
        submitted_count: Number(r.submitted_count || 0),
        reviewed_count: Number(r.reviewed_count || 0)
      }))
    });
  } catch (error) {
    console.error('Loi lay danh sach BTVN:', error);
    return res.status(500).json({ message: 'Không thể tải danh sách bài tập về nhà.' });
  }
});

// 3.5. Giao BTVN moi (han nop tinh theo mui gio Viet Nam UTC+7)
router.post('/', uploadSingleImage, async (req, res) => {
  const conn = await pool.getConnection();
  let uploadedAttachment = null;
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

    if (req.file) {
      uploadedAttachment = await uploadBufferToCloudinary(req.file.buffer, {
        subFolder: 'de_btvn',
        resourceType: 'image'
      });
    }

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
        uploadedAttachment ? uploadedAttachment.secureUrl : null,
        uploadedAttachment ? uploadedAttachment.publicId : null,
        now,
        now
      ]
    );

    const homeworkId = hwRes.insertId;
    for (const stId of targetStudents) {
      await conn.query(
        'INSERT INTO homework_targets (homework_id, student_id, status) VALUES (?, ?, ?)',
        [homeworkId, stId, 'pending']
      );
    }

    await conn.commit();
    return res.status(201).json({
      message: `Đã giao BTVN cho ${targetStudents.length} học sinh thành công.`,
      homeworkId
    });
  } catch (error) {
    await conn.rollback();
    if (uploadedAttachment) {
      await deleteFromCloudinary(uploadedAttachment.publicId, 'image');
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
    const [hws] = await pool.query('SELECT id, title, attachment_public_id FROM homeworks WHERE id = ? LIMIT 1', [
      homeworkId
    ]);
    if (hws.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bài tập cần xóa.' });
    }

    const [subImgs] = await pool.query(
      `SELECT hsi.image_public_id
       FROM homework_submission_images hsi
       INNER JOIN homework_targets ht ON ht.id = hsi.homework_target_id
       WHERE ht.homework_id = ?`,
      [homeworkId]
    );

    await pool.query('DELETE FROM homeworks WHERE id = ?', [homeworkId]);

    const allPublicIds = [
      hws[0].attachment_public_id,
      ...subImgs.map((x) => x.image_public_id)
    ].filter(Boolean);

    Promise.allSettled(allPublicIds.map((pid) => deleteFromCloudinary(pid, 'image')));

    return res.json({ message: `Đã xóa bài tập "${hws[0].title}".` });
  } catch (error) {
    console.error('Loi xoa BTVN:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xóa bài tập về nhà.' });
  }
});

// Danh sach bai nop cua hoc sinh kem bo loc theo lop, hoc sinh, trang thai, bai tap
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
        h.description AS homework_description,
        h.due_at,
        h.attachment_url,
        s.full_name AS student_name,
        s.grade AS student_grade,
        s.school AS student_school
      FROM homework_targets ht
      INNER JOIN homeworks h ON h.id = ht.homework_id
      INNER JOIN students s ON s.id = ht.student_id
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
      ORDER BY
        CASE ht.status
          WHEN 'submitted' THEN 1
          WHEN 'pending' THEN 2
          WHEN 'reviewed' THEN 3
        END ASC,
        COALESCE(ht.submitted_at, h.due_at) DESC,
        ht.id DESC
    `;

    const [targets] = await pool.query(sql, params);
    if (targets.length === 0) {
      return res.json({ submissions: [] });
    }

    const targetIds = targets.map((t) => t.target_id);
    const [images] = await pool.query(
      `SELECT id, homework_target_id, image_url, uploaded_at
       FROM homework_submission_images
       WHERE homework_target_id IN (?)
       ORDER BY id ASC`,
      [targetIds]
    );

    const imgMap = new Map();
    for (const img of images) {
      if (!imgMap.has(img.homework_target_id)) imgMap.set(img.homework_target_id, []);
      imgMap.get(img.homework_target_id).push(img);
    }

    const submissions = targets.map((t) => ({
      ...t,
      images: imgMap.get(t.target_id) || []
    }));

    return res.json({ submissions });
  } catch (error) {
    console.error('Loi tai danh sach bai nop:', error);
    return res.status(500).json({ message: 'Không thể tải danh sách nộp bài tập.' });
  }
});

// Giao vien danh dau da kiem tra (hoac mo khoa cho nop lai) va luu nhan xet
router.put('/submissions/:targetId/review', async (req, res) => {
  try {
    const targetId = Number(req.params.targetId);
    const teacherComment = String(req.body.teacher_comment || '').trim();
    const action = String(req.body.action || 'review').trim(); // 'review' | 'unlock'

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

module.exports = router;
