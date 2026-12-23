// Cau hinh dia chi Backend API
// Khi trien khai Frontend tach roi len GitHub Pages hoac Vercel, thay PRODUCTION_API_BASE_URL
// bang duong dan dich vu Render cua ban (vi du: 'https://quan-ly-lop-toan.onrender.com/api')
(function initAppConfig() {
  const PRODUCTION_API_BASE_URL = 'https://ten-dich-vu-cua-ban.onrender.com/api';

  const host = window.location.hostname;
  const port = window.location.port;
  const isLocalOrLan =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    /^192\.168\.\d+\.\d+$/.test(host) ||
    /^10\.\d+\.\d+\.\d+$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(host);

  let apiBaseUrl = PRODUCTION_API_BASE_URL;
  if (isLocalOrLan) {
    // Neu mo qua Live Server (cong 5500/5501) thi tro sang cong Express 3000 cung IP;
    // nguoc lai neu mo truc tiep tren cong Express thi dung duong dan tuong doi '/api'
    apiBaseUrl = port === '5500' || port === '5501' ? `http://${host}:3000/api` : '/api';
  } else if (PRODUCTION_API_BASE_URL.includes('ten-dich-vu-cua-ban')) {
    apiBaseUrl = '/api';
  }

  window.APP_CONFIG = {
    API_BASE_URL: apiBaseUrl.replace(/\/+$/, ''),
    TIMEZONE: 'Asia/Ho_Chi_Minh'
  };
})();
