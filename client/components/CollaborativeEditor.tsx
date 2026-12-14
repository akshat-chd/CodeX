'use client';

import { useEffect, useRef, useState } from 'react';
import Editor, { OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { diffChars } from 'diff';
import {
  Check,
  Copy,
  ExternalLink,
  Play,
  RotateCcw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  LANGUAGE_OPTIONS,
  STARTER_TEMPLATES,
  copyToClipboard,
  getYjsWsUrl,
} from '@/lib/constants';
import { formatCode } from '@/lib/formatCode';
import { MonacoYjsBinding } from '@/lib/monacoYjsBinding';
import { ThemeMode } from '@/lib/useTheme';
import { Language } from '@/types/room';

interface CollaborativeEditorProps {
  roomId: string;
  userId: string;
  language: Language;
  readOnly?: boolean;
  theme: ThemeMode;
  onLanguageChange: (lang: Language) => void;
  userName: string;
  userColor: string;
  contestId?: string;
  problemId?: string;
  isExecuting: boolean;
  onRunAll: () => void;
  onCodeGetterReady: (getter: () => string) => void;
  onYjsStatusChange?: (status: 'connected' | 'connecting' | 'disconnected') => void;
  onToast: (message: string) => void;
}

function escapeCssContent(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
}

export default function CollaborativeEditor({
  roomId,
  userId,
  language,
  readOnly = false,
  theme,
  onLanguageChange,
  userName,
  userColor,
  contestId,
  isExecuting,
  onRunAll,
  onCodeGetterReady,
  onYjsStatusChange,
  onToast,
}: CollaborativeEditorProps) {
  const [editorInstance, setEditorInstance] =
    useState<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedOnly, setCopiedOnly] = useState(false);

  const ydocRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);
  const bindingRef = useRef<MonacoYjsBinding | null>(null);
  const styleElRef = useRef<HTMLStyleElement | null>(null);
  const languageRef = useRef<Language>(language);
  languageRef.current = language;

  // Initialize Yjs Doc & WebsocketProvider once per room
  useEffect(() => {
    const ydoc = new Y.Doc();
    const provider = new WebsocketProvider(getYjsWsUrl(), roomId, ydoc, {
      params: { userId },
    });

    ydocRef.current = ydoc;
    providerRef.current = provider;

    onYjsStatusChange?.('connecting');

    const handleStatus = ({ status }: { status: 'connected' | 'connecting' | 'disconnected' }) => {
      onYjsStatusChange?.(status);
    };
    provider.on('status', handleStatus);

    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-cfcollab-cursors', roomId);
    document.head.appendChild(styleEl);
    styleElRef.current = styleEl;

    const updateCursorStyles = () => {
      if (!styleElRef.current) return;
      const states = provider.awareness.getStates();
      const rules: string[] = [];
      states.forEach((state, clientID) => {
        if (clientID === ydoc.clientID) return;
        const user = state?.user as { name?: string; color?: string } | undefined;
        if (!user) return;
        const color = user.color || '#10b981';
        const label = escapeCssContent(user.name || 'Peer');
        rules.push(`
          .yRemoteSelection-${clientID} {
            background-color: ${color}2e !important;
          }
          .yRemoteSelectionHead-${clientID} {
            border-color: ${color} !important;
          }
          .yRemoteSelectionHead-${clientID}::after {
            content: "${label}";
            background-color: ${color} !important;
            color: #09090b !important;
          }
        `);
      });
      styleElRef.current.textContent = rules.join('\n');
    };

    provider.awareness.on('change', updateCursorStyles);

    return () => {
      bindingRef.current?.destroy();
      bindingRef.current = null;
      provider.awareness.off('change', updateCursorStyles);
      provider.off('status', handleStatus);
      provider.destroy();
      ydoc.destroy();
      styleEl.remove();
      ydocRef.current = null;
      providerRef.current = null;
      styleElRef.current = null;
    };
  }, [roomId, userId]);

  useEffect(() => {
    const provider = providerRef.current;
    if (!provider) return;
    provider.awareness.setLocalStateField('user', {
      name: userName,
      color: userColor,
    });
  }, [userName, userColor]);

  useEffect(() => {
    const editor = editorInstance;
    const monaco = monacoRef.current;
    const ydoc = ydocRef.current;
    const provider = providerRef.current;
    if (!editor || !monaco || !ydoc || !provider) return;

    const model = editor.getModel();
    if (!model) return;

    bindingRef.current?.destroy();
    bindingRef.current = null;

    const ytext = ydoc.getText(`code-${language}`);

    const binding = new MonacoYjsBinding(
      monaco,
      ytext,
      model,
      editor,
      provider.awareness
    );
    bindingRef.current = binding;

    // Fallback starter template only if server didn't initialize (e.g. older server)
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleFallbackIfNeeded = () => {
      if (fallbackTimer) clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(() => {
        const meta = ydoc.getMap('meta');
        const initKey = `init-${language}`;
        if (ytext.length === 0 && !meta.get(initKey)) {
          ydoc.transact(() => {
            if (ytext.length === 0 && !meta.get(initKey)) {
              meta.set(initKey, true);
              ytext.insert(0, STARTER_TEMPLATES[language]);
            }
          }, 'starter-template');
        }
      }, 350);
    };

    const onSync = (isSynced: boolean) => {
      if (isSynced) {
        scheduleFallbackIfNeeded();
      }
    };

    if (provider.synced) {
      scheduleFallbackIfNeeded();
    } else {
      provider.on('sync', onSync);
    }

    return () => {
      if (fallbackTimer) clearTimeout(fallbackTimer);
      provider.off('sync', onSync);
      binding.destroy();
      if (bindingRef.current === binding) {
        bindingRef.current = null;
      }
    };
  }, [editorInstance, language]);

  useEffect(() => {
    editorInstance?.updateOptions({ readOnly });
  }, [editorInstance, readOnly]);

  const handleEditorMount: OnMount = (editor, monaco) => {
    monacoRef.current = monaco;
    setEditorInstance(editor);
    onCodeGetterReady(() => editor.getValue());
  };

  const applyMinimalYTextUpdate = (nextCode: string) => {
    const ydoc = ydocRef.current;
    if (!ydoc) return;
    const ytext = ydoc.getText(`code-${language}`);
    const currentCode = ytext.toString();
    const normalizedNext = nextCode.replace(/\r\n/g, '\n');
    if (currentCode === normalizedNext) return;

    const diffs = diffChars(currentCode, normalizedNext);
    ydoc.transact(() => {
      let cursor = 0;
      for (const part of diffs) {
        if (part.added) {
          ytext.insert(cursor, part.value);
          cursor += part.value.length;
        } else if (part.removed) {
          ytext.delete(cursor, part.value.length);
        } else {
          cursor += part.value.length;
        }
      }
    });
  };

  const handleFormatCode = () => {
    const current = editorInstance?.getValue() || '';
    if (!current.trim()) return;
    const formatted = formatCode(current, language);
    if (formatted === current.replace(/\r\n/g, '\n')) {
      onToast('Code is already formatted');
      return;
    }
    applyMinimalYTextUpdate(formatted);
    onToast('Formatted code');
  };

  const handleResetTemplate = () => {
    applyMinimalYTextUpdate(STARTER_TEMPLATES[language]);
    onToast(`Loaded ${language.toUpperCase()} starter template`);
  };

  const handleCopyCode = async () => {
    const code = editorInstance?.getValue() || '';
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopiedOnly(true);
      setTimeout(() => setCopiedOnly(false), 2000);
      onToast('Code copied to clipboard.');
    } else {
      onToast('Unable to access clipboard. Select code and press Ctrl/Cmd+C.');
    }
  };

  const handleCopyAndSubmit = async () => {
    const code = editorInstance?.getValue() || '';
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      onToast('Code copied! Opening Codeforces submit page...');
    } else {
      onToast('Opening Codeforces submit page...');
    }

    const submitUrl = contestId
      ? `https://codeforces.com/contest/${contestId}/submit`
      : 'https://codeforces.com/problemset/submit';
    window.open(submitUrl, '_blank', 'noopener,noreferrer');
  };

  const monacoLanguage =
    LANGUAGE_OPTIONS.find((opt) => opt.value === language)?.monacoLang || 'cpp';

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#0d1015] transition-colors duration-200">
      {/* Calm Architectural Editor Toolbar */}
      <div className="h-11 px-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-[#10151d] flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 shrink-0">
          <select
            aria-label="Programming Language"
            value={language}
            disabled={readOnly}
            onChange={(e) => onLanguageChange(e.target.value as Language)}
            className="h-7 px-2.5 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 disabled:opacity-60 text-xs font-medium text-slate-800 dark:text-zinc-200 focus:outline-none focus:border-[#4a7eb6] transition-colors cursor-pointer"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleFormatCode}
            disabled={readOnly}
            title="Format code"
            className="h-7 px-2.5 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 border border-slate-200 dark:border-zinc-800 text-xs text-slate-700 dark:text-zinc-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Wand2 className="h-3 w-3 text-[#4a7eb6]" />
            <span className="hidden sm:inline">Format</span>
          </button>

          <button
            type="button"
            onClick={handleResetTemplate}
            disabled={readOnly}
            title="Reset to starter template"
            className="h-7 px-2.5 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 border border-slate-200 dark:border-zinc-800 text-xs text-slate-700 dark:text-zinc-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="h-3 w-3 opacity-75" />
            <span>Template</span>
          </button>

          {readOnly && (
            <span className="px-2 py-0.5 border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 text-[10px] font-mono uppercase tracking-wider text-amber-800 dark:text-amber-300 whitespace-nowrap">
              Host Locked
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRunAll}
            disabled={isExecuting}
            className="h-7 px-3 bg-slate-900 hover:bg-[#2c5d94] dark:bg-zinc-100 dark:hover:bg-[#699cd3] disabled:opacity-50 disabled:cursor-not-allowed text-white dark:text-slate-950 font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>{isExecuting ? 'Running...' : 'Run All'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyCode}
            title="Copy code to clipboard"
            className="h-7 px-2.5 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-300 dark:border-zinc-700 text-slate-800 dark:text-zinc-200 font-medium text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            {copiedOnly ? (
              <Check className="h-3.5 w-3.5 text-[#4a7eb6]" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>{copiedOnly ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyAndSubmit}
            title="Copy code & open Codeforces submit page"
            className="h-7 px-3 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-300 dark:border-zinc-700 text-slate-800 dark:text-zinc-200 font-medium text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#4a7eb6]" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>Copy &amp; Submit</span>
            <ExternalLink className="h-3 w-3 opacity-70" />
          </button>
        </div>
      </div>

      {/* Monaco Editor */}
      <div className="flex-1 min-h-0 relative">
        <Editor
          height="100%"
          language={monacoLanguage}
          theme={theme === 'dark' ? 'vs-dark' : 'light'}
          onMount={handleEditorMount}
          loading={
            <div className="h-full flex items-center justify-center bg-white dark:bg-[#0c1016] text-xs text-slate-400 dark:text-zinc-500 gap-2">
              <Sparkles className="h-4 w-4 text-[#4a7eb6] animate-pulse" />
              Loading collaborative editor...
            </div>
          }
          options={{
            readOnly,
            fontSize: 13.5,
            lineHeight: 21,
            fontFamily:
              'var(--font-jetbrains-mono), ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 4,
            insertSpaces: true,
            smoothScrolling: true,
            cursorBlinking: 'smooth',
            renderLineHighlight: 'line',
            padding: { top: 14, bottom: 14 },
          }}
        />
      </div>
    </div>
  );
}
