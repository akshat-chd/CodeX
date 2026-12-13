import * as Y from 'yjs';
import type * as Monaco from 'monaco-editor';
import type { Awareness } from 'y-protocols/awareness';

interface RelativeSelection {
  start: Y.RelativePosition;
  end: Y.RelativePosition;
  direction: Monaco.SelectionDirection;
}

export class MonacoYjsBinding {
  private readonly monaco: typeof Monaco;
  private readonly ytext: Y.Text;
  private readonly model: Monaco.editor.ITextModel;
  private readonly editor: Monaco.editor.IStandaloneCodeEditor;
  private readonly awareness: Awareness | null;
  private readonly doc: Y.Doc;

  private isMutexLocked = false;
  private savedSelection: RelativeSelection | null = null;
  private decorations: string[] = [];

  private readonly contentDisposable: Monaco.IDisposable;
  private readonly cursorDisposable: Monaco.IDisposable | null = null;
  private readonly disposeDisposable: Monaco.IDisposable;

  constructor(
    monaco: typeof Monaco,
    ytext: Y.Text,
    model: Monaco.editor.ITextModel,
    editor: Monaco.editor.IStandaloneCodeEditor,
    awareness: Awareness | null = null
  ) {
    this.monaco = monaco;
    this.ytext = ytext;
    this.model = model;
    this.editor = editor;
    this.awareness = awareness;
    this.doc = ytext.doc!;

    // Always normalize Monaco to LF (\n) so offsets match Y.Text 1:1 across OSes
    this.model.setEOL(this.monaco.editor.EndOfLineSequence.LF);

    this.doc.on('beforeAllTransactions', this.handleBeforeAllTransactions);
    this.ytext.observe(this.handleYTextEvent);

    // Sync initial model content from Y.Text
    const initialValue = this.ytext.toString().replace(/\r\n/g, '\n');
    if (this.model.getValue() !== initialValue) {
      this.runWithMutex(() => {
        this.model.setValue(initialValue);
        this.model.setEOL(this.monaco.editor.EndOfLineSequence.LF);
      });
    }

    this.contentDisposable = this.model.onDidChangeContent((event) => {
      this.runWithMutex(() => {
        if (this.model.getEOL() !== '\n') {
          this.model.setEOL(this.monaco.editor.EndOfLineSequence.LF);
        }

        this.doc.transact(() => {
          const sortedChanges = [...event.changes].sort(
            (a, b) => b.rangeOffset - a.rangeOffset
          );
          for (const change of sortedChanges) {
            if (change.rangeLength > 0) {
              this.ytext.delete(change.rangeOffset, change.rangeLength);
            }
            if (change.text.length > 0) {
              const normalizedText = change.text.replace(/\r\n/g, '\n');
              this.ytext.insert(change.rangeOffset, normalizedText);
            }
          }
        }, this);

        // Safety invariant: ensure model & Y.Text never drift
        const modelText = this.model.getValue().replace(/\r\n/g, '\n');
        const yTextVal = this.ytext.toString();
        if (modelText !== yTextVal) {
          this.doc.transact(() => {
            this.ytext.delete(0, this.ytext.length);
            this.ytext.insert(0, modelText);
          }, this);
        }
      });
    });

    this.disposeDisposable = this.model.onWillDispose(() => {
      this.destroy();
    });

    if (this.awareness) {
      this.cursorDisposable = this.editor.onDidChangeCursorSelection(() => {
        if (this.editor.getModel() !== this.model || !this.awareness) return;
        const sel = this.editor.getSelection();
        if (!sel) return;

        let anchor = this.model.getOffsetAt(sel.getStartPosition());
        let head = this.model.getOffsetAt(sel.getEndPosition());
        if (sel.getDirection() === this.monaco.SelectionDirection.RTL) {
          const tmp = anchor;
          anchor = head;
          head = tmp;
        }

        this.awareness.setLocalStateField('selection', {
          anchor: Y.createRelativePositionFromTypeIndex(this.ytext, anchor),
          head: Y.createRelativePositionFromTypeIndex(this.ytext, head),
        });
      });

      this.awareness.on('change', this.rerenderDecorations);
      this.rerenderDecorations();
    }
  }

  private runWithMutex(fn: () => void) {
    if (this.isMutexLocked) return;
    this.isMutexLocked = true;
    try {
      fn();
    } finally {
      this.isMutexLocked = false;
    }
  }

  private handleBeforeAllTransactions = () => {
    this.runWithMutex(() => {
      if (this.editor.getModel() !== this.model) {
        this.savedSelection = null;
        return;
      }
      const sel = this.editor.getSelection();
      if (!sel) {
        this.savedSelection = null;
        return;
      }
      const startPos = sel.getStartPosition();
      const endPos = sel.getEndPosition();
      this.savedSelection = {
        start: Y.createRelativePositionFromTypeIndex(
          this.ytext,
          this.model.getOffsetAt(startPos)
        ),
        end: Y.createRelativePositionFromTypeIndex(
          this.ytext,
          this.model.getOffsetAt(endPos)
        ),
        direction: sel.getDirection(),
      };
    });
  };

  private handleYTextEvent = (event: Y.YTextEvent) => {
    this.runWithMutex(() => {
      if (this.model.getEOL() !== '\n') {
        this.model.setEOL(this.monaco.editor.EndOfLineSequence.LF);
      }

      let index = 0;
      const edits: Monaco.editor.IIdentifiedSingleEditOperation[] = [];

      event.delta.forEach((op) => {
        if (op.retain !== undefined) {
          index += op.retain;
        } else if (op.insert !== undefined) {
          const pos = this.model.getPositionAt(index);
          const insertText = String(op.insert).replace(/\r\n/g, '\n');
          edits.push({
            range: new this.monaco.Range(
              pos.lineNumber,
              pos.column,
              pos.lineNumber,
              pos.column
            ),
            text: insertText,
          });
          index += insertText.length;
        } else if (op.delete !== undefined) {
          const pos = this.model.getPositionAt(index);
          const endPos = this.model.getPositionAt(index + op.delete);
          edits.push({
            range: new this.monaco.Range(
              pos.lineNumber,
              pos.column,
              endPos.lineNumber,
              endPos.column
            ),
            text: '',
          });
        }
      });

      if (edits.length > 0) {
        this.model.applyEdits(edits);
      }

      // Self-healing reconciliation if any multi-edit offset diverged
      const expected = this.ytext.toString().replace(/\r\n/g, '\n');
      if (this.model.getValue() !== expected) {
        this.model.setValue(expected);
        this.model.setEOL(this.monaco.editor.EndOfLineSequence.LF);
      }

      if (this.savedSelection && this.editor.getModel() === this.model) {
        const startAbs = Y.createAbsolutePositionFromRelativePosition(
          this.savedSelection.start,
          this.doc
        );
        const endAbs = Y.createAbsolutePositionFromRelativePosition(
          this.savedSelection.end,
          this.doc
        );
        if (
          startAbs &&
          endAbs &&
          startAbs.type === this.ytext &&
          endAbs.type === this.ytext
        ) {
          const startPos = this.model.getPositionAt(startAbs.index);
          const endPos = this.model.getPositionAt(endAbs.index);
          this.editor.setSelection(
            this.monaco.Selection.createWithDirection(
              startPos.lineNumber,
              startPos.column,
              endPos.lineNumber,
              endPos.column,
              this.savedSelection.direction
            )
          );
        }
      }
    });

    this.rerenderDecorations();
  };

  private rerenderDecorations = () => {
    if (!this.awareness || this.editor.getModel() !== this.model) return;

    const newDecorations: Monaco.editor.IModelDeltaDecoration[] = [];

    this.awareness.getStates().forEach((state, clientID) => {
      if (
        clientID === this.doc.clientID ||
        !state?.selection?.anchor ||
        !state?.selection?.head
      ) {
        return;
      }

      const anchorAbs = Y.createAbsolutePositionFromRelativePosition(
        state.selection.anchor,
        this.doc
      );
      const headAbs = Y.createAbsolutePositionFromRelativePosition(
        state.selection.head,
        this.doc
      );

      if (
        !anchorAbs ||
        !headAbs ||
        anchorAbs.type !== this.ytext ||
        headAbs.type !== this.ytext
      ) {
        return;
      }

      let start: Monaco.IPosition;
      let end: Monaco.IPosition;
      let afterContentClassName: string | null = null;
      let beforeContentClassName: string | null = null;

      if (anchorAbs.index <= headAbs.index) {
        start = this.model.getPositionAt(anchorAbs.index);
        end = this.model.getPositionAt(headAbs.index);
        afterContentClassName = `yRemoteSelectionHead yRemoteSelectionHead-${clientID}`;
      } else {
        start = this.model.getPositionAt(headAbs.index);
        end = this.model.getPositionAt(anchorAbs.index);
        beforeContentClassName = `yRemoteSelectionHead yRemoteSelectionHead-${clientID}`;
      }

      newDecorations.push({
        range: new this.monaco.Range(
          start.lineNumber,
          start.column,
          end.lineNumber,
          end.column
        ),
        options: {
          className: `yRemoteSelection yRemoteSelection-${clientID}`,
          afterContentClassName,
          beforeContentClassName,
          stickiness:
            this.monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      });
    });

    this.decorations = this.editor.deltaDecorations(
      this.decorations,
      newDecorations
    );
  };

  public destroy() {
    this.contentDisposable.dispose();
    this.cursorDisposable?.dispose();
    this.disposeDisposable.dispose();
    this.ytext.unobserve(this.handleYTextEvent);
    this.doc.off('beforeAllTransactions', this.handleBeforeAllTransactions);
    if (this.awareness) {
      this.awareness.off('change', this.rerenderDecorations);
    }
    if (this.decorations.length > 0 && !this.model.isDisposed()) {
      this.decorations = this.editor.deltaDecorations(this.decorations, []);
    }
  }
}
