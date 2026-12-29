const express = require('express');
const pool = require('../config/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { getVietnamNow, getVietnamDateToday, isValidDateOnly } = require('../utils/time');

const router = express.Router();
router.use(authenticate, requireAdmin);

const VALID_SCORE_TYPES = new Set(['KTTX', 'KTGK1', 'KTGK2', 'KTCK1', 'KTCK2']);

function parseAndValidateScoreInput(body) {
  const scoreType = String(body.score_type || '').trim().toUpperCase();
  if (!VALID_SCORE_TYPES.has(scoreType)) {
    return { error: 'Loại điểm không hợp lệ. Chỉ chấp nhận KTTX, KTGK1, KTGK2, KTCK1 hoặc KTCK2.' };
  }

  const rawScore = String(body.score ?? '').trim().replace(',', '.');
  if (!rawScore || !/^\d{1,2}(\.\d{1,2})?$/.test(rawScore)) {
    return { error: 'Điểm số không hợp lệ. Vui lòng nhập số từ 0 đến 10 (tối đa 2 chữ số thập phân).' };
  }

  const scoreNum = Number(rawScore);
  if (Number.isNaN(scoreNum) || scoreNum < 0 || scoreNum > 10) {
    return { error: 'Điểm số phải nằm trong khoảng từ 0 đến 10.' };
  }

  let examDate = body.exam_date ? String(body.exam_date).trim() : '';
  if (!examDate) {
    examDate = getVietnamDateToday();
  } else if (!isValidDateOnly(examDate)) {
    return { error: 'Ngày kiểm tra không đúng định dạng YYYY-MM-DD.' };
  }

  const note = String(body.note || '').trim().slice(0, 255);

  return {
    value: {
      scoreType,
      score: Number(scoreNum.toFixed(2)),
      examDate,
      note
    }
  };
}

// Lay bang diem cua 1 hoc sinh (sap xep cu -> moi theo exam_date ASC, id ASC)
router.get('/', async (req, res) => {
  try {
    const studentId = Number(req.query.student_id);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      return res.status(400).json({ message: 'Vui lòng chọn học sinh cần xem bảng điểm.' });
    }

    const [scores] = await pool.query(
      `SELECT id, student_id, score_type, score, exam_date, note, created_at, updated_at
       FROM student_scores
       WHERE student_id = ?
       ORDER BY exam_date ASC, id ASC`,
      [studentId]
    );

    return res.json({ scores });
  } catch (error) {
    console.error('Loi tai bang diem hoc sinh (admin):', error);
    return res.status(500).json({ message: 'Không thể tải bảng điểm của học sinh.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const studentId = Number(req.body.student_id);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      return res.status(400).json({ message: 'Vui lòng chọn học sinh trước khi lưu điểm.' });
    }

    const parsed = parseAndValidateScoreInput(req.body);
    if (parsed.error) {
      return res.status(400).json({ message: parsed.error });
    }

    const [students] = await pool.query('SELECT id, full_name FROM students WHERE id = ? LIMIT 1', [studentId]);
    if (students.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy học sinh.' });
    }

    const now = getVietnamNow();
    const { scoreType, score, examDate, note } = parsed.value;

    const [insertRes] = await pool.query(
      `INSERT INTO student_scores (student_id, score_type, score, exam_date, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [studentId, scoreType, score, examDate, note, now, now]
    );

    return res.status(201).json({
      message: `Đã lưu điểm ${score} (${scoreType}) cho ${students[0].full_name}.`,
      score: {
        id: insertRes.insertId,
        student_id: studentId,
        score_type: scoreType,
        score,
        exam_date: examDate,
        note,
        created_at: now,
        updated_at: now
      }
    });
  } catch (error) {
    console.error('Loi luu diem moi:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi lưu điểm.' });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const scoreId = Number(req.params.id);
    if (!Number.isInteger(scoreId) || scoreId <= 0) {
      return res.status(400).json({ message: 'Mã bản ghi điểm không hợp lệ.' });
    }

    const parsed = parseAndValidateScoreInput(req.body);
    if (parsed.error) {
      return res.status(400).json({ message: parsed.error });
    }

    const [existing] = await pool.query('SELECT id, student_id FROM student_scores WHERE id = ? LIMIT 1', [scoreId]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy con điểm cần chỉnh sửa.' });
    }

    const now = getVietnamNow();
    const { scoreType, score, examDate, note } = parsed.value;

    await pool.query(
      `UPDATE student_scores
       SET score_type = ?, score = ?, exam_date = ?, note = ?, updated_at = ?
       WHERE id = ?`,
      [scoreType, score, examDate, note, now, scoreId]
    );

    return res.json({
      message: 'Cập nhật điểm thành công.',
      score: {
        id: scoreId,
        student_id: existing[0].student_id,
        score_type: scoreType,
        score,
        exam_date: examDate,
        note,
        updated_at: now
      }
    });
  } catch (error) {
    console.error('Loi cap nhat diem:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi cập nhật điểm.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const scoreId = Number(req.params.id);
    if (!Number.isInteger(scoreId) || scoreId <= 0) {
      return res.status(400).json({ message: 'Mã bản ghi điểm không hợp lệ.' });
    }

    const [existing] = await pool.query('SELECT id FROM student_scores WHERE id = ? LIMIT 1', [scoreId]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy con điểm cần xóa.' });
    }

    await pool.query('DELETE FROM student_scores WHERE id = ?', [scoreId]);
    return res.json({ message: 'Đã xóa con điểm khỏi bảng điểm.' });
  } catch (error) {
    console.error('Loi xoa diem:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xóa điểm.' });
  }
});

module.exports = router;
