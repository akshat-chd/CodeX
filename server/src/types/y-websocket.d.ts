declare module 'y-websocket/bin/utils' {
  import type { IncomingMessage } from 'http';
  import type WebSocket from 'ws';
  import type * as Y from 'yjs';

  export interface WSSharedDoc extends Y.Doc {
    conns: Map<unknown, Set<number>>;
  }

  export const docs: Map<string, WSSharedDoc>;

  export function setupWSConnection(
    conn: WebSocket,
    req: IncomingMessage,
    opts?: { docName?: string; gc?: boolean }
  ): void;

  export function setContentInitializor(f: (ydoc: Y.Doc) => Promise<void>): void;
}
