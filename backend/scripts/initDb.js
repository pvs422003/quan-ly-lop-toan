require('dotenv').config();
const pool = require('../config/db');
const { runSchemaSql } = require('../utils/bootstrap');

async function main() {
  try {
    console.log('Dang khoi tao bang co so du lieu MySQL...');
    await runSchemaSql();
    console.log('Khoi tao co so du lieu thanh cong.');
  } catch (error) {
    console.error('Loi khoi tao co so du lieu:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
