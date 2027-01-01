const express = require('express');
const pool = require('../config/db');
const { authenticate, requireStudent } = require('../middleware/auth');
const { uploadHomeworkSubmissionImages } = require('../middleware/upload');
const { uploadBufferToCloudinary, deleteFromCloudinary } = require('../config/cloudinary');
const { getVietnamNow } = require('../utils/time');

const router = express.Router();

// Moi API phia hoc sinh bat buoc xac thuc va chi thao tac tren req.user.studentId trich xuat tu token/DB
router.use(authenticate, requireStudent);

router.get('/overview', async (req, res) => {
  try {
    const studentId = req.user.studentId;

    const [[students], [schedules], [currentSessions], [cycles]] = await Promise.all([
      pool.query(
        `SELECT id, full_name, grade, school, current_cycle_number, updated_at
         FROM students
         WHERE id = ?
         LIMIT 1`,
        [studentId]
      ),
      pool.query(
        `SELECT id, day_of_week, start_time, end_time
         FROM student_schedules
         WHERE student_id = ?
         ORDER BY day_of_week ASC, start_time ASC`,
        [studentId]
      ),
      pool.query(
        `SELECT id, attended_at, session_date, schedule_slot, session_type, image_url, note
         FROM attendance_sessions
         WHERE student_id = ? AND tuition_cycle_id IS NULL
         ORDER BY attended_at DESC, id DESC`,
        [studentId]
      ),
      pool.query(
        `SELECT id, cycle_number, sessions_count, started_at, closed_at, note
         FROM tuition_cycles
         WHERE student_id = ?
         ORDER BY cycle_number DESC, id DESC`,
        [studentId]
      )
    ]);

    if (students.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy hồ sơ học sinh.' });
    }

    return res.json({
      student: students[0],
      schedules,
      current_sessions_count: currentSessions.length,
      target_sessions: 12,
      current_sessions: currentSessions,
      history_cycles: cycles
    });
  } catch (error) {
    console.error('Loi tai tong quan hoc sinh:', error);
    return res.status(500).json({ message: 'Không thể tải dữ liệu học tập cá nhân.' });
  }
});

// Lay bang diem 5 cot cua hoc sinh dang dang nhap (sap xep cu -> moi theo exam_date ASC, id ASC)
router.get('/scores', async (req, res) => {
  try {
    const studentId = req.user.studentId;

    const [scores] = await pool.query(
      `SELECT id, score_type, score, exam_date, note, created_at, updated_at
       FROM student_scores
       WHERE student_id = ?
       ORDER BY exam_date ASC, id ASC`,
      [studentId]
    );

    return res.json({ scores });
  } catch (error) {
    console.error('Loi tai bang diem hoc sinh:', error);
    return res.status(500).json({ message: 'Không thể tải bảng điểm cá nhân.' });
  }
});

// Nap luoi chi tiet cac buoi hoc cua 1 chu ky cu khi hoc sinh bam mo
router.get('/cycles/:cycleId/sessions', async (req, res) => {
  try {
    const studentId = req.user.studentId;
    const cycleId = Number(req.params.cycleId);

    const [cycles] = await pool.query(
      'SELECT id FROM tuition_cycles WHERE id = ? AND student_id = ? LIMIT 1',
      [cycleId, studentId]
    );
    if (cycles.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy chu kỳ học của bạn.' });
    }

    const [sessions] = await pool.query(
      `SELECT id, tuition_cycle_id, attended_at, session_date, schedule_slot, session_type, image_url, note
       FROM attendance_sessions
       WHERE student_id = ? AND tuition_cycle_id = ?
       ORDER BY attended_at DESC, id DESC`,
      [studentId, cycleId]
    );

    return res.json({ sessions });
  } catch (error) {
    console.error('Loi tai chi tiet chu ky cu:', error);
    return res.status(500).json({ message: 'Không thể tải chi tiết buổi học của chu kỳ này.' });
  }
});

// Danh sach BTVN nhe kem moc cap nhat anh da cham de dong bo tuc thi khi giao vien ve cham bai
router.get('/homeworks', async (req, res) => {
  try {
    const studentId = req.user.studentId;

    const [homeworks] = await pool.query(
      `SELECT
         ht.id AS target_id,
         ht.homework_id,
         ht.status,
         ht.submitted_at,
         ht.reviewed_at,
         h.title,
         h.due_at,
         h.created_at,
         h.updated_at,
         COALESCE(MAX(COALESCE(hsi.updated_at, hsi.annotated_at, hsi.uploaded_at)), '') AS last_image_updated_at
       FROM homework_targets ht
       INNER JOIN homeworks h ON h.id = ht.homework_id
       LEFT JOIN homework_submission_images hsi ON hsi.homework_target_id = ht.id
       WHERE ht.student_id = ?
       GROUP BY ht.id, h.title, h.due_at, h.created_at, h.updated_at`,
      [studentId]
    );

    return res.json({ homeworks });
  } catch (error) {
    console.error('Loi tai danh sach BTVN hoc sinh:', error);
    return res.status(500).json({ message: 'Không thể tải danh sách bài tập về nhà.' });
  }
});

// Chi tiet 1 BTVN (bao gom danh sach anh de bai, anh bai lam goc va anh da cham cua dung studentId)
router.get('/homeworks/:targetId', async (req, res) => {
  try {
    const studentId = req.user.studentId;
    const targetId = Number(req.params.targetId);

    const [[targets], [attachmentRows], [images]] = await Promise.all([
      pool.query(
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
           h.created_at,
           h.updated_at
         FROM homework_targets ht
         INNER JOIN homeworks h ON h.id = ht.homework_id
         WHERE ht.id = ? AND ht.student_id = ?
         LIMIT 1`,
        [targetId, studentId]
      ),
      pool.query(
        `SELECT ha.id, ha.image_url, ha.created_at
         FROM homework_attachments ha
         INNER JOIN homework_targets ht ON ht.homework_id = ha.homework_id
         WHERE ht.id = ? AND ht.student_id = ?
         ORDER BY ha.id ASC`,
        [targetId, studentId]
      ),
      pool.query(
        `SELECT
           hsi.id,
           hsi.homework_target_id,
           hsi.image_url,
           hsi.annotated_image_url,
           hsi.annotated_at,
           hsi.uploaded_at,
           hsi.updated_at
         FROM homework_submission_images hsi
         INNER JOIN homework_targets ht ON ht.id = hsi.homework_target_id
         WHERE hsi.homework_target_id = ? AND ht.student_id = ?
         ORDER BY hsi.id ASC`,
        [targetId, studentId]
      )
    ]);

    if (targets.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bài tập được giao cho tài khoản của bạn.' });
    }

    const hwRow = targets[0];
    const attachments =
      attachmentRows.length > 0
        ? attachmentRows
        : hwRow.attachment_url
          ? [{ id: 0, image_url: hwRow.attachment_url, created_at: hwRow.created_at }]
          : [];

    return res.json({
      homework: {
        ...hwRow,
        attachments,
        images
      }
    });
  } catch (error) {
    console.error('Loi tai chi tiet BTVN hoc sinh:', error);
    return res.status(500).json({ message: 'Không thể tải chi tiết bài tập về nhà.' });
  }
});

// Hoc sinh nop hoac bo sung/nop lai nhieu anh bai lam truoc khi giao vien cham xong
router.post('/homeworks/:targetId/submit', uploadHomeworkSubmissionImages, async (req, res) => {
  const uploadedResults = [];
  try {
    const studentId = req.user.studentId;
    const targetId = Number(req.params.targetId);
    const mode = String(req.body.mode || 'append').trim();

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

    const uploads = await Promise.all(
      req.files.map((file) =>
        uploadBufferToCloudinary(file.buffer, {
          subFolder: 'bai_lam_hoc_sinh',
          resourceType: 'image'
        })
      )
    );
    uploadedResults.push(...uploads);

    const now = getVietnamNow();

    if (mode === 'replace') {
      const [oldImages] = await pool.query(
        'SELECT id, image_public_id, annotated_public_id FROM homework_submission_images WHERE homework_target_id = ?',
        [targetId]
      );
      await pool.query('DELETE FROM homework_submission_images WHERE homework_target_id = ?', [targetId]);
      const oldPids = oldImages.flatMap((img) => [img.image_public_id, img.annotated_public_id]).filter(Boolean);
      Promise.allSettled(oldPids.map((pid) => deleteFromCloudinary(pid, 'image')));
    }

    if (uploadedResults.length > 0) {
      const bulkValues = uploadedResults.map((up) => [targetId, up.secureUrl, up.publicId, now, now]);
      await pool.query(
        'INSERT INTO homework_submission_images (homework_target_id, image_url, image_public_id, uploaded_at, updated_at) VALUES ?',
        [bulkValues]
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
      'SELECT id, image_public_id, annotated_public_id FROM homework_submission_images WHERE id = ? AND homework_target_id = ? LIMIT 1',
      [imageId, targetId]
    );
    if (imgs.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy ảnh bài làm cần xóa.' });
    }

    await pool.query('DELETE FROM homework_submission_images WHERE id = ?', [imageId]);
    const pids = [imgs[0].image_public_id, imgs[0].annotated_public_id].filter(Boolean);
    await Promise.allSettled(pids.map((pid) => deleteFromCloudinary(pid, 'image')));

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
