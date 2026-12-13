'use client';

import { useMemo } from 'react';
import {
  Bookmark,
  BookOpen,
  Clock,
  Download,
  ExternalLink,
  FileEdit,
  HardDrive,
  Sparkles,
} from 'lucide-react';
import { API_URL, getPublicApiOrigin } from '@/lib/constants';
import MathHtml from './MathHtml';
import { ProblemData } from '@/types/room';

interface ProblemViewerProps {
  roomId: string;
  problem: ProblemData | null;
  isLoading: boolean;
  onQuickLoad: (problemId: string) => void;
  onOpenManualModal: () => void;
}

export function buildImportBookmarklet(roomId: string): string {
  const origin = getPublicApiOrigin();
  const actionUrl = `${origin}/api/rooms/${encodeURIComponent(roomId)}/problem`;
  // Uses form-action POST so it works even under Codeforces' strict connect-src CSP
  const js = `(function(){var e=document.querySelector('.problem-statement');if(!e){alert('Open a Codeforces problem page first.');return;}var f=document.createElement('form');f.method='POST';f.action=${JSON.stringify(
    actionUrl
  )};f.target='_blank';var add=function(k,v){var i=document.createElement('input');i.type='hidden';i.name=k;i.value=v;f.appendChild(i);};add('rawHtml',e.outerHTML);add('url',location.href);add('source','extension');add('closePopup','1');document.body.appendChild(f);f.submit();f.remove();})();`;
  return `javascript:${encodeURIComponent(js)}`;
}

export default function ProblemViewer({
  roomId,
  problem,
  isLoading,
  onQuickLoad,
  onOpenManualModal,
}: ProblemViewerProps) {
  const bookmarkletHref = useMemo(() => buildImportBookmarklet(roomId), [roomId]);

  if (isLoading) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center text-slate-500 dark:text-zinc-400">
        <div className="h-8 w-8 rounded-full border-2 border-emerald-500/30 border-t-emerald-500 animate-spin mb-3" />
        <p className="text-sm font-medium text-slate-800 dark:text-zinc-200">
          Fetching Codeforces problem...
        </p>
        <p className="text-xs text-slate-400 dark:text-zinc-500 mt-1">
          Parsing statement, math, and sample tests
        </p>
      </div>
    );
  }

  if (!problem) {
    return (
      <div className="h-full overflow-y-auto flex flex-col items-center justify-center p-6 text-center">
        <div className="h-12 w-12 rounded-2xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center mb-4">
          <BookOpen className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
        </div>
        <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          No Problem Loaded
        </h3>
        <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-xs mt-1.5 leading-relaxed">
          Enter a Codeforces ID (like{' '}
          <code className="text-emerald-600 dark:text-emerald-400 font-mono">1900A</code>) or URL
          above, or use the zero-install bookmarklet below.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
          {['1900A', '4A', '1915C'].map((sampleId) => (
            <button
              key={sampleId}
              type="button"
              onClick={() => onQuickLoad(sampleId)}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-800 text-xs font-mono text-slate-700 dark:text-zinc-200 flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="h-3 w-3 text-emerald-500" />
              Try {sampleId}
            </button>
          ))}
        </div>

        {/* Zero-Install Bookmarklet + Extension Zip */}
        <div className="mt-6 w-full max-w-sm p-3.5 rounded-xl bg-slate-50 dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800 space-y-2.5 text-left">
          <div className="text-[11px] font-semibold text-slate-700 dark:text-zinc-200">
            1-Click Import (No Extension Unpacking Needed)
          </div>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
            Drag this button to your bookmarks bar once. Click it on any Codeforces problem to send
            it straight into room <code className="font-mono text-emerald-600 dark:text-emerald-400">{roomId}</code>:
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={bookmarkletHref}
              onClick={(e) => e.preventDefault()}
              title="Drag this button to your browser Bookmarks Bar"
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-grab active:cursor-grabbing"
            >
              <Bookmark className="h-3 w-3" />
              Send to Room {roomId}
            </a>
            <a
              href={`${API_URL}/api/extension/download`}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-800 text-xs text-slate-600 dark:text-zinc-300 inline-flex items-center gap-1.5 transition-colors"
            >
              <Download className="h-3 w-3" />
              Extension .zip
            </a>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenManualModal}
          className="mt-4 px-3.5 py-1.5 rounded-lg text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-200 dark:hover:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center gap-1.5 transition-colors"
        >
          <FileEdit className="h-3.5 w-3.5" />
          Import HTML / Enter manually
        </button>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-5 space-y-6">
      {/* Header */}
      <div className="border-b border-slate-200 dark:border-zinc-800/80 pb-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-50 leading-snug">
            {problem.title}
          </h2>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenManualModal}
              title="Edit or replace problem"
              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-800 text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 transition-colors"
            >
              <FileEdit className="h-3.5 w-3.5" />
            </button>
            {problem.url && (
              <a
                href={problem.url}
                target="_blank"
                rel="noopener noreferrer"
                title="Open on Codeforces"
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-800 text-slate-500 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300">
            <Clock className="h-3 w-3 text-sky-500" />
            {problem.timeLimit}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300">
            <HardDrive className="h-3 w-3 text-amber-500" />
            {problem.memoryLimit}
          </span>
          <span className="inline-flex items-center px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-mono uppercase text-[10px]">
            {problem.source}
          </span>
        </div>
      </div>

      {/* Statement Body */}
      <MathHtml html={problem.statementHtml} />

      {/* Input Specification */}
      {problem.inputSpecHtml && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-zinc-200 uppercase tracking-wider border-b border-slate-200 dark:border-zinc-800/70 pb-1.5">
            Input
          </h3>
          <MathHtml html={problem.inputSpecHtml} />
        </section>
      )}

      {/* Output Specification */}
      {problem.outputSpecHtml && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-zinc-200 uppercase tracking-wider border-b border-slate-200 dark:border-zinc-800/70 pb-1.5">
            Output
          </h3>
          <MathHtml html={problem.outputSpecHtml} />
        </section>
      )}

      {/* Sample Tests Preview */}
      {problem.sampleTests && problem.sampleTests.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-zinc-200 uppercase tracking-wider border-b border-slate-200 dark:border-zinc-800/70 pb-1.5">
            Examples
          </h3>
          <div className="space-y-3">
            {problem.sampleTests.map((tc) => (
              <div
                key={tc.id}
                className="rounded-xl border border-slate-200 dark:border-zinc-800/90 bg-slate-50 dark:bg-[#11141a] overflow-hidden"
              >
                <div className="px-3 py-1.5 bg-slate-100/80 dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                  {tc.name}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-zinc-800">
                  <div className="p-3">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-zinc-500 mb-1">
                      Input
                    </div>
                    <pre className="text-xs font-mono text-slate-800 dark:text-zinc-200 whitespace-pre-wrap break-all">
                      {tc.input || '(empty)'}
                    </pre>
                  </div>
                  <div className="p-3">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-zinc-500 mb-1">
                      Output
                    </div>
                    <pre className="text-xs font-mono text-emerald-700 dark:text-emerald-300 whitespace-pre-wrap break-all">
                      {tc.expectedOutput || '(empty)'}
                    </pre>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Note */}
      {problem.noteHtml && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-zinc-200 uppercase tracking-wider border-b border-slate-200 dark:border-zinc-800/70 pb-1.5">
            Note
          </h3>
          <MathHtml html={problem.noteHtml} />
        </section>
      )}
    </div>
  );
}
