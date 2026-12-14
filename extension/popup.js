const roomInput = document.getElementById('roomInput');
const serverInput = document.getElementById('serverInput');
const sendBtn = document.getElementById('sendBtn');
const createBtn = document.getElementById('createBtn');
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

function normalizeServerOrigin(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'http://localhost:4000';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const parsed = new URL(withProto);
    return parsed.origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

// Auto-detect an open CFCollab /room/<id> tab first, else fall back to saved values
chrome.tabs.query({}, (tabs) => {
  const roomTab = (tabs || []).find(
    (t) => typeof t.url === 'string' && /\/room\/[A-Za-z0-9_-]+/.test(t.url)
  );
  if (roomTab && roomTab.url) {
    try {
      const parsed = new URL(roomTab.url);
      const roomId = extractRoomId(parsed.pathname);
      if (roomId) {
        roomInput.value = roomId;
        serverInput.value = parsed.origin;
        showStatus(`Auto-detected open room ${roomId}`, false);
        return;
      }
    } catch {
      // fall back to storage
    }
  }

  chrome.storage.local.get(['cfcollab_room', 'cfcollab_server'], (res) => {
    if (res.cfcollab_room) roomInput.value = res.cfcollab_room;
    if (res.cfcollab_server) serverInput.value = res.cfcollab_server;
  });
});

async function extractActiveProblemHtml() {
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
  return payload;
}

sendBtn.addEventListener('click', async () => {
  const rawServer = serverInput.value || 'http://localhost:4000';
  const serverUrl = normalizeServerOrigin(rawServer);
  const roomId = extractRoomId(roomInput.value) || extractRoomId(rawServer);

  if (!roomId) {
    showStatus('No open room detected. Enter a Room ID or click "Create New Room & Open".', true);
    return;
  }

  serverInput.value = serverUrl;
  roomInput.value = roomId;

  chrome.storage.local.set({
    cfcollab_room: roomId,
    cfcollab_server: serverUrl,
  });

  sendBtn.disabled = true;
  createBtn.disabled = true;
  sendBtn.textContent = 'Extracting...';
  statusEl.className = 'status';

  try {
    const payload = await extractActiveProblemHtml();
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
    createBtn.disabled = false;
    sendBtn.textContent = 'Send Problem to Room';
  }
});

createBtn.addEventListener('click', async () => {
  const rawServer = serverInput.value || 'http://localhost:4000';
  const serverUrl = normalizeServerOrigin(rawServer);
  serverInput.value = serverUrl;

  sendBtn.disabled = true;
  createBtn.disabled = true;
  createBtn.textContent = 'Creating room...';
  statusEl.className = 'status';

  try {
    const payload = await extractActiveProblemHtml();
    const stored = await chrome.storage.local.get(['cfcollab_user_id', 'cfcollab_user_name']);

    const resp = await fetch(`${serverUrl}/api/rooms/quick-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawHtml: payload.rawHtml,
        url: payload.url,
        adminUserId: stored.cfcollab_user_id,
        adminName: stored.cfcollab_user_name,
      }),
    });

    const data = await resp.json();
    if (!resp.ok || !data.roomId) {
      throw new Error(data.error || `Server responded with ${resp.status}`);
    }

    await chrome.storage.local.set({
      cfcollab_room: data.roomId,
      cfcollab_server: serverUrl,
    });
    roomInput.value = data.roomId;

    await chrome.tabs.create({ url: `${serverUrl}/room/${encodeURIComponent(data.roomId)}` });
    showStatus(`Created room ${data.roomId} with problem loaded!`, false);
  } catch (err) {
    showStatus(err?.message || 'Failed to create room.', true);
  } finally {
    sendBtn.disabled = false;
    createBtn.disabled = false;
    createBtn.textContent = 'Create New Room & Open';
  }
});
