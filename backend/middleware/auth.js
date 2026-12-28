const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const authUserCache = new Map();
const AUTH_CACHE_TTL_MS = 3000;

function invalidateAuthUserCache(userId = null) {
  if (userId) {
    authUserCache.delete(Number(userId));
  } else {
    authUserCache.clear();
  }
}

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
    const userId = Number(decoded.userId);

    const nowMs = Date.now();
    const cached = authUserCache.get(userId);
    if (cached && nowMs < cached.expiresAt) {
      req.user = { ...cached.user };
      return next();
    }

    // Gop truy van users va students bang 1 cau LEFT JOIN duy nhat de giam 50% do tre DB
    const [rows] = await pool.query(
      `SELECT
         u.id,
         u.username,
         u.role,
         s.id AS student_id,
         s.full_name AS student_name,
         s.grade AS student_grade
       FROM users u
       LEFT JOIN students s ON s.user_id = u.id
       WHERE u.id = ?
       LIMIT 1`,
      [userId]
    );

    if (rows.length === 0) {
      authUserCache.delete(userId);
      return res.status(401).json({ message: 'Tài khoản không còn tồn tại trên hệ thống.' });
    }

    const row = rows[0];
    if (row.role === 'student' && !row.student_id) {
      return res.status(403).json({ message: 'Hồ sơ học sinh chưa được liên kết hợp lệ.' });
    }

    const userObj = {
      id: row.id,
      username: row.username,
      role: row.role,
      studentId: row.role === 'student' ? row.student_id : null,
      studentName: row.role === 'student' ? row.student_name : null,
      studentGrade: row.role === 'student' ? Number(row.student_grade) : null
    };

    authUserCache.set(userId, {
      user: userObj,
      expiresAt: nowMs + AUTH_CACHE_TTL_MS
    });

    req.user = { ...userObj };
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
  invalidateAuthUserCache,
  authenticate,
  requireAdmin,
  requireStudent
};
