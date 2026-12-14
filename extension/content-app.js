(() => {
  const isApp = document.querySelector('meta[name="cfcollab-app"][content="1"]');
  if (!isApp) return;

  const payload = {
    cfcollab_server: window.location.origin,
  };

  const roomMatch = window.location.pathname.match(/\/room\/([A-Za-z0-9_-]+)/);
  if (roomMatch) {
    payload.cfcollab_room = roomMatch[1];
  }

  try {
    const userId = window.localStorage.getItem('cfcollab_user_id');
    const userName = window.localStorage.getItem('cfcollab_display_name');
    if (userId) payload.cfcollab_user_id = userId;
    if (userName) payload.cfcollab_user_name = userName;
  } catch {
    // Ignore storage access restrictions
  }

  chrome.storage.local.set(payload);
})();
