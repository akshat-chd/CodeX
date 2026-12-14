function extractRoomId(raw) {
  const match = (raw || '').trim().match(/\/room\/([A-Za-z0-9_-]+)/);
  return match ? match[1] : '';
}

async function findOpenRoomTab() {
  const tabs = await chrome.tabs.query({});
  const roomTabs = (tabs || []).filter(
    (t) => typeof t.url === 'string' && /\/room\/[A-Za-z0-9_-]+/.test(t.url)
  );
  if (roomTabs.length === 0) return null;

  // Prefer active or most recently visited tab
  roomTabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const chosen = roomTabs[0];
  try {
    const parsed = new URL(chosen.url);
    const roomId = extractRoomId(parsed.pathname);
    if (roomId) {
      return { serverUrl: parsed.origin, roomId, tabId: chosen.id };
    }
  } catch {
    // ignore URL parse failures
  }
  return null;
}

async function sendProblemToRoom(serverUrl, roomId, rawHtml, url) {
  const resp = await fetch(`${serverUrl}/api/rooms/${encodeURIComponent(roomId)}/problem`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rawHtml,
      url,
      source: 'extension',
    }),
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error || `Server responded ${resp.status}`);
  }
  return data;
}

async function quickCreateAndImport(serverUrl, rawHtml, url, adminUserId, adminName) {
  const resp = await fetch(`${serverUrl}/api/rooms/quick-import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rawHtml,
      url,
      adminUserId,
      adminName,
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data.roomId) {
    throw new Error(data.error || `Server responded ${resp.status}`);
  }
  await chrome.tabs.create({ url: `${serverUrl}/room/${encodeURIComponent(data.roomId)}` });
  return data;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'CFCOLLAB_SEND_PROBLEM') return false;

  (async () => {
    const openRoom = await findOpenRoomTab();
    if (openRoom) {
      try {
        const data = await sendProblemToRoom(
          openRoom.serverUrl,
          openRoom.roomId,
          message.rawHtml,
          message.url
        );
        await chrome.storage.local.set({
          cfcollab_server: openRoom.serverUrl,
          cfcollab_room: openRoom.roomId,
        });
        sendResponse({
          ok: true,
          mode: 'synced',
          roomId: openRoom.roomId,
          serverUrl: openRoom.serverUrl,
          title: data.problem?.title,
        });
        return;
      } catch (err) {
        // If room expired (404), fall through to quick-import new room
        if (!String(err?.message || '').toLowerCase().includes('not exist')) {
          throw err;
        }
      }
    }

    const stored = await chrome.storage.local.get([
      'cfcollab_server',
      'cfcollab_user_id',
      'cfcollab_user_name',
    ]);
    const serverUrl = stored.cfcollab_server;
    if (!serverUrl) {
      sendResponse({
        ok: false,
        needsServer: true,
        error: 'Open your CFCollab web app once so the extension learns its URL.',
      });
      return;
    }

    const created = await quickCreateAndImport(
      serverUrl,
      message.rawHtml,
      message.url,
      stored.cfcollab_user_id,
      stored.cfcollab_user_name
    );
    await chrome.storage.local.set({ cfcollab_room: created.roomId });
    sendResponse({
      ok: true,
      mode: 'created',
      roomId: created.roomId,
      serverUrl,
    });
  })().catch((err) => {
    sendResponse({
      ok: false,
      error: err?.message || 'Failed to sync problem.',
    });
  });

  return true;
});
