const jwt = require('jsonwebtoken');
const pool = require('../config/db');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim() === '') {
    return 'dev_fallback_jwt_secret_change_in_production_2026';
  }
  return secret;
}

function signAuthToken(payload) {
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  });
}

function signDownloadToken(payload) {
  return jwt.sign({ ...payload, purpose: 'material_download' }, getJwtSecret(), {
    expiresIn: '5m'
  });
}

function verifyDownloadToken(token) {
  const decoded = jwt.verify(token, getJwtSecret());
  if (decoded.purpose !== 'material_download') {
    throw new Error('Mã tải tệp không hợp lệ.');
  }
  return decoded;
}

async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' });
    }

    const token = authHeader.slice(7).trim();
    const decoded = jwt.verify(token, getJwtSecret());

    const [users] = await pool.query(
      'SELECT id, username, role FROM users WHERE id = ? LIMIT 1',
      [decoded.userId]
    );

    if (users.length === 0) {
      return res.status(401).json({ message: 'Tài khoản không còn tồn tại trên hệ thống.' });
    }

    const user = users[0];
    req.user = {
      id: user.id,
      username: user.username,
      role: user.role,
      studentId: null,
      studentGrade: null
    };

    if (user.role === 'student') {
      const [students] = await pool.query(
        'SELECT id, full_name, grade FROM students WHERE user_id = ? LIMIT 1',
        [user.id]
      );
      if (students.length === 0) {
        return res.status(403).json({ message: 'Hồ sơ học sinh chưa được liên kết hợp lệ.' });
      }
      req.user.studentId = students[0].id;
      req.user.studentName = students[0].full_name;
      req.user.studentGrade = students[0].grade;
    }

    next();
  } catch (err) {
    return res.status(401).json({ message: 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Bạn không có quyền truy cập chức năng dành cho giáo viên.' });
  }
  next();
}

function requireStudent(req, res, next) {
  if (!req.user || req.user.role !== 'student' || !req.user.studentId) {
    return res.status(403).json({ message: 'Chức năng này chỉ dành cho tài khoản học sinh.' });
  }
  next();
}

module.exports = {
  signAuthToken,
  signDownloadToken,
  verifyDownloadToken,
  authenticate,
  requireAdmin,
  requireStudent
};
