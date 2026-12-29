const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { authenticate, requireAdmin, invalidateAuthUserCache } = require('../middleware/auth');
const { PIN_REGEX } = require('../utils/bootstrap');
const { getVietnamNow, isValidDateOnly } = require('../utils/time');
const { deleteFromCloudinary } = require('../config/cloudinary');

const router = express.Router();
router.use(authenticate, requireAdmin);

const VALID_GRADES = new Set([6, 7, 8, 9]);
const USERNAME_REGEX = /^[a-z0-9_.-]{3,40}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

function validateSchedules(schedules) {
  if (!Array.isArray(schedules)) return [];
  const cleaned = [];
  for (const item of schedules) {
    const day = Number(item.day_of_week);
    const start = String(item.start_time || '').trim();
    const end = String(item.end_time || '').trim();

    if (!Number.isInteger(day) || day < 1 || day > 7) {
      throw new Error('Thứ trong lịch học không hợp lệ (chọn từ Thứ Hai đến Chủ Nhật).');
    }
    if (!TIME_REGEX.test(start) || !TIME_REGEX.test(end)) {
      throw new Error('Khung giờ học phải đúng định dạng HH:mm (ví dụ 17:30 - 19:00).');
    }
    if (start >= end) {
      throw new Error('Giờ kết thúc buổi học phải lớn hơn giờ bắt đầu.');
    }
    cleaned.push({ day_of_week: day, start_time: start, end_time: end });
  }
  return cleaned;
}

function validateMockScores(mockScores) {
  if (!Array.isArray(mockScores)) return [];
  const cleaned = [];
  for (const item of mockScores) {
    if (item.score === '' || item.score === null || item.score === undefined) continue;
    const scoreNum = Number(item.score);
    if (Number.isNaN(scoreNum) || scoreNum < 0 || scoreNum > 10) {
      throw new Error('Điểm kiểm tra thử phải là số từ 0 đến 10.');
    }
    const examDate = item.exam_date ? String(item.exam_date).trim() : null;
    if (examDate && !isValidDateOnly(examDate)) {
      throw new Error('Ngày kiểm tra thử không hợp lệ (YYYY-MM-DD).');
    }
    const note = String(item.note || '').trim().slice(0, 255);
    cleaned.push({
      score: Number(scoreNum.toFixed(2)),
      exam_date: examDate || null,
      note
    });
  }
  return cleaned;
}

router.get('/', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const grade = req.query.grade ? Number(req.query.grade) : null;
    const school = String(req.query.school || '').trim();

    let sql = `
      SELECT
        s.id,
        s.user_id,
        u.username,
        s.full_name,
        s.grade,
        s.school,
        s.student_phone,
        s.parent_phone,
        s.address,
        s.current_cycle_number,
        s.created_at,
        s.updated_at,
        COUNT(a.id) AS current_sessions_count
      FROM students s
      INNER JOIN users u ON u.id = s.user_id
      LEFT JOIN attendance_sessions a ON a.student_id = s.id AND a.tuition_cycle_id IS NULL
      WHERE 1 = 1
    `;
    const params = [];

    if (search) {
      sql += ' AND (s.full_name LIKE ? OR u.username LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    if (grade && VALID_GRADES.has(grade)) {
      sql += ' AND s.grade = ?';
      params.push(grade);
    }
    if (school) {
      sql += ' AND s.school LIKE ?';
      params.push(`%${school}%`);
    }

    sql += ' GROUP BY s.id, u.username ORDER BY s.grade ASC, s.full_name ASC';

    const [students] = await pool.query(sql, params);
    if (students.length === 0) {
      return res.json({ students: [] });
    }

    const studentIds = students.map((s) => s.id);
    const [[schedules], [mockScores]] = await Promise.all([
      pool.query(
        `SELECT id, student_id, day_of_week, start_time, end_time
         FROM student_schedules
         WHERE student_id IN (?)
         ORDER BY day_of_week ASC, start_time ASC`,
        [studentIds]
      ),
      pool.query(
        `SELECT id, student_id, score, exam_date, note, created_at
         FROM mock_scores
         WHERE student_id IN (?)
         ORDER BY COALESCE(exam_date, '1970-01-01') DESC, id DESC`,
        [studentIds]
      )
    ]);

    const scheduleMap = new Map();
    for (const sch of schedules) {
      if (!scheduleMap.has(sch.student_id)) scheduleMap.set(sch.student_id, []);
      scheduleMap.get(sch.student_id).push(sch);
    }

    const scoreMap = new Map();
    for (const sc of mockScores) {
      if (!scoreMap.has(sc.student_id)) scoreMap.set(sc.student_id, []);
      scoreMap.get(sc.student_id).push(sc);
    }

    const enriched = students.map((st) => ({
      ...st,
      current_sessions_count: Number(st.current_sessions_count || 0),
      schedules: scheduleMap.get(st.id) || [],
      mock_scores: scoreMap.get(st.id) || []
    }));

    return res.json({ students: enriched });
  } catch (error) {
    console.error('Loi lay danh sach hoc sinh:', error);
    return res.status(500).json({ message: 'Không thể tải danh sách học sinh.' });
  }
});

router.post('/', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const fullName = String(req.body.full_name || '').trim();
    const grade = Number(req.body.grade);
    const school = String(req.body.school || '').trim();
    const studentPhone = String(req.body.student_phone || '').trim();
    const parentPhone = String(req.body.parent_phone || '').trim();
    const address = String(req.body.address || '').trim();
    const username = String(req.body.username || '').trim().toLowerCase();
    const pin = String(req.body.pin || '').trim();

    if (!fullName) {
      return res.status(400).json({ message: 'Vui lòng nhập họ và tên học sinh.' });
    }
    if (!VALID_GRADES.has(grade)) {
      return res.status(400).json({ message: 'Khối lớp của học sinh phải là lớp 6, 7, 8 hoặc 9.' });
    }
    if (!USERNAME_REGEX.test(username)) {
      return res.status(400).json({
        message: 'Tên đăng nhập phải từ 3-40 ký tự, viết liền không dấu (chỉ gồm chữ cái thường, số, dấu chấm, gạch ngang hoặc gạch dưới).'
      });
    }
    if (!PIN_REGEX.test(pin)) {
      return res.status(400).json({ message: 'Mật mã ban đầu của học sinh phải gồm đúng 6 chữ số (0-9).' });
    }

    let schedules = [];
    let mockScores = [];
    try {
      schedules = validateSchedules(req.body.schedules);
      mockScores = validateMockScores(req.body.mock_scores);
    } catch (validationErr) {
      return res.status(400).json({ message: validationErr.message });
    }

    await conn.beginTransaction();

    const [existingUsers] = await conn.query('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
    if (existingUsers.length > 0) {
      await conn.rollback();
      return res.status(409).json({ message: `Tên đăng nhập "${username}" đã được sử dụng. Vui lòng chọn tên khác.` });
    }

    const now = getVietnamNow();
    const pinHash = await bcrypt.hash(pin, 10);

    const [userResult] = await conn.query(
      'INSERT INTO users (username, pin_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [username, pinHash, 'student', now, now]
    );
    const userId = userResult.insertId;

    const [studentResult] = await conn.query(
      `INSERT INTO students
        (user_id, full_name, grade, school, student_phone, parent_phone, address, current_cycle_number, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [userId, fullName, grade, school, studentPhone, parentPhone, address, now, now]
    );
    const studentId = studentResult.insertId;

    if (schedules.length > 0) {
      const schValues = schedules.map((sch) => [studentId, sch.day_of_week, sch.start_time, sch.end_time]);
      await conn.query(
        'INSERT INTO student_schedules (student_id, day_of_week, start_time, end_time) VALUES ?',
        [schValues]
      );
    }

    if (mockScores.length > 0) {
      const scValues = mockScores.map((sc) => [studentId, sc.score, sc.exam_date, sc.note, now]);
      await conn.query(
        'INSERT INTO mock_scores (student_id, score, exam_date, note, created_at) VALUES ?',
        [scValues]
      );
    }

    await conn.commit();
    return res.status(201).json({
      message: 'Thêm học sinh mới thành công.',
      studentId
    });
  } catch (error) {
    await conn.rollback();
    console.error('Loi them hoc sinh:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi thêm học sinh.' });
  } finally {
    conn.release();
  }
});

router.put('/:id', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const studentId = Number(req.params.id);
    const fullName = String(req.body.full_name || '').trim();
    const grade = Number(req.body.grade);
    const school = String(req.body.school || '').trim();
    const studentPhone = String(req.body.student_phone || '').trim();
    const parentPhone = String(req.body.parent_phone || '').trim();
    const address = String(req.body.address || '').trim();
    const username = req.body.username ? String(req.body.username).trim().toLowerCase() : null;

    if (!fullName) {
      return res.status(400).json({ message: 'Vui lòng nhập họ và tên học sinh.' });
    }
    if (!VALID_GRADES.has(grade)) {
      return res.status(400).json({ message: 'Khối lớp của học sinh phải là lớp 6, 7, 8 hoặc 9.' });
    }
    if (username && !USERNAME_REGEX.test(username)) {
      return res.status(400).json({
        message: 'Tên đăng nhập phải từ 3-40 ký tự, viết liền không dấu.'
      });
    }

    let schedules = [];
    let mockScores = null;
    try {
      schedules = validateSchedules(req.body.schedules);
      if (Array.isArray(req.body.mock_scores)) {
        mockScores = validateMockScores(req.body.mock_scores);
      }
    } catch (validationErr) {
      return res.status(400).json({ message: validationErr.message });
    }

    await conn.beginTransaction();

    const [students] = await conn.query('SELECT id, user_id FROM students WHERE id = ? LIMIT 1', [studentId]);
    if (students.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: 'Không tìm thấy học sinh cần cập nhật.' });
    }

    const userId = students[0].user_id;
    const now = getVietnamNow();

    if (username) {
      const [dupUsers] = await conn.query(
        'SELECT id FROM users WHERE username = ? AND id != ? LIMIT 1',
        [username, userId]
      );
      if (dupUsers.length > 0) {
        await conn.rollback();
        return res.status(409).json({ message: `Tên đăng nhập "${username}" đã thuộc về tài khoản khác.` });
      }
      await conn.query('UPDATE users SET username = ?, updated_at = ? WHERE id = ?', [username, now, userId]);
    }

    await conn.query(
      `UPDATE students
       SET full_name = ?, grade = ?, school = ?, student_phone = ?, parent_phone = ?, address = ?, updated_at = ?
       WHERE id = ?`,
      [fullName, grade, school, studentPhone, parentPhone, address, now, studentId]
    );

    await conn.query('DELETE FROM student_schedules WHERE student_id = ?', [studentId]);
    if (schedules.length > 0) {
      const schValues = schedules.map((sch) => [studentId, sch.day_of_week, sch.start_time, sch.end_time]);
      await conn.query(
        'INSERT INTO student_schedules (student_id, day_of_week, start_time, end_time) VALUES ?',
        [schValues]
      );
    }

    if (mockScores !== null) {
      await conn.query('DELETE FROM mock_scores WHERE student_id = ?', [studentId]);
      if (mockScores.length > 0) {
        const scValues = mockScores.map((sc) => [studentId, sc.score, sc.exam_date, sc.note, now]);
        await conn.query(
          'INSERT INTO mock_scores (student_id, score, exam_date, note, created_at) VALUES ?',
          [scValues]
        );
      }
    }

    await conn.commit();
    invalidateAuthUserCache(userId);
    return res.json({ message: 'Cập nhật thông tin học sinh thành công.' });
  } catch (error) {
    await conn.rollback();
    console.error('Loi cap nhat hoc sinh:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi cập nhật học sinh.' });
  } finally {
    conn.release();
  }
});

router.post('/:id/reset-pin', async (req, res) => {
  try {
    const studentId = Number(req.params.id);
    const newPin = String(req.body.newPin || '').trim();

    if (!PIN_REGEX.test(newPin)) {
      return res.status(400).json({ message: 'Mật mã đặt lại phải gồm đúng 6 chữ số (0-9).' });
    }

    const [students] = await pool.query('SELECT user_id, full_name FROM students WHERE id = ? LIMIT 1', [studentId]);
    if (students.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy học sinh.' });
    }

    const pinHash = await bcrypt.hash(newPin, 10);
    const now = getVietnamNow();
    await pool.query('UPDATE users SET pin_hash = ?, updated_at = ? WHERE id = ?', [
      pinHash,
      now,
      students[0].user_id
    ]);

    return res.json({
      message: `Đã đặt lại mật mã 6 số cho học sinh ${students[0].full_name}.`
    });
  } catch (error) {
    console.error('Loi reset mat ma hoc sinh:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi đặt lại mật mã học sinh.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const studentId = Number(req.params.id);
    const [students] = await pool.query('SELECT id, user_id, full_name FROM students WHERE id = ? LIMIT 1', [
      studentId
    ]);

    if (students.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy học sinh cần xóa.' });
    }

    const [[attImages], [hwImages]] = await Promise.all([
      pool.query(
        'SELECT image_public_id FROM attendance_sessions WHERE student_id = ? AND image_public_id IS NOT NULL',
        [studentId]
      ),
      pool.query(
        `SELECT hsi.image_public_id, hsi.annotated_public_id
         FROM homework_submission_images hsi
         INNER JOIN homework_targets ht ON ht.id = hsi.homework_target_id
         WHERE ht.student_id = ?`,
        [studentId]
      )
    ]);

    await pool.query('DELETE FROM users WHERE id = ?', [students[0].user_id]);
    invalidateAuthUserCache(students[0].user_id);

    const publicIds = [
      ...attImages.map((r) => r.image_public_id),
      ...hwImages.flatMap((r) => [r.image_public_id, r.annotated_public_id])
    ].filter(Boolean);

    Promise.allSettled(publicIds.map((pid) => deleteFromCloudinary(pid, 'image')));

    return res.json({ message: `Đã xóa hồ sơ và tài khoản của học sinh ${students[0].full_name}.` });
  } catch (error) {
    console.error('Loi xoa hoc sinh:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xóa học sinh.' });
  }
});

module.exports = router;
