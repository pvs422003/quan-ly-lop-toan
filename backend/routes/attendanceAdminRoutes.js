const express = require('express');
const pool = require('../config/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { uploadSingleImage } = require('../middleware/upload');
const { uploadBufferToCloudinary, deleteFromCloudinary } = require('../config/cloudinary');
const { getVietnamNow, normalizeVietnamDateTime, isValidDateOnly } = require('../utils/time');

const router = express.Router();
router.use(authenticate, requireAdmin);

const VALID_SESSION_TYPES = new Set(['regular', 'extra', 'makeup']);

function getIsoDayOfWeek(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const jsDay = dt.getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

function enumerateDates(startDate, endDate) {
  const result = [];
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  let safety = 0;
  while (cur <= end && safety < 65) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    result.push(`${y}-${m}-${d}`);
    cur.setUTCDate(cur.getUTCDate() + 1);
    safety += 1;
  }
  return result;
}

function getSessionTypeLabel(type) {
  if (type === 'extra') return 'Tăng cường';
  if (type === 'makeup') return 'Dạy bù';
  return 'Theo lịch';
}

// Khong gian lich day truc quan: chay song song 2 truy van va chi SELECT cot nhe (khong tra image_url/note tren luoi lich)
router.get('/calendar', async (req, res) => {
  try {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();

    if (!isValidDateOnly(startDate) || !isValidDateOnly(endDate) || startDate > endDate) {
      return res.status(400).json({ message: 'Khoảng thời gian xem lịch không hợp lệ.' });
    }

    const dates = enumerateDates(startDate, endDate);

    const [[schedules], [sessions]] = await Promise.all([
      pool.query(
        `SELECT
           sch.id AS schedule_id,
           sch.student_id,
           sch.day_of_week,
           sch.start_time,
           sch.end_time,
           s.full_name,
           s.grade
         FROM student_schedules sch
         INNER JOIN students s ON s.id = sch.student_id
         ORDER BY sch.start_time ASC, s.full_name ASC`
      ),
      pool.query(
        `SELECT
           a.id,
           a.student_id,
           a.attended_at,
           a.session_date,
           a.schedule_slot,
           a.session_type,
           s.full_name,
           s.grade
         FROM attendance_sessions a
         INNER JOIN students s ON s.id = a.student_id
         WHERE a.session_date BETWEEN ? AND ?
         ORDER BY a.attended_at ASC`,
        [startDate, endDate]
      )
    ]);

    const usedSessionIds = new Set();
    const items = [];

    for (const dateStr of dates) {
      const dow = getIsoDayOfWeek(dateStr);
      const daySchedules = schedules.filter((s) => s.day_of_week === dow);

      for (const sch of daySchedules) {
        const slotLabel = `${sch.start_time} - ${sch.end_time}`;
        const dayStudentRegularSessions = sessions.filter(
          (sess) =>
            sess.student_id === sch.student_id &&
            sess.session_date === dateStr &&
            (sess.session_type || 'regular') === 'regular' &&
            !usedSessionIds.has(sess.id)
        );

        let matchedSession = dayStudentRegularSessions.find((sess) => sess.schedule_slot === slotLabel);
        if (!matchedSession && dayStudentRegularSessions.length > 0) {
          matchedSession = dayStudentRegularSessions[0];
        }

        if (matchedSession) {
          usedSessionIds.add(matchedSession.id);
        }

        items.push({
          date: dateStr,
          day_of_week: dow,
          student_id: sch.student_id,
          student_name: sch.full_name,
          grade: sch.grade,
          start_time: sch.start_time,
          end_time: sch.end_time,
          slot_label: slotLabel,
          session_type: matchedSession ? matchedSession.session_type || 'regular' : 'regular',
          is_extra: false,
          status: matchedSession ? 'attended' : 'unattended',
          attendance_id: matchedSession ? matchedSession.id : null
        });
      }

      const extraSessions = sessions.filter(
        (sess) => sess.session_date === dateStr && !usedSessionIds.has(sess.id)
      );
      for (const extra of extraSessions) {
        usedSessionIds.add(extra.id);
        const timePart = extra.attended_at ? extra.attended_at.slice(11, 16) : '00:00';
        const sType = extra.session_type || 'regular';
        const fallbackLabel = `${getSessionTypeLabel(sType)} (${timePart})`;
        items.push({
          date: dateStr,
          day_of_week: dow,
          student_id: extra.student_id,
          student_name: extra.full_name,
          grade: extra.grade,
          start_time: timePart,
          end_time: '',
          slot_label: extra.schedule_slot || fallbackLabel,
          session_type: sType,
          is_extra: true,
          status: 'attended',
          attendance_id: extra.id
        });
      }
    }

    return res.json({ startDate, endDate, items });
  } catch (error) {
    console.error('Loi tai lich day:', error);
    return res.status(500).json({ message: 'Không thể tải dữ liệu lịch dạy.' });
  }
});

// Lay chi tiet 1 buoi diem danh (nap luoi image_url va note khi giao vien bam vao ca da diem danh tren lich)
router.get('/attendance/:id', async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const [rows] = await pool.query(
      `SELECT id, student_id, tuition_cycle_id, attended_at, session_date, schedule_slot, session_type, image_url, note
       FROM attendance_sessions
       WHERE id = ?
       LIMIT 1`,
      [sessionId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bản ghi điểm danh.' });
    }
    return res.json({ session: rows[0] });
  } catch (error) {
    console.error('Loi tai chi tiet buoi diem danh:', error);
    return res.status(500).json({ message: 'Không thể tải chi tiết buổi điểm danh.' });
  }
});

// Diem danh buoi hoc bang anh minh chung (tu dong lay khung gio tu lich hoc HS, ho tro Tang cuong / Day bu)
router.post('/attendance', uploadSingleImage, async (req, res) => {
  try {
    const studentId = Number(req.body.student_id);
    const note = String(req.body.note || '').trim().slice(0, 500);
    let scheduleSlot = String(req.body.schedule_slot || '').trim().slice(0, 30);
    const rawSessionType = String(req.body.session_type || 'regular').trim();
    const sessionType = VALID_SESSION_TYPES.has(rawSessionType) ? rawSessionType : 'regular';
    const allowNoImage = String(req.body.allow_no_image || '') === 'true';
    const clientRequestId = req.body.client_request_id
      ? String(req.body.client_request_id).trim().slice(0, 64)
      : null;

    if (!studentId) {
      return res.status(400).json({ message: 'Vui lòng chọn học sinh cần điểm danh.' });
    }
    if (!req.file && !allowNoImage) {
      return res.status(400).json({ message: 'Vui lòng chụp hoặc chọn ảnh minh chứng buổi học.' });
    }

    const [students] = await pool.query('SELECT id, full_name FROM students WHERE id = ? LIMIT 1', [studentId]);
    if (students.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy học sinh.' });
    }

    if (clientRequestId) {
      const [dupReq] = await pool.query(
        'SELECT id FROM attendance_sessions WHERE client_request_id = ? LIMIT 1',
        [clientRequestId]
      );
      if (dupReq.length > 0) {
        return res.status(409).json({ message: 'Buổi điểm danh này đã được ghi nhận, tránh lưu trùng lặp.' });
      }
    }

    const now = getVietnamNow();
    let attendedAt = now;
    const hasCustomAttendedAt = Boolean(req.body.attended_at && String(req.body.attended_at).trim() !== '');

    if (hasCustomAttendedAt) {
      const normalized = normalizeVietnamDateTime(String(req.body.attended_at));
      if (!normalized) {
        return res.status(400).json({ message: 'Thời gian điểm danh không đúng định dạng (UTC+7).' });
      }
      attendedAt = normalized;
    }

    const sessionDate = attendedAt.slice(0, 10);

    const [studentSchedules] = await pool.query(
      'SELECT day_of_week, start_time, end_time FROM student_schedules WHERE student_id = ? ORDER BY day_of_week ASC, start_time ASC',
      [studentId]
    );

    if (studentSchedules.length > 0) {
      const targetDow = getIsoDayOfWeek(sessionDate);
      const matchedSch =
        studentSchedules.find((s) => s.day_of_week === targetDow) || studentSchedules[0];

      if (!scheduleSlot) {
        scheduleSlot = `${matchedSch.start_time} - ${matchedSch.end_time}`;
      }

      if (!hasCustomAttendedAt && sessionType === 'regular') {
        const slotStartMatch = scheduleSlot.match(/^(\d{2}:\d{2})/);
        const startHm = slotStartMatch ? slotStartMatch[1] : matchedSch.start_time;
        attendedAt = `${sessionDate} ${startHm}:00`;
      }
    }

    if (!clientRequestId) {
      const [recentSessions] = await pool.query(
        `SELECT id FROM attendance_sessions
         WHERE student_id = ? AND ABS(TIMESTAMPDIFF(SECOND, created_at, ?)) < 10
         LIMIT 1`,
        [studentId, now]
      );
      if (recentSessions.length > 0) {
        return res.status(409).json({
          message: 'Học sinh này vừa được điểm danh cách đây vài giây. Vui lòng kiểm tra lại để tránh ghi trùng buổi.'
        });
      }
    }

    let uploaded = null;
    if (req.file) {
      uploaded = await uploadBufferToCloudinary(req.file.buffer, {
        subFolder: 'diem_danh',
        resourceType: 'image'
      });
    }

    try {
      const [insertRes] = await pool.query(
        `INSERT INTO attendance_sessions
          (student_id, tuition_cycle_id, attended_at, session_date, schedule_slot, session_type, image_url, image_public_id, note, client_request_id, created_at, updated_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          studentId,
          attendedAt,
          sessionDate,
          scheduleSlot,
          sessionType,
          uploaded ? uploaded.secureUrl : null,
          uploaded ? uploaded.publicId : null,
          note,
          clientRequestId,
          now,
          now
        ]
      );

      return res.status(201).json({
        message: `Đã điểm danh (${getSessionTypeLabel(sessionType)}) cho ${students[0].full_name} lúc ${attendedAt} (UTC+7).`,
        attendanceId: insertRes.insertId,
        attended_at: attendedAt,
        schedule_slot: scheduleSlot,
        session_type: sessionType,
        image_url: uploaded ? uploaded.secureUrl : null
      });
    } catch (dbErr) {
      if (uploaded) {
        await deleteFromCloudinary(uploaded.publicId, 'image');
      }
      if (dbErr && dbErr.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ message: 'Yêu cầu điểm danh đã được xử lý trước đó.' });
      }
      throw dbErr;
    }
  } catch (error) {
    console.error('Loi diem danh:', error);
    return res.status(500).json({ message: error.message || 'Lỗi máy chủ khi lưu điểm danh.' });
  }
});

router.put('/attendance/:id', uploadSingleImage, async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const [rows] = await pool.query('SELECT * FROM attendance_sessions WHERE id = ? LIMIT 1', [sessionId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bản ghi điểm danh.' });
    }

    const existing = rows[0];
    let attendedAt = existing.attended_at;
    if (req.body.attended_at) {
      const normalized = normalizeVietnamDateTime(String(req.body.attended_at));
      if (!normalized) {
        return res.status(400).json({ message: 'Thời gian điểm danh chỉnh sửa không hợp lệ.' });
      }
      attendedAt = normalized;
    }

    const note = req.body.note !== undefined ? String(req.body.note).trim().slice(0, 500) : existing.note;
    const scheduleSlot =
      req.body.schedule_slot !== undefined
        ? String(req.body.schedule_slot).trim().slice(0, 30)
        : existing.schedule_slot;
    const sessionType =
      req.body.session_type && VALID_SESSION_TYPES.has(String(req.body.session_type).trim())
        ? String(req.body.session_type).trim()
        : existing.session_type || 'regular';
    const removeImage = String(req.body.remove_image || '') === 'true';

    let imageUrl = existing.image_url;
    let imagePublicId = existing.image_public_id;

    if (req.file) {
      const uploaded = await uploadBufferToCloudinary(req.file.buffer, {
        subFolder: 'diem_danh',
        resourceType: 'image'
      });
      if (existing.image_public_id) {
        await deleteFromCloudinary(existing.image_public_id, 'image');
      }
      imageUrl = uploaded.secureUrl;
      imagePublicId = uploaded.publicId;
    } else if (removeImage) {
      if (existing.image_public_id) {
        await deleteFromCloudinary(existing.image_public_id, 'image');
      }
      imageUrl = null;
      imagePublicId = null;
    }

    const now = getVietnamNow();
    const sessionDate = attendedAt.slice(0, 10);

    await pool.query(
      `UPDATE attendance_sessions
       SET attended_at = ?, session_date = ?, schedule_slot = ?, session_type = ?, image_url = ?, image_public_id = ?, note = ?, updated_at = ?
       WHERE id = ?`,
      [attendedAt, sessionDate, scheduleSlot, sessionType, imageUrl, imagePublicId, note, now, sessionId]
    );

    return res.json({
      message: 'Cập nhật buổi điểm danh thành công.',
      attended_at: attendedAt,
      session_type: sessionType,
      image_url: imageUrl
    });
  } catch (error) {
    console.error('Loi cap nhat diem danh:', error);
    return res.status(500).json({ message: error.message || 'Lỗi máy chủ khi cập nhật điểm danh.' });
  }
});

router.delete('/attendance/:id', async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const [rows] = await pool.query('SELECT id, image_public_id FROM attendance_sessions WHERE id = ? LIMIT 1', [
      sessionId
    ]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy buổi điểm danh cần xóa.' });
    }

    await pool.query('DELETE FROM attendance_sessions WHERE id = ?', [sessionId]);
    if (rows[0].image_public_id) {
      await deleteFromCloudinary(rows[0].image_public_id, 'image');
    }

    return res.json({ message: 'Đã xóa buổi điểm danh và ảnh minh chứng.' });
  } catch (error) {
    console.error('Loi xoa diem danh:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xóa buổi điểm danh.' });
  }
});

// Thong ke buoi hoc va theo doi chu ky 12 buoi (thu hoc phi)
router.get('/tuition-stats', async (req, res) => {
  try {
    const filter = String(req.query.filter || 'all').trim();

    const [rows] = await pool.query(
      `SELECT
         s.id AS student_id,
         s.full_name,
         s.grade,
         s.school,
         s.student_phone,
         s.parent_phone,
         s.current_cycle_number,
         COUNT(a.id) AS current_sessions_count,
         MAX(a.attended_at) AS last_attended_at
       FROM students s
       LEFT JOIN attendance_sessions a
         ON a.student_id = s.id AND a.tuition_cycle_id IS NULL
       GROUP BY s.id
       ORDER BY
         (COUNT(a.id) >= 12) DESC,
         COUNT(a.id) DESC,
         s.grade ASC,
         s.full_name ASC`
    );

    let list = rows.map((r) => {
      const count = Number(r.current_sessions_count || 0);
      return {
        ...r,
        current_sessions_count: count,
        target_sessions: 12,
        is_due: count >= 12,
        is_overdue: count > 12
      };
    });

    if (filter === 'due') {
      list = list.filter((item) => item.is_due);
    }

    const dueCount = rows.filter((r) => Number(r.current_sessions_count || 0) >= 12).length;

    return res.json({
      dueCount,
      students: list
    });
  } catch (error) {
    console.error('Loi thong ke chu ky 12 buoi:', error);
    return res.status(500).json({ message: 'Không thể tải thống kê buổi học.' });
  }
});

router.get('/tuition-stats/:studentId', async (req, res) => {
  try {
    const studentId = Number(req.params.studentId);

    const [[students], [currentSessions], [cycles]] = await Promise.all([
      pool.query(
        `SELECT id, full_name, grade, school, student_phone, parent_phone, address, current_cycle_number
         FROM students WHERE id = ? LIMIT 1`,
        [studentId]
      ),
      pool.query(
        `SELECT id, attended_at, session_date, schedule_slot, session_type, image_url, note
         FROM attendance_sessions
         WHERE student_id = ? AND tuition_cycle_id IS NULL
         ORDER BY attended_at DESC, id DESC`,
        [studentId]
      ),
      pool.query(
        `SELECT id, cycle_number, sessions_count, started_at, closed_at, note
         FROM tuition_cycles
         WHERE student_id = ?
         ORDER BY cycle_number DESC, id DESC`,
        [studentId]
      )
    ]);

    if (students.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy học sinh.' });
    }

    let archivedSessions = [];
    if (cycles.length > 0) {
      const cycleIds = cycles.map((c) => c.id);
      const [sessRows] = await pool.query(
        `SELECT id, tuition_cycle_id, attended_at, session_date, schedule_slot, session_type, image_url, note
         FROM attendance_sessions
         WHERE student_id = ? AND tuition_cycle_id IN (?)
         ORDER BY attended_at DESC, id DESC`,
        [studentId, cycleIds]
      );
      archivedSessions = sessRows;
    }

    const cycleSessionMap = new Map();
    for (const sess of archivedSessions) {
      if (!cycleSessionMap.has(sess.tuition_cycle_id)) {
        cycleSessionMap.set(sess.tuition_cycle_id, []);
      }
      cycleSessionMap.get(sess.tuition_cycle_id).push(sess);
    }

    const historyCycles = cycles.map((c) => ({
      ...c,
      sessions: cycleSessionMap.get(c.id) || []
    }));

    return res.json({
      student: students[0],
      current_sessions_count: currentSessions.length,
      current_sessions: currentSessions,
      history_cycles: historyCycles
    });
  } catch (error) {
    console.error('Loi chi tiet chu ky hoc sinh:', error);
    return res.status(500).json({ message: 'Không thể tải chi tiết buổi học của học sinh.' });
  }
});

router.post('/tuition-stats/:studentId/close-cycle', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const studentId = Number(req.params.studentId);
    const note = String(req.body.note || '').trim().slice(0, 255);

    await conn.beginTransaction();

    const [students] = await conn.query(
      'SELECT id, full_name, current_cycle_number FROM students WHERE id = ? FOR UPDATE',
      [studentId]
    );
    if (students.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: 'Không tìm thấy học sinh.' });
    }

    const [activeSessions] = await conn.query(
      `SELECT id, attended_at
       FROM attendance_sessions
       WHERE student_id = ? AND tuition_cycle_id IS NULL
       ORDER BY attended_at ASC, id ASC
       FOR UPDATE`,
      [studentId]
    );

    if (activeSessions.length === 0) {
      await conn.rollback();
      return res.status(400).json({
        message: 'Chu kỳ hiện tại đang ở mức 0/12 buổi, chưa có buổi học nào để chốt thu học phí.'
      });
    }

    const now = getVietnamNow();
    const cycleNumber = students[0].current_cycle_number;
    const startedAt = activeSessions[0].attended_at;

    const [cycleRes] = await conn.query(
      `INSERT INTO tuition_cycles (student_id, cycle_number, sessions_count, started_at, closed_at, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [studentId, cycleNumber, activeSessions.length, startedAt, now, note]
    );

    const cycleId = cycleRes.insertId;
    const sessionIds = activeSessions.map((s) => s.id);

    await conn.query(
      'UPDATE attendance_sessions SET tuition_cycle_id = ?, updated_at = ? WHERE id IN (?)',
      [cycleId, now, sessionIds]
    );

    await conn.query(
      'UPDATE students SET current_cycle_number = current_cycle_number + 1, updated_at = ? WHERE id = ?',
      [now, studentId]
    );

    await conn.commit();

    return res.json({
      message: `Đã xác nhận thu học phí chu kỳ ${cycleNumber} (${activeSessions.length} buổi) cho ${students[0].full_name}. Bộ đếm hiện tại đã đặt về 0/12.`
    });
  } catch (error) {
    await conn.rollback();
    console.error('Loi dong chu ky hoc phi:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi xác nhận thu học phí.' });
  } finally {
    conn.release();
  }
});

module.exports = router;
