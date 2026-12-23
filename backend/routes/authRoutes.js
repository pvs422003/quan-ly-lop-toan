const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { authenticate, signAuthToken } = require('../middleware/auth');
const { PIN_REGEX } = require('../utils/bootstrap');
const { getVietnamNow } = require('../utils/time');

const router = express.Router();

router.post('/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const pin = String(req.body.pin || '').trim();

    if (!username) {
      return res.status(400).json({ message: 'Vui lòng nhập tên đăng nhập.' });
    }
    if (!PIN_REGEX.test(pin)) {
      return res.status(400).json({ message: 'Mật mã đăng nhập phải gồm đúng 6 chữ số (từ 0 đến 9).' });
    }

    const [users] = await pool.query(
      'SELECT id, username, pin_hash, role FROM users WHERE username = ? LIMIT 1',
      [username]
    );

    if (users.length === 0) {
      return res.status(401).json({ message: 'Tên đăng nhập hoặc mật mã 6 số không chính xác.' });
    }

    const user = users[0];
    const isMatch = await bcrypt.compare(pin, user.pin_hash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Tên đăng nhập hoặc mật mã 6 số không chính xác.' });
    }

    let studentProfile = null;
    if (user.role === 'student') {
      const [students] = await pool.query(
        'SELECT id, full_name, grade, school FROM students WHERE user_id = ? LIMIT 1',
        [user.id]
      );
      if (students.length === 0) {
        return res.status(403).json({ message: 'Tài khoản học sinh chưa được gắn hồ sơ lớp học.' });
      }
      studentProfile = students[0];
    }

    const token = signAuthToken({
      userId: user.id,
      role: user.role
    });

    return res.json({
      message: 'Đăng nhập thành công.',
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        studentId: studentProfile ? studentProfile.id : null,
        fullName: studentProfile ? studentProfile.full_name : 'Giáo viên',
        grade: studentProfile ? studentProfile.grade : null
      }
    });
  } catch (error) {
    console.error('Loi dang nhap:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xử lý đăng nhập.' });
  }
});

router.get('/me', authenticate, async (req, res) => {
  return res.json({
    user: {
      id: req.user.id,
      username: req.user.username,
      role: req.user.role,
      studentId: req.user.studentId,
      fullName: req.user.role === 'student' ? req.user.studentName : 'Giáo viên',
      grade: req.user.studentGrade
    }
  });
});

router.post('/change-pin', authenticate, async (req, res) => {
  try {
    const oldPin = String(req.body.oldPin || '').trim();
    const newPin = String(req.body.newPin || '').trim();
    const confirmPin = String(req.body.confirmPin || '').trim();

    if (!PIN_REGEX.test(oldPin) || !PIN_REGEX.test(newPin) || !PIN_REGEX.test(confirmPin)) {
      return res.status(400).json({
        message: 'Mật mã cũ và mật mã mới đều phải gồm đúng 6 chữ số (0-9).'
      });
    }

    if (newPin !== confirmPin) {
      return res.status(400).json({ message: 'Xác nhận mật mã mới không trùng khớp.' });
    }

    if (oldPin === newPin) {
      return res.status(400).json({ message: 'Mật mã mới phải khác mật mã hiện tại.' });
    }

    const [users] = await pool.query('SELECT id, pin_hash FROM users WHERE id = ? LIMIT 1', [req.user.id]);
    if (users.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });
    }

    const validOld = await bcrypt.compare(oldPin, users[0].pin_hash);
    if (!validOld) {
      return res.status(400).json({ message: 'Mật mã hiện tại không chính xác.' });
    }

    const newHash = await bcrypt.hash(newPin, 10);
    const now = getVietnamNow();
    await pool.query('UPDATE users SET pin_hash = ?, updated_at = ? WHERE id = ?', [
      newHash,
      now,
      req.user.id
    ]);

    return res.json({ message: 'Đổi mật mã 6 số thành công.' });
  } catch (error) {
    console.error('Loi doi mat ma:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi đổi mật mã.' });
  }
});

module.exports = router;
