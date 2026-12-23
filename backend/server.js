require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');

const { bootstrapOnStartup } = require('./utils/bootstrap');
const { getVietnamNow, VN_TIMEZONE } = require('./utils/time');
const { LOCAL_UPLOAD_ROOT, isCloudinaryConfigured } = require('./config/cloudinary');

const authRoutes = require('./routes/authRoutes');
const studentAdminRoutes = require('./routes/studentAdminRoutes');
const attendanceAdminRoutes = require('./routes/attendanceAdminRoutes');
const homeworkAdminRoutes = require('./routes/homeworkAdminRoutes');
const materialRoutes = require('./routes/materialRoutes');
const studentPortalRoutes = require('./routes/studentPortalRoutes');

const app = express();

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
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timezone: VN_TIMEZONE,
    serverTimeVietnam: getVietnamNow()
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/admin/students', studentAdminRoutes);
app.use('/api/admin', attendanceAdminRoutes);
app.use('/api/admin/homeworks', homeworkAdminRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/student', studentPortalRoutes);

// Phuc vu tep thu nghiem cuc bo khi chay dev chua dien khoa Cloudinary
app.use('/local-uploads', express.static(LOCAL_UPLOAD_ROOT));

// Phuc vu tinh thu muc frontend khi chay thu cuc bo tren cung cong Express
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
