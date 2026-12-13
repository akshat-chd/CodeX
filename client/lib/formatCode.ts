import { Language } from '@/types/room';

/**
 * Clean brace-language formatter for C++ and Java.
 * Normalizes line endings, trims trailing whitespace, aligns 4-space indentation,
 * keeps preprocessor directives at column 0, and respects strings/comments.
 */
function formatBraceCode(source: string): string {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let indentLevel = 0;
  let inBlockComment = false;
  let blankStreak = 0;

  const countBracesOutsideStrings = (
    line: string
  ): { leadingClose: number; netDelta: number; endsInComment: boolean } => {
    let i = 0;
    let inString: '"' | "'" | null = null;
    let leadingClose = 0;
    let seenNonClose = false;
    let openCount = 0;
    let closeCount = 0;
    let localBlockComment = inBlockComment;

    while (i < line.length) {
      const ch = line[i];
      const next = line[i + 1];

      if (localBlockComment) {
        if (ch === '*' && next === '/') {
          localBlockComment = false;
          i += 2;
          continue;
        }
        i++;
        continue;
      }

      if (!inString && ch === '/' && next === '/') {
        break;
      }

      if (!inString && ch === '/' && next === '*') {
        localBlockComment = true;
        i += 2;
        continue;
      }

      if (inString) {
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === inString) {
          inString = null;
        }
        i++;
        continue;
      }

      if (ch === '"' || ch === "'") {
        seenNonClose = true;
        inString = ch;
        i++;
        continue;
      }

      if (ch === '}') {
        closeCount++;
        if (!seenNonClose) {
          leadingClose++;
        }
      } else if (ch === '{') {
        seenNonClose = true;
        openCount++;
      } else if (!/\s/.test(ch)) {
        seenNonClose = true;
      }

      i++;
    }

    return {
      leadingClose,
      netDelta: openCount - closeCount,
      endsInComment: localBlockComment,
    };
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed === '') {
      blankStreak++;
      if (blankStreak <= 1 && out.length > 0) {
        out.push('');
      }
      continue;
    }

    blankStreak = 0;

    // Keep C/C++ preprocessor directives unindented
    if (!inBlockComment && trimmed.startsWith('#')) {
      out.push(trimmed);
      continue;
    }

    const { leadingClose, netDelta, endsInComment } =
      countBracesOutsideStrings(trimmed);

    const effectiveIndent = Math.max(0, indentLevel - leadingClose);
    const isAccessOrSwitchLabel =
      !inBlockComment &&
      /^(public|private|protected)\s*:|^case\b.*:|^default\s*:/.test(trimmed);

    const lineIndent =
      isAccessOrSwitchLabel && effectiveIndent > 0
        ? effectiveIndent - 1
        : effectiveIndent;

    out.push(`${'    '.repeat(lineIndent)}${trimmed}`);

    indentLevel = Math.max(0, indentLevel + netDelta);
    inBlockComment = endsInComment;
  }

  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }

  return out.join('\n') + '\n';
}

function formatPythonCode(source: string): string {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let blankStreak = 0;

  for (const rawLine of lines) {
    // Convert leading tabs to 4 spaces without changing Python's semantic indentation
    const normalized = rawLine
      .replace(/^\t+/, (tabs) => '    '.repeat(tabs.length))
      .replace(/[ \t]+$/g, '');

    if (normalized === '') {
      blankStreak++;
      if (blankStreak <= 2 && out.length > 0) {
        out.push('');
      }
      continue;
    }

    blankStreak = 0;
    out.push(normalized);
  }

  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }

  return out.join('\n') + '\n';
}

export function formatCode(source: string, language: Language): string {
  if (!source.trim()) return source;
  if (language === 'python') {
    return formatPythonCode(source);
  }
  return formatBraceCode(source);
}
