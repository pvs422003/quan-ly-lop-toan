const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { getVietnamNow } = require('./time');

const PIN_REGEX = /^\d{6}$/;

const PERFORMANCE_INDEXES = [
  { table: 'students', index: 'idx_students_grade_name', columns: '(grade, full_name)' },
  { table: 'student_schedules', index: 'idx_schedules_day_start', columns: '(day_of_week, start_time)' },
  { table: 'mock_scores', index: 'idx_mock_scores_student_date', columns: '(student_id, exam_date)' },
  { table: 'tuition_cycles', index: 'idx_cycles_student_num', columns: '(student_id, cycle_number)' },
  { table: 'attendance_sessions', index: 'idx_attendance_student_cycle_at', columns: '(student_id, tuition_cycle_id, attended_at)' },
  { table: 'attendance_sessions', index: 'idx_attendance_updated', columns: '(updated_at)' },
  { table: 'homeworks', index: 'idx_homeworks_created', columns: '(created_at)' },
  { table: 'homeworks', index: 'idx_homeworks_grade', columns: '(target_grade)' },
  { table: 'homework_targets', index: 'idx_hw_targets_student_status', columns: '(student_id, status)' },
  { table: 'homework_targets', index: 'idx_hw_targets_submitted', columns: '(submitted_at)' },
  { table: 'materials', index: 'idx_materials_grade_created', columns: '(grade, created_at)' }
];

async function ensurePerformanceIndexes() {
  const [existingRows] = await pool.query(
    `SELECT TABLE_NAME, INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()`
  );

  const existingSet = new Set(
    existingRows.map((r) => `${String(r.TABLE_NAME).toLowerCase()}.${String(r.INDEX_NAME).toLowerCase()}`)
  );

  for (const item of PERFORMANCE_INDEXES) {
    const key = `${item.table.toLowerCase()}.${item.index.toLowerCase()}`;
    if (!existingSet.has(key)) {
      try {
        await pool.query(`ALTER TABLE ${item.table} ADD INDEX ${item.index} ${item.columns}`);
      } catch (err) {
        if (!String(err.message || '').includes('Duplicate key name')) {
          console.error(`Khong the tao chi muc ${item.index}:`, err.message);
        }
      }
    }
  }
}

async function runSchemaSql() {
  const schemaPath = path.join(__dirname, '..', 'sql', 'schema.sql');
  const rawSql = fs.readFileSync(schemaPath, 'utf8');

  const statements = rawSql
    .split(';')
    .map((stmt) =>
      stmt
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim()
    )
    .filter((stmt) => stmt.length > 0);

  for (const stmt of statements) {
    await pool.query(stmt);
  }

  // Tu dong bo sung cot session_type cho CSDL da khoi tao truoc do
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'attendance_sessions'
       AND COLUMN_NAME = 'session_type'
     LIMIT 1`
  );
  if (cols.length === 0) {
    await pool.query(
      `ALTER TABLE attendance_sessions
       ADD COLUMN session_type ENUM('regular', 'extra', 'makeup') NOT NULL DEFAULT 'regular'
       AFTER schedule_slot`
    );
  }

  // Tu dong mo rong ENUM file_type cua bang materials de ho tro tep PDF tren CSDL da tao truoc do
  const [matCols] = await pool.query(
    `SELECT COLUMN_TYPE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'materials'
       AND COLUMN_NAME = 'file_type'
     LIMIT 1`
  );
  if (matCols.length > 0 && !String(matCols[0].COLUMN_TYPE || '').toLowerCase().includes("'pdf'")) {
    await pool.query(
      `ALTER TABLE materials
       MODIFY COLUMN file_type ENUM('image', 'word', 'pdf') NOT NULL`
    );
  }

  // Bo sung an toan cac cot luu anh da cham BTVN neu CSDL cu chua co
  const [hwImgCols] = await pool.query(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'homework_submission_images'`
  );
  const hwImgColSet = new Set(hwImgCols.map((c) => String(c.COLUMN_NAME).toLowerCase()));
  const extraHwCols = [
    { name: 'annotated_image_url', ddl: 'ADD COLUMN annotated_image_url VARCHAR(500) DEFAULT NULL' },
    { name: 'annotated_public_id', ddl: 'ADD COLUMN annotated_public_id VARCHAR(255) DEFAULT NULL' },
    { name: 'annotated_at', ddl: 'ADD COLUMN annotated_at DATETIME DEFAULT NULL' },
    { name: 'updated_at', ddl: 'ADD COLUMN updated_at DATETIME DEFAULT NULL' }
  ];
  for (const col of extraHwCols) {
    if (!hwImgColSet.has(col.name)) {
      await pool.query(`ALTER TABLE homework_submission_images ${col.ddl}`);
    }
  }

  await ensurePerformanceIndexes();
}

async function seedInitialAdmin({ username, pin, forceReset = false }) {
  const cleanUsername = String(username || '').trim().toLowerCase();
  const cleanPin = String(pin || '').trim();

  if (!cleanUsername || cleanUsername.length < 3) {
    throw new Error('Tên đăng nhập admin phải có ít nhất 3 ký tự.');
  }
  if (!PIN_REGEX.test(cleanPin)) {
    throw new Error('Mật mã admin bắt buộc gồm đúng 6 chữ số (0-9).');
  }

  const now = getVietnamNow();
  const pinHash = await bcrypt.hash(cleanPin, 10);

  const [existing] = await pool.query('SELECT id, role FROM users WHERE username = ?', [cleanUsername]);

  if (existing.length > 0) {
    if (!forceReset) {
      return { created: false, updated: false, username: cleanUsername };
    }
    await pool.query(
      'UPDATE users SET pin_hash = ?, role = ?, updated_at = ? WHERE id = ?',
      [pinHash, 'admin', now, existing[0].id]
    );
    return { created: false, updated: true, username: cleanUsername };
  }

  await pool.query(
    'INSERT INTO users (username, pin_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    [cleanUsername, pinHash, 'admin', now, now]
  );
  return { created: true, updated: false, username: cleanUsername };
}

async function bootstrapOnStartup() {
  await runSchemaSql();

  const [admins] = await pool.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
  if (admins.length === 0) {
    const envUser = (process.env.ADMIN_INIT_USERNAME || '').trim();
    const envPin = (process.env.ADMIN_INIT_PIN || '').trim();
    if (envUser && PIN_REGEX.test(envPin)) {
      await seedInitialAdmin({ username: envUser, pin: envPin, forceReset: false });
      console.log(`Da khoi tao tai khoan admin mac dinh: ${envUser}`);
    }
  }
}

module.exports = {
  PIN_REGEX,
  runSchemaSql,
  seedInitialAdmin,
  bootstrapOnStartup
};
