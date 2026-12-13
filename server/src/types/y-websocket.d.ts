declare module 'y-websocket/bin/utils' {
  import type { IncomingMessage } from 'http';
  import type WebSocket from 'ws';
  import type * as Y from 'yjs';

  export function setupWSConnection(
    conn: WebSocket,
    req: IncomingMessage,
    opts?: { docName?: string; gc?: boolean }
  ): void;

  export function setContentInitializor(f: (ydoc: Y.Doc) => Promise<void>): void;
}
