'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CaptureUpdateAction, Excalidraw } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type { Socket } from 'socket.io-client';
import { ThemeMode } from '@/lib/useTheme';

interface ExcalidrawElementLike {
  id: string;
  version: number;
  versionNonce: number;
  isDeleted?: boolean;
  [key: string]: unknown;
}

interface ExcalidrawAPILike {
  updateScene: (sceneData: {
    elements?: readonly ExcalidrawElementLike[];
    appState?: Record<string, unknown>;
    captureUpdate?: typeof CaptureUpdateAction.NEVER;
  }) => void;
  getSceneElementsIncludingDeleted: () => readonly ExcalidrawElementLike[];
}

interface WhiteboardPaneProps {
  roomId: string;
  socket: Socket | null;
  theme: ThemeMode;
  initialElements: Record<string, unknown>[];
}

function buildVersionMap(elements: readonly ExcalidrawElementLike[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const el of elements) {
    if (el?.id) {
      map.set(el.id, `${el.version ?? 0}:${el.versionNonce ?? 0}:${el.isDeleted ? 1 : 0}`);
    }
  }
  return map;
}

function mergeElements(
  current: readonly ExcalidrawElementLike[],
  incoming: readonly ExcalidrawElementLike[]
): ExcalidrawElementLike[] {
  const map = new Map<string, ExcalidrawElementLike>();
  for (const el of current) {
    if (el?.id) map.set(el.id, el);
  }
  for (const el of incoming) {
    if (!el?.id) continue;
    const prev = map.get(el.id);
    if (!prev) {
      map.set(el.id, el);
      continue;
    }
    const prevVer = prev.version ?? 0;
    const nextVer = el.version ?? 0;
    if (
      nextVer > prevVer ||
      (nextVer === prevVer && (el.versionNonce ?? 0) !== (prev.versionNonce ?? 0))
    ) {
      map.set(el.id, el);
    }
  }
  return Array.from(map.values());
}

function hasAnyVersionChange(
  prevMap: Map<string, string>,
  nextElements: readonly ExcalidrawElementLike[]
): boolean {
  if (prevMap.size !== nextElements.length) return true;
  for (const el of nextElements) {
    const sig = `${el.version ?? 0}:${el.versionNonce ?? 0}:${el.isDeleted ? 1 : 0}`;
    if (prevMap.get(el.id) !== sig) {
      return true;
    }
  }
  return false;
}

export default function WhiteboardPane({
  roomId,
  socket,
  theme,
  initialElements,
}: WhiteboardPaneProps) {
  const [excalidrawAPI, setExcalidrawAPI] = useState<ExcalidrawAPILike | null>(null);
  const lastSyncedMapRef = useRef<Map<string, string>>(new Map());
  const isApplyingRemoteRef = useRef(false);
  const throttleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingElementsRef = useRef<readonly ExcalidrawElementLike[] | null>(null);
  const appliedInitialRef = useRef(false);

  // Sync Excalidraw canvas theme when light/dark toggles
  useEffect(() => {
    if (!excalidrawAPI) return;
    isApplyingRemoteRef.current = true;
    excalidrawAPI.updateScene({
      appState: {
        theme,
        viewBackgroundColor: theme === 'dark' ? '#0d1015' : '#ffffff',
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    setTimeout(() => {
      isApplyingRemoteRef.current = false;
    }, 0);
  }, [excalidrawAPI, theme]);

  useEffect(() => {
    if (!excalidrawAPI || appliedInitialRef.current) return;
    if (initialElements && initialElements.length > 0) {
      const typed = initialElements as unknown as ExcalidrawElementLike[];
      isApplyingRemoteRef.current = true;
      lastSyncedMapRef.current = buildVersionMap(typed);
      excalidrawAPI.updateScene({
        elements: typed,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      appliedInitialRef.current = true;
      setTimeout(() => {
        isApplyingRemoteRef.current = false;
      }, 0);
    }
  }, [excalidrawAPI, initialElements]);

  useEffect(() => {
    if (!socket || !excalidrawAPI) return;

    const handleRemoteUpdate = ({
      elements,
    }: {
      elements: ExcalidrawElementLike[];
      senderSocketId?: string;
    }) => {
      if (!Array.isArray(elements)) return;

      const current = excalidrawAPI.getSceneElementsIncludingDeleted();
      const merged = mergeElements(current, elements);

      if (!hasAnyVersionChange(lastSyncedMapRef.current, merged)) {
        return;
      }

      isApplyingRemoteRef.current = true;
      lastSyncedMapRef.current = buildVersionMap(merged);
      excalidrawAPI.updateScene({
        elements: merged,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      setTimeout(() => {
        isApplyingRemoteRef.current = false;
      }, 0);
    };

    const handleCleared = () => {
      isApplyingRemoteRef.current = true;
      lastSyncedMapRef.current = new Map();
      excalidrawAPI.updateScene({
        elements: [],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      setTimeout(() => {
        isApplyingRemoteRef.current = false;
      }, 0);
    };

    socket.on('whiteboard:update', handleRemoteUpdate);
    socket.on('whiteboard:cleared', handleCleared);
    return () => {
      socket.off('whiteboard:update', handleRemoteUpdate);
      socket.off('whiteboard:cleared', handleCleared);
    };
  }, [socket, excalidrawAPI]);

  useEffect(() => {
    return () => {
      if (throttleTimerRef.current) {
        clearTimeout(throttleTimerRef.current);
      }
    };
  }, []);

  const handleChange = useCallback(
    (elements: readonly ExcalidrawElementLike[]) => {
      if (isApplyingRemoteRef.current || !socket) return;
      if (!hasAnyVersionChange(lastSyncedMapRef.current, elements)) return;

      pendingElementsRef.current = elements;
      if (throttleTimerRef.current) return;

      throttleTimerRef.current = setTimeout(() => {
        throttleTimerRef.current = null;
        const latest = pendingElementsRef.current;
        pendingElementsRef.current = null;
        if (!latest || !socket) return;
        if (!hasAnyVersionChange(lastSyncedMapRef.current, latest)) return;

        lastSyncedMapRef.current = buildVersionMap(latest);
        socket.emit('whiteboard:sync', {
          roomId,
          elements: latest,
        });
      }, 80);
    },
    [roomId, socket]
  );

  return (
    <div className="h-full w-full relative bg-white dark:bg-[#0d1015]">
      <Excalidraw
        theme={theme}
        excalidrawAPI={(api) => setExcalidrawAPI(api as unknown as ExcalidrawAPILike)}
        onChange={(elements) =>
          handleChange(elements as unknown as readonly ExcalidrawElementLike[])
        }
        initialData={{
          elements: (initialElements || []) as never[],
          appState: {
            theme,
            viewBackgroundColor: theme === 'dark' ? '#0d1015' : '#ffffff',
          },
        }}
      />
    </div>
  );
}
