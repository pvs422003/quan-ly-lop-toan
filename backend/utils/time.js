// Xu ly ngay gio theo mui gio Viet Nam: Asia/Ho_Chi_Minh (UTC+7)
const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

function formatPartsToDateTime(dateObj) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: VN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  const parts = {};
  for (const part of formatter.formatToParts(dateObj)) {
    parts[part.type] = part.value;
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day} ${hour}:${parts.minute}:${parts.second}`;
}

function getVietnamNow() {
  return formatPartsToDateTime(new Date());
}

function getVietnamDateToday() {
  return getVietnamNow().slice(0, 10);
}

/**
 * Chuan hoa chuoi ngay gio dau vao ve dinh dang MySQL DATETIME (YYYY-MM-DD HH:mm:ss)
 * tinh theo mui gio Asia/Ho_Chi_Minh (UTC+7).
 */
function normalizeVietnamDateTime(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  // Truong hop chuoi khong chua mui gio (tu input datetime-local tren giao dien: YYYY-MM-DDTHH:mm[:ss])
  // Duoc hieu truc tiep la gio Viet Nam (UTC+7) do nguoi dung nhap.
  const localMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?$/
  );
  if (localMatch) {
    const [, y, m, d, hh, mm, ss = '00'] = localMatch;
    const monthNum = Number(m);
    const dayNum = Number(d);
    const hourNum = Number(hh);
    const minNum = Number(mm);
    const secNum = Number(ss);
    if (
      monthNum < 1 || monthNum > 12 ||
      dayNum < 1 || dayNum > 31 ||
      hourNum < 0 || hourNum > 23 ||
      minNum < 0 || minNum > 59 ||
      secNum < 0 || secNum > 59
    ) {
      return null;
    }
    return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
  }

  // Truong hop chuoi ISO co offset hoac Z: quy doi sang mui gio Asia/Ho_Chi_Minh (UTC+7)
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return formatPartsToDateTime(parsed);
}

function isValidDateOnly(input) {
  if (!input || typeof input !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.trim())) return false;
  const [y, m, d] = input.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

module.exports = {
  VN_TIMEZONE,
  getVietnamNow,
  getVietnamDateToday,
  normalizeVietnamDateTime,
  isValidDateOnly
};
