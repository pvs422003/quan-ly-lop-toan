const express = require('express');
const pool = require('../config/db');
const { authenticate, requireStudent } = require('../middleware/auth');
const { uploadHomeworkSubmissionImages } = require('../middleware/upload');
const { uploadBufferToCloudinary, deleteFromCloudinary } = require('../config/cloudinary');
const { getVietnamNow } = require('../utils/time');

const router = express.Router();

// Moi API phia hoc sinh bat buoc xac thuc va chi thao tac tren req.user.studentId cua chinh minh
router.use(authenticate, requireStudent);

router.get('/overview', async (req, res) => {
  try {
    const studentId = req.user.studentId;

    const [students] = await pool.query(
      `SELECT id, full_name, grade, school, student_phone, parent_phone, address, current_cycle_number
       FROM students
       WHERE id = ?
       LIMIT 1`,
      [studentId]
    );
    if (students.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy hồ sơ học sinh.' });
    }

    const [schedules] = await pool.query(
      `SELECT id, day_of_week, start_time, end_time
       FROM student_schedules
       WHERE student_id = ?
       ORDER BY day_of_week ASC, start_time ASC`,
      [studentId]
    );

    const [mockScores] = await pool.query(
      `SELECT id, score, exam_date, note, created_at
       FROM mock_scores
       WHERE student_id = ?
       ORDER BY COALESCE(exam_date, '1970-01-01') DESC, id DESC`,
      [studentId]
    );

    const [currentSessions] = await pool.query(
      `SELECT id, attended_at, session_date, schedule_slot, session_type, image_url, note
       FROM attendance_sessions
       WHERE student_id = ? AND tuition_cycle_id IS NULL
       ORDER BY attended_at DESC, id DESC`,
      [studentId]
    );

    const [cycles] = await pool.query(
      `SELECT id, cycle_number, sessions_count, started_at, closed_at, note
       FROM tuition_cycles
       WHERE student_id = ?
       ORDER BY cycle_number DESC, id DESC`,
      [studentId]
    );

    let archivedSessions = [];
    if (cycles.length > 0) {
      const cycleIds = cycles.map((c) => c.id);
      const [sessRows] = await pool.query(
        `SELECT id, tuition_cycle_id, attended_at, session_date, schedule_slot, session_type, image_url, note
         FROM attendance_sessions
         WHERE student_id = ? AND tuition_cycle_id IN (?)
         ORDER BY attended_at DESC, id DESC`,
        [studentId, cycleIds]
      );
      archivedSessions = sessRows;
    }

    const cycleMap = new Map();
    for (const s of archivedSessions) {
      if (!cycleMap.has(s.tuition_cycle_id)) cycleMap.set(s.tuition_cycle_id, []);
      cycleMap.get(s.tuition_cycle_id).push(s);
    }

    const historyCycles = cycles.map((c) => ({
      ...c,
      sessions: cycleMap.get(c.id) || []
    }));

    return res.json({
      student: students[0],
      schedules,
      mock_scores: mockScores,
      current_sessions_count: currentSessions.length,
      target_sessions: 12,
      current_sessions: currentSessions,
      history_cycles: historyCycles
    });
  } catch (error) {
    console.error('Loi tai tong quan hoc sinh:', error);
    return res.status(500).json({ message: 'Không thể tải dữ liệu học tập cá nhân.' });
  }
});

router.get('/homeworks', async (req, res) => {
  try {
    const studentId = req.user.studentId;

    const [targets] = await pool.query(
      `SELECT
         ht.id AS target_id,
         ht.homework_id,
         ht.status,
         ht.submitted_at,
         ht.teacher_comment,
         ht.reviewed_at,
         h.title,
         h.description,
         h.due_at,
         h.attachment_url,
         h.created_at
       FROM homework_targets ht
       INNER JOIN homeworks h ON h.id = ht.homework_id
       WHERE ht.student_id = ?
       ORDER BY
         CASE ht.status
           WHEN 'pending' THEN 1
           WHEN 'submitted' THEN 2
           WHEN 'reviewed' THEN 3
         END ASC,
         h.due_at ASC,
         ht.id DESC`,
      [studentId]
    );

    if (targets.length === 0) {
      return res.json({ homeworks: [] });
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

    return res.json({
      homeworks: targets.map((t) => ({
        ...t,
        images: imgMap.get(t.target_id) || []
      }))
    });
  } catch (error) {
    console.error('Loi tai BTVN hoc sinh:', error);
    return res.status(500).json({ message: 'Không thể tải danh sách bài tập về nhà.' });
  }
});

// Hoc sinh nop hoac bo sung/nop lai nhieu anh bai lam truoc khi giao vien cham xong
router.post('/homeworks/:targetId/submit', uploadHomeworkSubmissionImages, async (req, res) => {
  const uploadedResults = [];
  try {
    const studentId = req.user.studentId;
    const targetId = Number(req.params.targetId);
    const mode = String(req.body.mode || 'append').trim(); // 'append' | 'replace'

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ message: 'Vui lòng chụp hoặc chọn ít nhất 1 ảnh bài làm để gửi.' });
    }

    const [targets] = await pool.query(
      'SELECT id, student_id, status FROM homework_targets WHERE id = ? AND student_id = ? LIMIT 1',
      [targetId, studentId]
    );
    if (targets.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bài tập được giao cho tài khoản của bạn.' });
    }

    if (targets[0].status === 'reviewed') {
      return res.status(400).json({
        message: 'Giáo viên đã kiểm tra và khóa bài nộp này. Bạn không thể chỉnh sửa thêm.'
      });
    }

    for (const file of req.files) {
      const up = await uploadBufferToCloudinary(file.buffer, {
        subFolder: 'bai_lam_hoc_sinh',
        resourceType: 'image'
      });
      uploadedResults.push(up);
    }

    const now = getVietnamNow();

    if (mode === 'replace') {
      const [oldImages] = await pool.query(
        'SELECT id, image_public_id FROM homework_submission_images WHERE homework_target_id = ?',
        [targetId]
      );
      await pool.query('DELETE FROM homework_submission_images WHERE homework_target_id = ?', [targetId]);
      Promise.allSettled(oldImages.map((img) => deleteFromCloudinary(img.image_public_id, 'image')));
    }

    for (const up of uploadedResults) {
      await pool.query(
        `INSERT INTO homework_submission_images (homework_target_id, image_url, image_public_id, uploaded_at)
         VALUES (?, ?, ?, ?)`,
        [targetId, up.secureUrl, up.publicId, now]
      );
    }

    await pool.query(
      "UPDATE homework_targets SET status = 'submitted', submitted_at = ? WHERE id = ? AND student_id = ?",
      [now, targetId, studentId]
    );

    return res.json({
      message: `Đã tải lên ${uploadedResults.length} ảnh bài làm lúc ${now} (UTC+7).`,
      submitted_at: now
    });
  } catch (error) {
    Promise.allSettled(uploadedResults.map((u) => deleteFromCloudinary(u.publicId, 'image')));
    console.error('Loi nop BTVN:', error);
    return res.status(500).json({ message: error.message || 'Lỗi máy chủ khi nộp bài tập.' });
  }
});

// Hoc sinh xoa 1 anh bai lam bi chup nham truoc khi giao vien cham
router.delete('/homeworks/:targetId/images/:imageId', async (req, res) => {
  try {
    const studentId = req.user.studentId;
    const targetId = Number(req.params.targetId);
    const imageId = Number(req.params.imageId);

    const [targets] = await pool.query(
      'SELECT id, status FROM homework_targets WHERE id = ? AND student_id = ? LIMIT 1',
      [targetId, studentId]
    );
    if (targets.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bài tập của bạn.' });
    }
    if (targets[0].status === 'reviewed') {
      return res.status(400).json({ message: 'Bài tập đã được giáo viên chấm xong, không thể xóa ảnh.' });
    }

    const [imgs] = await pool.query(
      'SELECT id, image_public_id FROM homework_submission_images WHERE id = ? AND homework_target_id = ? LIMIT 1',
      [imageId, targetId]
    );
    if (imgs.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy ảnh bài làm cần xóa.' });
    }

    await pool.query('DELETE FROM homework_submission_images WHERE id = ?', [imageId]);
    await deleteFromCloudinary(imgs[0].image_public_id, 'image');

    const [remaining] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM homework_submission_images WHERE homework_target_id = ?',
      [targetId]
    );
    if (Number(remaining[0].cnt) === 0) {
      await pool.query(
        "UPDATE homework_targets SET status = 'pending', submitted_at = NULL WHERE id = ?",
        [targetId]
      );
    }

    return res.json({ message: 'Đã xóa ảnh khỏi bài nộp.' });
  } catch (error) {
    console.error('Loi xoa anh bai nop:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xóa ảnh bài nộp.' });
  }
});

module.exports = router;
