(function initLoginPage() {
  const {
    getAuthToken,
    saveAuthSession,
    clearAuthSession,
    isValidPin,
    sanitizeNumericPinInput,
    showToast,
    apiRequest
  } = window.AppCommon;

  function redirectByRole(role) {
    if (role === 'admin') {
      window.location.href = 'admin.html';
    } else if (role === 'student') {
      window.location.href = 'student.html';
    }
  }

  async function checkExistingSession() {
    const token = getAuthToken();
    if (!token) return;
    try {
      const data = await apiRequest('/auth/me');
      if (data && data.user) {
        redirectByRole(data.user.role);
      }
    } catch (_) {
      clearAuthSession();
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    checkExistingSession();

    const loginForm = document.getElementById('loginForm');
    const usernameInput = document.getElementById('usernameInput');
    const pinInput = document.getElementById('pinInput');
    const submitBtn = document.getElementById('loginSubmitBtn');

    sanitizeNumericPinInput(pinInput);

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = usernameInput.value.trim().toLowerCase();
      const pin = pinInput.value.trim();

      if (!username) {
        showToast('Vui lòng nhập tên đăng nhập.', 'error');
        usernameInput.focus();
        return;
      }

      if (!isValidPin(pin)) {
        showToast('Mật mã đăng nhập phải gồm đúng 6 chữ số (0-9).', 'error');
        pinInput.focus();
        return;
      }

      try {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang kiểm tra đăng nhập...';

        const data = await apiRequest('/auth/login', {
          method: 'POST',
          body: { username, pin }
        });

        saveAuthSession(data.token, data.user);
        redirectByRole(data.user.role);
      } catch (err) {
        showToast(err.message, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Đăng nhập vào hệ thống';
      }
    });
  });
})();
