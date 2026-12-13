'use client';

import { useMemo } from 'react';
import katex from 'katex';

interface MathHtmlProps {
  html: string;
  className?: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function renderLatex(tex: string, displayMode: boolean): string {
  const cleanTex = decodeHtmlEntities(tex.trim());
  try {
    return katex.renderToString(cleanTex, {
      displayMode,
      throwOnError: false,
      strict: false,
      output: 'html',
    });
  } catch {
    return cleanTex;
  }
}

export default function MathHtml({ html, className = '' }: MathHtmlProps) {
  const renderedHtml = useMemo(() => {
    if (!html) return '';
    // Handle Codeforces normalized \[...\] and \(...\) plus manual $$...$$ and $...$
    let out = html.replace(/\\\[([\s\S]*?)\\\]/g, (_m, tex: string) =>
      renderLatex(tex, true)
    );
    out = out.replace(/\\\(([\s\S]*?)\\\)/g, (_m, tex: string) =>
      renderLatex(tex, false)
    );
    out = out.replace(/\$\$([\s\S]*?)\$\$/g, (_m, tex: string) =>
      renderLatex(tex, true)
    );
    out = out.replace(
      /(?<!\\)\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/g,
      (_m, tex: string) => renderLatex(tex, false)
    );
    return out;
  }, [html]);

  return (
    <div
      className={`cf-statement ${className}`}
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
}
