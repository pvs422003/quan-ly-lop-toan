const mysql = require('mysql2/promise');
require('dotenv').config();

function buildPoolConfig() {
  const baseOptions = {
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true,
    timezone: '+07:00',
    charset: 'utf8mb4'
  };

  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim() !== '') {
    const parsedUrl = new URL(process.env.DATABASE_URL.trim());
    const sslMode = (parsedUrl.searchParams.get('ssl-mode') || parsedUrl.searchParams.get('ssl') || '').toUpperCase();
    const useSsl =
      sslMode === 'REQUIRED' ||
      sslMode === 'TRUE' ||
      sslMode === '1' ||
      String(process.env.DB_SSL || '').toLowerCase() === 'true';

    return {
      ...baseOptions,
      host: parsedUrl.hostname,
      port: Number(parsedUrl.port || 3306),
      user: decodeURIComponent(parsedUrl.username),
      password: decodeURIComponent(parsedUrl.password),
      database: parsedUrl.pathname.replace(/^\//, ''),
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {})
    };
  }

  const useSsl = String(process.env.DB_SSL || '').toLowerCase() === 'true';
  return {
    ...baseOptions,
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'quan_ly_lop_toan',
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {})
  };
}

const pool = mysql.createPool(buildPoolConfig());

// Dong bo mui gio phien MySQL ve UTC+7 (Asia/Ho_Chi_Minh)
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+07:00'");
});

module.exports = pool;
