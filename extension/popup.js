const roomInput = document.getElementById('roomInput');
const serverInput = document.getElementById('serverInput');
const sendBtn = document.getElementById('sendBtn');
const statusEl = document.getElementById('status');

function showStatus(msg, isError) {
  statusEl.textContent = msg;
  statusEl.className = isError ? 'status err' : 'status ok';
}

function extractRoomId(raw) {
  const trimmed = (raw || '').trim();
  const match = trimmed.match(/\/room\/([A-Za-z0-9_-]+)/);
  return match ? match[1] : trimmed;
}

// Restore saved settings
chrome.storage.local.get(['cfcollab_room', 'cfcollab_server'], (res) => {
  if (res.cfcollab_room) roomInput.value = res.cfcollab_room;
  if (res.cfcollab_server) serverInput.value = res.cfcollab_server;
});

sendBtn.addEventListener('click', async () => {
  const roomId = extractRoomId(roomInput.value);
  const serverUrl = (serverInput.value || 'http://localhost:4000').trim().replace(/\/+$/, '');

  if (!roomId) {
    showStatus('Please enter a Room ID or invite link.', true);
    return;
  }

  chrome.storage.local.set({
    cfcollab_room: roomId,
    cfcollab_server: serverUrl,
  });

  sendBtn.disabled = true;
  sendBtn.textContent = 'Extracting...';
  statusEl.className = 'status';

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      throw new Error('No active browser tab found.');
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const el = document.querySelector('.problem-statement');
        if (!el) return null;
        return {
          rawHtml: el.outerHTML,
          url: window.location.href,
        };
      },
    });

    const payload = results?.[0]?.result;
    if (!payload?.rawHtml) {
      throw new Error(
        'Could not find a Codeforces problem on this tab. Open a Codeforces problem page first.'
      );
    }

    sendBtn.textContent = 'Syncing to room...';

    const resp = await fetch(`${serverUrl}/api/rooms/${encodeURIComponent(roomId)}/problem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawHtml: payload.rawHtml,
        url: payload.url,
        source: 'extension',
      }),
    });

    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || `Server responded with ${resp.status}`);
    }

    const testCount = Array.isArray(data.problem?.sampleTests)
      ? data.problem.sampleTests.length
      : 0;
    showStatus(
      `Synced "${data.problem?.title || 'Problem'}" (${testCount} sample tests) to room ${roomId}!`,
      false
    );
  } catch (err) {
    showStatus(err?.message || 'Failed to import problem.', true);
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = 'Send Problem to Room';
  }
});
