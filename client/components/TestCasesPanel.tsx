'use client';

import { useEffect, useMemo, useState } from 'react';
import { diffChars } from 'diff';
import {
  AlertCircle,
  Columns2,
  Play,
  Plus,
  Terminal,
  Trash2,
} from 'lucide-react';
import { ExecutionVerdict, TestCase, TestExecutionResult } from '@/types/room';

interface TestCasesPanelProps {
  testCases: TestCase[];
  executionResults: Record<string, TestExecutionResult>;
  compilerError: string | null;
  isExecuting: boolean;
  onAddTest: () => void;
  onUpdateTest: (tc: TestCase) => void;
  onDeleteTest: (testId: string) => void;
  onRunSingle: (testId: string) => void;
}

const VERDICT_STYLES: Record<ExecutionVerdict, string> = {
  AC: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/35',
  WA: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-400 dark:border-rose-500/35',
  TLE: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-400 dark:border-amber-500/35',
  RE: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-400 dark:border-orange-500/35',
  CE: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/35',
  ERR: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30',
};

function visualizeTrailingWhitespace(text: string, hasMismatch: boolean): string {
  if (!hasMismatch) return text;
  return text
    .replace(/ +(?=\n|$)/g, (spaces) => '·'.repeat(spaces.length))
    .replace(/\n$/g, '↵\n');
}

function SideBySideDiff({
  expected,
  actual,
}: {
  expected: string;
  actual: string;
}) {
  const parts = useMemo(() => {
    const expNorm = expected.replace(/\r\n/g, '\n');
    const actNorm = actual.replace(/\r\n/g, '\n');
    const hasDiff = expNorm !== actNorm;
    const expVis = visualizeTrailingWhitespace(expNorm, hasDiff);
    const actVis = visualizeTrailingWhitespace(actNorm, hasDiff);
    return diffChars(expVis, actVis);
  }, [expected, actual]);

  return (
    <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-zinc-800/80 border border-slate-200 dark:border-zinc-800/80 rounded-lg bg-slate-50 dark:bg-[#11141a] overflow-hidden">
      <div className="p-3 overflow-x-auto">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500 mb-1.5">
          Expected Output
        </div>
        <pre className="text-xs font-mono whitespace-pre-wrap break-all leading-relaxed text-slate-800 dark:text-zinc-200">
          {parts.map((part, idx) => {
            if (part.added) return null;
            if (part.removed) {
              return (
                <span
                  key={idx}
                  className="bg-emerald-200/70 text-emerald-900 dark:bg-emerald-500/25 dark:text-emerald-200 underline decoration-emerald-500/60 rounded-[2px]"
                >
                  {part.value}
                </span>
              );
            }
            return <span key={idx}>{part.value}</span>;
          })}
          {expected.length === 0 && (
            <span className="text-slate-400 dark:text-zinc-600 italic">(empty)</span>
          )}
        </pre>
      </div>

      <div className="p-3 overflow-x-auto">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500 mb-1.5">
          Actual Output
        </div>
        <pre className="text-xs font-mono whitespace-pre-wrap break-all leading-relaxed text-slate-800 dark:text-zinc-200">
          {parts.map((part, idx) => {
            if (part.removed) return null;
            if (part.added) {
              return (
                <span
                  key={idx}
                  className="bg-rose-200/80 text-rose-900 dark:bg-rose-500/25 dark:text-rose-200 underline decoration-rose-500/70 rounded-[2px]"
                >
                  {part.value}
                </span>
              );
            }
            return <span key={idx}>{part.value}</span>;
          })}
          {actual.length === 0 && (
            <span className="text-slate-400 dark:text-zinc-600 italic">(empty)</span>
          )}
        </pre>
      </div>
    </div>
  );
}

export default function TestCasesPanel({
  testCases,
  executionResults,
  compilerError,
  isExecuting,
  onAddTest,
  onUpdateTest,
  onDeleteTest,
  onRunSingle,
}: TestCasesPanelProps) {
  const [activeTab, setActiveTab] = useState<string>('');
  const [showDiffView, setShowDiffView] = useState(true);

  useEffect(() => {
    if (compilerError) {
      setActiveTab('__compiler__');
      return;
    }
    if (testCases.length > 0 && !testCases.some((t) => t.id === activeTab)) {
      setActiveTab(testCases[0].id);
    }
  }, [testCases, compilerError]);

  const activeTest = testCases.find((t) => t.id === activeTab) || testCases[0];
  const activeResult = activeTest ? executionResults[activeTest.id] : undefined;

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#0d1015] transition-colors duration-200">
      {/* Top Bar: Scrollable Left Tabs + Pinned Right Controls (Zero Overlap) */}
      <div className="h-10 px-2.5 border-b border-slate-200 dark:border-zinc-800/80 bg-slate-50/80 dark:bg-[#11141a] flex items-center gap-2 shrink-0">
        {/* Scrollable Tabs Strip */}
        <div className="flex-1 min-w-0 overflow-x-auto no-scrollbar flex items-center gap-1">
          {testCases.map((tc) => {
            const res = executionResults[tc.id];
            const isSelected = activeTab === tc.id;
            return (
              <button
                key={tc.id}
                type="button"
                onClick={() => setActiveTab(tc.id)}
                className={`h-7 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  isSelected
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700 shadow-sm'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 hover:bg-slate-200/50 dark:hover:bg-zinc-800/50'
                }`}
              >
                <span>{tc.name}</span>
                {res && (
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${
                      VERDICT_STYLES[res.verdict]
                    }`}
                  >
                    {res.verdict}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={onAddTest}
            title="Add custom test case"
            className="h-7 px-2 rounded-lg text-xs text-slate-500 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-200/50 dark:hover:bg-zinc-800/60 flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('__compiler__')}
            className={`h-7 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === '__compiler__'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700 shadow-sm'
                : compilerError
                  ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 hover:bg-slate-200/50 dark:hover:bg-zinc-800/50'
            }`}
          >
            <Terminal className="h-3 w-3" />
            <span>Console</span>
            {compilerError && <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />}
          </button>
        </div>

        {/* Pinned Right Action Controls */}
        {activeTab !== '__compiler__' && activeTest && (
          <div className="shrink-0 flex items-center gap-1.5 pl-2 border-l border-slate-200 dark:border-zinc-800/80">
            <button
              type="button"
              onClick={() => setShowDiffView((v) => !v)}
              className={`h-7 px-2.5 rounded-lg text-xs border flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                showDiffView
                  ? 'bg-sky-50 border-sky-200 text-sky-700 dark:bg-sky-500/15 dark:border-sky-500/35 dark:text-sky-300'
                  : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900 dark:bg-zinc-900 dark:border-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
              title="Toggle Side-by-Side Diff Viewer"
            >
              <Columns2 className="h-3 w-3" />
              <span className="hidden sm:inline">Diff</span>
            </button>

            <button
              type="button"
              onClick={() => onRunSingle(activeTest.id)}
              disabled={isExecuting}
              title={`Run ${activeTest.name}`}
              className="h-7 px-2.5 rounded-lg bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 disabled:opacity-50 border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              <Play className="h-3 w-3 text-emerald-500" />
              <span>Run Test</span>
            </button>
          </div>
        )}
      </div>

      {/* Panel Content */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {activeTab === '__compiler__' ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-zinc-300">
              <Terminal className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-400" />
              Compiler &amp; Diagnostic Output
            </div>
            {compilerError ? (
              <pre className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 text-xs font-mono text-rose-700 dark:text-rose-300 whitespace-pre-wrap overflow-x-auto">
                {compilerError}
              </pre>
            ) : activeResult?.stderr ? (
              <pre className="p-3 rounded-lg bg-amber-50 dark:bg-zinc-900 border border-amber-200 dark:border-zinc-800 text-xs font-mono text-amber-800 dark:text-amber-300 whitespace-pre-wrap overflow-x-auto">
                {activeResult.stderr}
              </pre>
            ) : (
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800/80 text-xs text-slate-500 dark:text-zinc-500">
                No compiler errors reported. Run tests to view diagnostics.
              </div>
            )}
          </div>
        ) : activeTest ? (
          <>
            {/* Status Summary */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                  {activeTest.name}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                    activeTest.isSample
                      ? 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400'
                      : 'bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-500/10 dark:text-sky-400 dark:border-sky-500/20'
                  }`}
                >
                  {activeTest.isSample ? 'Sample' : 'Custom'}
                </span>
                {activeResult && (
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                        VERDICT_STYLES[activeResult.verdict]
                      }`}
                    >
                      {activeResult.verdict}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-400">
                      {activeResult.runtimeMs} ms
                    </span>
                  </div>
                )}
              </div>

              {testCases.length > 1 && (
                <button
                  type="button"
                  onClick={() => onDeleteTest(activeTest.id)}
                  title="Delete test case"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:text-zinc-500 dark:hover:text-rose-400 dark:hover:bg-zinc-800 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Editable Input & Expected Output */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500 mb-1.5">
                  Input (stdin)
                </label>
                <textarea
                  rows={4}
                  value={activeTest.input}
                  onChange={(e) => onUpdateTest({ ...activeTest, input: e.target.value })}
                  placeholder="Enter test input..."
                  className="w-full p-2.5 rounded-lg bg-slate-50 dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800 text-xs font-mono text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500 resize-y transition-colors"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500 mb-1.5">
                  Expected Output
                </label>
                <textarea
                  rows={4}
                  value={activeTest.expectedOutput}
                  onChange={(e) =>
                    onUpdateTest({ ...activeTest, expectedOutput: e.target.value })
                  }
                  placeholder="Enter expected output..."
                  className="w-full p-2.5 rounded-lg bg-slate-50 dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800 text-xs font-mono text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500 resize-y transition-colors"
                />
              </div>
            </div>

            {/* Execution Output & Diff Viewer */}
            {activeResult && (
              <div className="space-y-2.5 pt-1">
                {activeResult.stderr && (
                  <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-500/30 flex items-start gap-2">
                    <AlertCircle className="h-3.5 w-3.5 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
                    <pre className="text-xs font-mono text-rose-700 dark:text-rose-300 whitespace-pre-wrap break-all">
                      {activeResult.stderr}
                    </pre>
                  </div>
                )}

                {showDiffView ? (
                  <SideBySideDiff
                    expected={activeResult.expectedOutput}
                    actual={activeResult.actualOutput}
                  />
                ) : (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500 mb-1.5">
                      Actual Output (stdout)
                    </div>
                    <pre className="text-xs font-mono text-slate-800 dark:text-zinc-200 whitespace-pre-wrap break-all">
                      {activeResult.actualOutput || '(empty)'}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="h-full flex items-center justify-center text-xs text-slate-400 dark:text-zinc-500">
            Click &ldquo;+ Add&rdquo; or load a problem to create test cases.
          </div>
        )}
      </div>
    </div>
  );
}
