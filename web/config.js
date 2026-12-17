// Packaged Android app: set this to the HTTPS address of your own backend.
// Never put an API key in this file. Empty string = same-origin server.
window.STARBOOK_CONFIG = { apiBase: '' };
// Android keeps the selected backend address on this device only.
if (window.Capacitor?.isNativePlatform()) {
  window.STARBOOK_CONFIG.apiBase = 'https://starbook-api-production.up.railway.app';
  try {
    const saved = localStorage.getItem('starbook.apiBase');
    if (saved && /^https:\/\//i.test(saved)) window.STARBOOK_CONFIG.apiBase = new URL(saved).origin;
  } catch {}
}
