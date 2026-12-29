const crypto = require('crypto');
const pool = require('../config/db');

// Bo dem phien ban du lieu ngan han trong RAM, tu dong xoa ngay khi co thao tac ghi (POST/PUT/DELETE)
let versionCache = {
  expiresAt: 0,
  adminData: null,
  studentMap: new Map()
};

function invalidateSyncVersion() {
  versionCache.expiresAt = 0;
  versionCache.adminData = null;
  versionCache.studentMap.clear();
}

function makeHash(input) {
  return crypto.createHash('sha1').update(String(input)).digest('hex').slice(0, 16);
}

async function getAdminSyncScopes() {
  const nowMs = Date.now();
  if (versionCache.adminData && nowMs < versionCache.expiresAt) {
    return versionCache.adminData;
  }

  const [[stRow], [schRow], [scRow], [newScRow], [attRow], [cycRow], [hwRow], [htRow], [hsiRow], [matRow]] =
    await Promise.all([
      pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), "") AS m FROM students'),
      pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(id), 0) AS m FROM student_schedules'),
      pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(id), 0) AS m FROM mock_scores'),
      pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), "") AS m FROM student_scores'),
      pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), "") AS m FROM attendance_sessions'),
      pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(closed_at), "") AS m FROM tuition_cycles'),
      pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), "") AS m FROM homeworks'),
      pool.query(
        'SELECT COUNT(*) AS c, COALESCE(MAX(submitted_at), "") AS ms, COALESCE(MAX(reviewed_at), "") AS mr, SUM(CASE WHEN status = "submitted" THEN 1 ELSE 0 END) AS s FROM homework_targets'
      ),
      pool.query(
        'SELECT COUNT(*) AS c, COALESCE(MAX(COALESCE(updated_at, annotated_at, uploaded_at)), "") AS m, SUM(CASE WHEN annotated_image_url IS NOT NULL THEN 1 ELSE 0 END) AS a FROM homework_submission_images'
      ),
      pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), "") AS m FROM materials')
    ]);

  const scopes = {
    students: makeHash(`${stRow[0].c}|${stRow[0].m}|${schRow[0].c}|${schRow[0].m}|${scRow[0].c}|${scRow[0].m}|${attRow[0].c}`),
    scores: makeHash(`${newScRow[0].c}|${newScRow[0].m}`),
    attendance: makeHash(`${attRow[0].c}|${attRow[0].m}|${cycRow[0].c}|${cycRow[0].m}|${schRow[0].c}|${schRow[0].m}|${stRow[0].c}|${stRow[0].m}`),
    homeworks: makeHash(`${hwRow[0].c}|${hwRow[0].m}|${htRow[0].c}|${htRow[0].ms}|${htRow[0].mr}|${htRow[0].s}|${hsiRow[0].c}|${hsiRow[0].m}|${hsiRow[0].a}`),
    materials: makeHash(`${matRow[0].c}|${matRow[0].m}`)
  };

  const result = {
    version: makeHash(`${scopes.students}|${scopes.scores}|${scopes.attendance}|${scopes.homeworks}|${scopes.materials}`),
    scopes
  };

  versionCache.adminData = result;
  versionCache.expiresAt = nowMs + 2500;
  return result;
}

async function getStudentSyncScopes(studentId, studentGrade) {
  const nowMs = Date.now();
  const key = `${studentId}:${studentGrade}`;
  if (versionCache.studentMap.has(key) && nowMs < versionCache.expiresAt) {
    return versionCache.studentMap.get(key);
  }

  const [[stRow], [schRow], [newScRow], [attRow], [cycRow], [htRow], [hsiRow], [matRow]] = await Promise.all([
    pool.query('SELECT updated_at, current_cycle_number FROM students WHERE id = ? LIMIT 1', [studentId]),
    pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(id), 0) AS m FROM student_schedules WHERE student_id = ?', [studentId]),
    pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), "") AS m FROM student_scores WHERE student_id = ?', [studentId]),
    pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), "") AS m FROM attendance_sessions WHERE student_id = ?', [studentId]),
    pool.query('SELECT COUNT(*) AS c, COALESCE(MAX(closed_at), "") AS m FROM tuition_cycles WHERE student_id = ?', [studentId]),
    pool.query(
      `SELECT
         COUNT(*) AS c,
         COALESCE(MAX(ht.submitted_at), "") AS ms,
         COALESCE(MAX(ht.reviewed_at), "") AS mr,
         COALESCE(MAX(h.updated_at), "") AS mh,
         SUM(CASE WHEN ht.status = 'reviewed' THEN 2 WHEN ht.status = 'submitted' THEN 1 ELSE 0 END) AS st
       FROM homework_targets ht
       INNER JOIN homeworks h ON h.id = ht.homework_id
       WHERE ht.student_id = ?`,
      [studentId]
    ),
    pool.query(
      `SELECT
         COUNT(*) AS c,
         COALESCE(MAX(COALESCE(hsi.updated_at, hsi.annotated_at, hsi.uploaded_at)), "") AS m,
         SUM(CASE WHEN hsi.annotated_image_url IS NOT NULL THEN 1 ELSE 0 END) AS a
       FROM homework_submission_images hsi
       INNER JOIN homework_targets ht ON ht.id = hsi.homework_target_id
       WHERE ht.student_id = ?`,
      [studentId]
    ),
    pool.query(
      'SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), "") AS m FROM materials WHERE grade = ?',
      [studentGrade]
    )
  ]);

  const stMeta = stRow[0] ? `${stRow[0].updated_at}|${stRow[0].current_cycle_number}` : '';
  const scopes = {
    overview: makeHash(`${stMeta}|${schRow[0].c}|${schRow[0].m}|${attRow[0].c}|${attRow[0].m}|${cycRow[0].c}|${cycRow[0].m}`),
    scores: makeHash(`${newScRow[0].c}|${newScRow[0].m}`),
    homeworks: makeHash(`${htRow[0].c}|${htRow[0].ms}|${htRow[0].mr}|${htRow[0].mh}|${htRow[0].st}|${hsiRow[0].c}|${hsiRow[0].m}|${hsiRow[0].a}`),
    materials: makeHash(`${matRow[0].c}|${matRow[0].m}`)
  };

  const result = {
    version: makeHash(`${scopes.overview}|${scopes.scores}|${scopes.homeworks}|${scopes.materials}`),
    scopes
  };

  versionCache.studentMap.set(key, result);
  if (nowMs >= versionCache.expiresAt) {
    versionCache.expiresAt = nowMs + 2500;
  }
  return result;
}

module.exports = {
  invalidateSyncVersion,
  getAdminSyncScopes,
  getStudentSyncScopes
};
