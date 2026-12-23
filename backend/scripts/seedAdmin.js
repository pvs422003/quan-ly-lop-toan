require('dotenv').config();
const pool = require('../config/db');
const { runSchemaSql, seedInitialAdmin } = require('../utils/bootstrap');

async function main() {
  const cliUser = process.argv[2];
  const cliPin = process.argv[3];
  const username = cliUser || process.env.ADMIN_INIT_USERNAME || 'giaovien';
  const pin = cliPin || process.env.ADMIN_INIT_PIN || '123456';

  try {
    await runSchemaSql();
    const result = await seedInitialAdmin({ username, pin, forceReset: true });
    if (result.created) {
      console.log(`Da tao tai khoan Admin dau tien: username="${result.username}", mat ma 6 so="${pin}"`);
    } else if (result.updated) {
      console.log(`Da cap nhat mat ma 6 so cho tai khoan Admin: username="${result.username}"`);
    }
  } catch (error) {
    console.error('Loi tao tai khoan Admin:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
