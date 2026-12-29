require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const compression = require('compression');

const { bootstrapOnStartup } = require('./utils/bootstrap');
const { getVietnamNow, VN_TIMEZONE } = require('./utils/time');
const { LOCAL_UPLOAD_ROOT } = require('./config/cloudinary');
const { authenticate } = require('./middleware/auth');
const {
  invalidateSyncVersion,
  getAdminSyncScopes,
  getStudentSyncScopes
} = require('./utils/syncVersion');

const authRoutes = require('./routes/authRoutes');
const studentAdminRoutes = require('./routes/studentAdminRoutes');
const scoreAdminRoutes = require('./routes/scoreAdminRoutes');
const attendanceAdminRoutes = require('./routes/attendanceAdminRoutes');
const homeworkAdminRoutes = require('./routes/homeworkAdminRoutes');
const materialRoutes = require('./routes/materialRoutes');
const studentPortalRoutes = require('./routes/studentPortalRoutes');

const app = express();

// Bat ETag va nen Gzip toan bo phan hoi JSON, HTML, CSS, JS
app.set('etag', 'weak');
app.use(compression());

function parseAllowedOrigins() {
  const raw = (process.env.CORS_ORIGINS || '').trim();
  if (!raw || raw === '*') return null;
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

const allowedOrigins = parseAllowedOrigins();

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || !allowedOrigins) {
        return callback(null, true);
      }
      const normalizedOrigin = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }
      return callback(new Error(`Ten mien ${origin} chua duoc cap quyen trong CORS_ORIGINS.`));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'If-None-Match'],
    exposedHeaders: ['ETag']
  })
);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Kiem soat Cache HTTP ETag (tra ngay 304 Not Modified khi If-None-Match khop) va lam moi phien ban dong bo sau thao tac ghi
app.use('/api', (req, res, next) => {
  if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'private, must-revalidate, max-age=0');
    const origJson = res.json.bind(res);
    res.json = (body) => {
      if ((!res.statusCode || res.statusCode === 200) && body !== undefined) {
        const raw = JSON.stringify(body);
        const hash = crypto.createHash('sha1').update(raw).digest('base64url');
        const etag = `W/"${Buffer.byteLength(raw).toString(16)}-${hash}"`;
        res.setHeader('ETag', etag);

        const inm = req.headers['if-none-match'];
        if (inm) {
          const cleanTag = etag.replace(/^W\//, '');
          const matched = inm
            .split(',')
            .map((s) => s.trim().replace(/^W\//, ''))
            .some((candidate) => candidate === cleanTag || candidate === '*');
          if (matched) {
            res.status(304);
            return res.end();
          }
        }
      }
      return origJson(body);
    };
  } else if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        invalidateSyncVersion();
      }
    });
  }
  next();
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timezone: VN_TIMEZONE,
    serverTimeVietnam: getVietnamNow()
  });
});

// API kiem tra moc phien ban du lieu cuc nhe cho dong bo ngam (ho tro ETag 304)
app.get('/api/sync/version', authenticate, async (req, res) => {
  try {
    if (req.user.role === 'admin') {
      const payload = await getAdminSyncScopes();
      return res.json(payload);
    }
    const payload = await getStudentSyncScopes(req.user.studentId, req.user.studentGrade);
    return res.json(payload);
  } catch (err) {
    console.error('Loi kiem tra phien ban dong bo:', err);
    return res.status(500).json({ message: 'Không thể kiểm tra trạng thái đồng bộ.' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/admin/students', studentAdminRoutes);
app.use('/api/admin/scores', scoreAdminRoutes);
app.use('/api/admin', attendanceAdminRoutes);
app.use('/api/admin/homeworks', homeworkAdminRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/student', studentPortalRoutes);

app.use('/local-uploads', express.static(LOCAL_UPLOAD_ROOT));

const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir));

app.use('/api/*', (req, res) => {
  res.status(404).json({ message: 'Đường dẫn API không tồn tại.' });
});

app.use((err, req, res, next) => {
  if (err && err.message && err.message.includes('CORS_ORIGINS')) {
    return res.status(403).json({ message: 'Tên miền giao diện chưa được cho phép kết nối tới máy chủ API.' });
  }
  console.error('Loi he thong:', err);
  return res.status(500).json({ message: 'Đã xảy ra lỗi không mong muốn trên máy chủ.' });
});

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  try {
    await bootstrapOnStartup();
    console.log('Ket noi MySQL va kiem tra bang du lieu thanh cong.');
  } catch (dbErr) {
    console.error('Canh bao: Chua the khoi tao CSDL MySQL khi khoi dong:', dbErr.message);
  }

  app.listen(PORT, () => {
    console.log(`May chu Quan ly lop Toan dang chay tai http://localhost:${PORT} (Mui gio: ${VN_TIMEZONE})`);
  });
}

startServer();
