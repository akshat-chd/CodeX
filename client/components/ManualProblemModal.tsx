'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Code2,
  Copy,
  Download,
  FileEdit,
  Plus,
  Puzzle,
  Trash2,
  X,
} from 'lucide-react';
import { API_URL, copyToClipboard, getPublicApiOrigin } from '@/lib/constants';
import { buildImportBookmarklet } from './ProblemViewer';
import { ProblemData, TestCase } from '@/types/room';

function statementHtmlToPlainText(html: string): string {
  return html
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface ManualProblemModalProps {
  isOpen: boolean;
  roomId: string;
  cloudflareWarning?: string | null;
  currentProblem?: ProblemData | null;
  initialTarget?: {
    contestId?: string;
    index?: string;
    problemId?: string;
    url?: string;
    title?: string;
    rating?: number;
    tags?: string[];
  } | null;
  onClose: () => void;
  onSaved: () => void;
}

type ModalTab = 'html' | 'manual' | 'extension';

export default function ManualProblemModal({
  isOpen,
  roomId,
  cloudflareWarning,
  currentProblem,
  initialTarget,
  onClose,
  onSaved,
}: ManualProblemModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('html');
  const [rawHtml, setRawHtml] = useState('');
  const [title, setTitle] = useState('');
  const [problemUrlOrId, setProblemUrlOrId] = useState('');
  const [timeLimit, setTimeLimit] = useState('1 second');
  const [memoryLimit, setMemoryLimit] = useState('256 megabytes');
  const [statementText, setStatementText] = useState('');
  const [samples, setSamples] = useState<{ input: string; expectedOutput: string }[]>([
    { input: '', expectedOutput: '' },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const bookmarkletHref = useMemo(() => buildImportBookmarklet(roomId), [roomId]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setRawHtml('');
    if (initialTarget) {
      setActiveTab('html');
      setProblemUrlOrId(initialTarget.url || initialTarget.problemId || '');
      setTitle(
        initialTarget.title ||
          (initialTarget.problemId ? `Problem ${initialTarget.problemId}` : '')
      );
      setTimeLimit('1 second');
      setMemoryLimit('256 megabytes');
      setStatementText('');
      setSamples([{ input: '', expectedOutput: '' }]);
    } else if (currentProblem) {
      setActiveTab('manual');
      setProblemUrlOrId(currentProblem.url || currentProblem.problemId || '');
      setTitle(currentProblem.title || '');
      setTimeLimit(currentProblem.timeLimit || '1 second');
      setMemoryLimit(currentProblem.memoryLimit || '256 megabytes');
      setStatementText(statementHtmlToPlainText(currentProblem.statementHtml || ''));
      setSamples(
        currentProblem.sampleTests && currentProblem.sampleTests.length > 0
          ? currentProblem.sampleTests.map((t) => ({
              input: t.input,
              expectedOutput: t.expectedOutput,
            }))
          : [{ input: '', expectedOutput: '' }]
      );
    } else {
      setActiveTab('html');
      setProblemUrlOrId('');
      setTitle('');
      setTimeLimit('1 second');
      setMemoryLimit('256 megabytes');
      setStatementText('');
      setSamples([{ input: '', expectedOutput: '' }]);
    }
  }, [isOpen, initialTarget, currentProblem]);

  if (!isOpen) return null;

  const companionWebhookUrl = `${getPublicApiOrigin()}/api/rooms/${encodeURIComponent(roomId)}/companion`;

  const handleCopyWebhook = async () => {
    const ok = await copyToClipboard(companionWebhookUrl);
    if (ok) {
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    }
  };

  const handleAddSample = () => {
    setSamples((prev) => [...prev, { input: '', expectedOutput: '' }]);
  };

  const handleRemoveSample = (idx: number) => {
    setSamples((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (activeTab === 'html') {
      if (!rawHtml.trim()) {
        setError('Paste the Codeforces page HTML (View Page Source) or .problem-statement HTML.');
        return;
      }

      setSubmitting(true);
      try {
        const res = await fetch(`${API_URL}/api/rooms/${encodeURIComponent(roomId)}/problem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rawHtml,
            problemUrlOrId: problemUrlOrId.trim() || undefined,
            contestId: initialTarget?.contestId,
            index: initialTarget?.index,
            url: initialTarget?.url,
            source: 'manual',
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to parse pasted HTML');
        }
        onSaved();
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to parse HTML');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (
      !title.trim() &&
      !statementText.trim() &&
      samples.every((s) => !s.input && !s.expectedOutput)
    ) {
      setError('Please enter at least a title, statement, or sample test case.');
      return;
    }

    setSubmitting(true);
    try {
      const sampleTests: TestCase[] = samples
        .filter((s) => s.input.trim() !== '' || s.expectedOutput.trim() !== '')
        .map((s, idx) => ({
          id: `sample-${idx + 1}`,
          name: `Sample ${idx + 1}`,
          input: s.input,
          expectedOutput: s.expectedOutput,
          isSample: true,
        }));

      const res = await fetch(`${API_URL}/api/rooms/${encodeURIComponent(roomId)}/problem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || 'Manual Problem',
          problemUrlOrId: problemUrlOrId.trim() || undefined,
          contestId: initialTarget?.contestId,
          index: initialTarget?.index,
          url: initialTarget?.url,
          timeLimit: timeLimit.trim() || '1 second',
          memoryLimit: memoryLimit.trim() || '256 megabytes',
          statementText,
          sampleTests,
          source: 'manual',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save problem');
      }

      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save manual problem');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-[#141820] border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Load Problem (Cloudflare Fallback &amp; Importer)
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pt-3 border-b border-slate-200 dark:border-zinc-800 flex items-center gap-3 bg-slate-50/70 dark:bg-[#11141a]">
          <button
            type="button"
            onClick={() => setActiveTab('html')}
            className={`pb-2.5 px-2 text-xs font-medium border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeTab === 'html'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            Smart Paste (Text / HTML)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={`pb-2.5 px-2 text-xs font-medium border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeTab === 'manual'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            <FileEdit className="h-3.5 w-3.5" />
            Manual Fields
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('extension')}
            className={`pb-2.5 px-2 text-xs font-medium border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeTab === 'extension'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            <Puzzle className="h-3.5 w-3.5" />
            Chrome Extension / Companion
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {cloudflareWarning && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex items-start justify-between gap-3 text-xs text-amber-800 dark:text-amber-200">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Cloudflare blocked direct server fetch (403)
                    {initialTarget?.title ? ` — "${initialTarget.title}"` : ''}
                    {typeof initialTarget?.rating === 'number' ? ` (*${initialTarget.rating})` : ''}
                  </div>
                  <div className="opacity-85 mt-0.5">
                    Open the problem on Codeforces, press <strong>Cmd+A → Cmd+C</strong> (no View Source needed!), and paste below—or click <strong>Send to CFCollab</strong> with the Chrome extension.
                  </div>
                </div>
              </div>
              {initialTarget?.url && (
                <a
                  href={initialTarget.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  Open on CF ↗
                </a>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {activeTab === 'html' && (
            <div className="space-y-3">
              <div className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                Open the problem in your browser
                {initialTarget?.url ? (
                  <>
                    {' '}(
                    <a
                      href={initialTarget.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-600 dark:text-emerald-400 underline"
                    >
                      {initialTarget.url}
                    </a>
                    )
                  </>
                ) : null}
                , press{' '}
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200">
                  Cmd/Ctrl+A
                </kbd>{' '}
                then{' '}
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200">
                  Cmd/Ctrl+C
                </kbd>{' '}
                (or View Source HTML), and paste below—we auto-extract statement &amp; sample tests.
              </div>
              <textarea
                rows={10}
                value={rawHtml}
                onChange={(e) => setRawHtml(e.target.value)}
                placeholder="Paste visible Codeforces page text (Cmd+A, Cmd+C) or HTML source here..."
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs font-mono text-slate-800 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}

          {activeTab === 'manual' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Problem Title
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. A. Cover in Water"
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Codeforces ID or URL (optional)
                  </label>
                  <input
                    type="text"
                    value={problemUrlOrId}
                    onChange={(e) => setProblemUrlOrId(e.target.value)}
                    placeholder="e.g. 1900A or https://codeforces.com/..."
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs font-mono text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Time Limit
                  </label>
                  <input
                    type="text"
                    value={timeLimit}
                    onChange={(e) => setTimeLimit(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Memory Limit
                  </label>
                  <input
                    type="text"
                    value={memoryLimit}
                    onChange={(e) => setMemoryLimit(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Problem Statement (supports KaTeX{' '}
                  <code className="text-emerald-600 dark:text-emerald-400">$$$...$$$</code> or{' '}
                  <code className="text-emerald-600 dark:text-emerald-400">$...$</code>)
                </label>
                <textarea
                  rows={5}
                  value={statementText}
                  onChange={(e) => setStatementText(e.target.value)}
                  placeholder="Paste the problem statement here..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500 font-sans"
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    Sample Test Cases
                  </label>
                  <button
                    type="button"
                    onClick={handleAddSample}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs text-slate-700 dark:text-zinc-200 flex items-center gap-1"
                  >
                    <Plus className="h-3 w-3" />
                    Add Sample
                  </button>
                </div>

                {samples.map((sample, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                        Sample {idx + 1}
                      </span>
                      {samples.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSample(idx)}
                          className="text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <textarea
                        rows={3}
                        value={sample.input}
                        onChange={(e) =>
                          setSamples((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, input: e.target.value } : s))
                          )
                        }
                        placeholder="Sample input"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs font-mono text-slate-800 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                      />
                      <textarea
                        rows={3}
                        value={sample.expectedOutput}
                        onChange={(e) =>
                          setSamples((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, expectedOutput: e.target.value } : s
                            )
                          )
                        }
                        placeholder="Expected output"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs font-mono text-slate-800 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {activeTab === 'extension' && (
            <div className="space-y-4 text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-2.5">
                <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                  Option 1: 1-Click Bookmarklet (Zero Install / Works in Chrome, Safari, Firefox)
                </div>
                <p className="text-slate-500 dark:text-zinc-400">
                  Browsers block websites from auto-installing extensions. Instead, drag this button
                  to your Bookmarks Bar once, then click it on any Codeforces problem page:
                </p>
                <a
                  href={bookmarkletHref}
                  onClick={(e) => e.preventDefault()}
                  title="Drag this button to your browser Bookmarks Bar"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-grab active:cursor-grabbing"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  Send to Room {roomId}
                </a>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Option 2: CFCollab Extension v2 (1-Click Button Inside Codeforces)
                  </span>
                  <a
                    href={`${API_URL}/api/extension/download`}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-950 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-[11px] font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 shrink-0"
                  >
                    <Download className="h-3 w-3" />
                    Download .zip
                  </a>
                </div>
                <ol className="list-decimal pl-4 space-y-1 text-slate-500 dark:text-zinc-400">
                  <li>
                    Download &amp; unzip once, open{' '}
                    <code className="text-slate-700 dark:text-zinc-200">chrome://extensions</code>,
                    enable <strong>Developer mode</strong>, and <strong>Load unpacked</strong>.
                  </li>
                  <li>
                    Every Codeforces problem will now show a <strong>Send to CFCollab</strong> button right next to the title—1 click syncs to your open room (or creates a new room automatically!).
                  </li>
                </ol>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 space-y-2">
                <div className="font-semibold text-sky-600 dark:text-sky-400">
                  Option 2: Competitive Companion (Limits + Sample Tests)
                </div>
                <p className="text-slate-500 dark:text-zinc-400">
                  If you already use the Competitive Companion browser extension, add this URL to
                  its <em>Custom ports / URLs</em> setting:
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-[11px] font-mono text-slate-700 dark:text-zinc-200 overflow-x-auto">
                    {companionWebhookUrl}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyWebhook}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-200/80 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs text-slate-700 dark:text-zinc-200 flex items-center gap-1 shrink-0"
                  >
                    {copiedWebhook ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedWebhook ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-300 transition-colors"
            >
              Cancel
            </button>
            {activeTab !== 'extension' && (
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50 text-xs font-semibold text-white dark:text-zinc-950 transition-colors"
              >
                {submitting
                  ? 'Importing...'
                  : activeTab === 'html'
                    ? 'Parse & Sync to Room'
                    : 'Save & Sync to Room'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
