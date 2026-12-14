import axios, { AxiosError } from 'axios';
import * as cheerio from 'cheerio';
import { ProblemData, TestCase } from '../types';
import { problemCache } from './problemCache';

export interface ParsedTarget {
  contestId: string;
  index: string;
  problemId: string;
  url: string;
  isGym: boolean;
}

export class CloudflareBlockedError extends Error {
  public readonly target: ParsedTarget;
  public readonly statusCode: number;

  constructor(message: string, target: ParsedTarget, statusCode = 403) {
    super(message);
    this.name = 'CloudflareBlockedError';
    this.target = target;
    this.statusCode = statusCode;
  }
}

export function parseCodeforcesTarget(rawInput: string): ParsedTarget | null {
  const input = rawInput.trim();
  if (!input) return null;

  // Match full URLs:
  // https://codeforces.com/contest/1900/problem/A
  // https://codeforces.com/problemset/problem/1900/A
  // https://codeforces.com/gym/102951/problem/A
  const contestUrlMatch = input.match(
    /codeforces\.com\/(?:contest|gym)\/(\d+)\/problem\/([A-Za-z0-9]+)/i
  );
  if (contestUrlMatch) {
    const contestId = contestUrlMatch[1];
    const index = contestUrlMatch[2].toUpperCase();
    const isGym = /\/gym\//i.test(input);
    const url = isGym
      ? `https://codeforces.com/gym/${contestId}/problem/${index}`
      : `https://codeforces.com/contest/${contestId}/problem/${index}`;
    return {
      contestId,
      index,
      problemId: `${contestId}${index}`,
      url,
      isGym,
    };
  }

  const problemsetUrlMatch = input.match(
    /codeforces\.com\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)/i
  );
  if (problemsetUrlMatch) {
    const contestId = problemsetUrlMatch[1];
    const index = problemsetUrlMatch[2].toUpperCase();
    return {
      contestId,
      index,
      problemId: `${contestId}${index}`,
      url: `https://codeforces.com/problemset/problem/${contestId}/${index}`,
      isGym: false,
    };
  }

  // Match shorthand: 1900A, 1900/A, 1900-A, 1900 A, 1900A2
  const shorthandMatch = input.match(/^(\d{1,7})[\s\/\-_]?([A-Za-z][A-Za-z0-9]*)$/);
  if (shorthandMatch) {
    const contestId = shorthandMatch[1];
    const index = shorthandMatch[2].toUpperCase();
    return {
      contestId,
      index,
      problemId: `${contestId}${index}`,
      url: `https://codeforces.com/contest/${contestId}/problem/${index}`,
      isGym: false,
    };
  }

  return null;
}

/**
 * Converts Codeforces math delimiters ($$$$$$...$$$$$$ for display, $$$...$$$ for inline)
 * into \[...\] and \(...\) so KaTeX can render them cleanly without colliding with literal $.
 */
export function convertCodeforcesMath(html: string): string {
  if (!html) return '';
  let converted = html.replace(/\$\$\$\$\$\$([\s\S]*?)\$\$\$\$\$\$/g, (_match, tex: string) => {
    return `\\[${tex.trim()}\\]`;
  });
  converted = converted.replace(/\$\$\$([\s\S]*?)\$\$\$/g, (_match, tex: string) => {
    return `\\(${tex.trim()}\\)`;
  });
  return converted;
}

function absolutizeImages($: cheerio.CheerioAPI, root: cheerio.Cheerio<any>) {
  root.find('img').each((_idx, el) => {
    const src = $(el).attr('src');
    if (src && src.startsWith('/')) {
      $(el).attr('src', `https://codeforces.com${src}`);
    } else if (src && src.startsWith('//')) {
      $(el).attr('src', `https:${src}`);
    }
  });
}

function extractPreText($: cheerio.CheerioAPI, preEl: cheerio.Cheerio<any>): string {
  const exampleLines = preEl.find('.test-example-line');
  if (exampleLines.length > 0) {
    const lines: string[] = [];
    exampleLines.each((_idx, lineEl) => {
      lines.push($(lineEl).text());
    });
    return lines.join('\n').replace(/\r\n/g, '\n').replace(/^\n+/, '').trimEnd();
  }

  const clone = preEl.clone();
  clone.find('br').replaceWith('\n');
  return clone.text().replace(/\r\n/g, '\n').replace(/^\n+/, '').trimEnd();
}

function isCloudflareChallenge(html: string): boolean {
  const lower = html.toLowerCase();
  return (
    lower.includes('just a moment...') ||
    lower.includes('cf-browser-verification') ||
    lower.includes('attention required! | cloudflare') ||
    lower.includes('checking your browser before accessing') ||
    lower.includes('enable javascript and cookies to continue')
  );
}

export interface ProblemMetadata {
  contestId: string;
  index: string;
  problemId: string;
  title: string;
  rating?: number;
  tags?: string[];
}

export interface ProblemSearchResult extends ProblemMetadata {
  cached: boolean;
}

interface CfApiProblem {
  contestId?: number;
  index?: string;
  name?: string;
  rating?: number;
  tags?: string[];
}

let cachedProblemset: {
  fetchedAt: number;
  map: Map<string, ProblemMetadata>;
  list: ProblemMetadata[];
} | null = null;
const PROBLEMSET_CACHE_TTL_MS = 30 * 60 * 1000;

async function ensureProblemsetLoaded(): Promise<typeof cachedProblemset> {
  if (cachedProblemset && Date.now() - cachedProblemset.fetchedAt <= PROBLEMSET_CACHE_TTL_MS) {
    return cachedProblemset;
  }

  const { data } = await axios.get<{
    status: string;
    result?: { problems?: CfApiProblem[] };
  }>('https://codeforces.com/api/problemset.problems', { timeout: 6000 });

  if (data.status === 'OK' && Array.isArray(data.result?.problems)) {
    const map = new Map<string, ProblemMetadata>();
    const list: ProblemMetadata[] = [];
    for (const p of data.result.problems) {
      if (p.contestId && p.index && p.name) {
        const contestId = String(p.contestId);
        const idx = p.index.toUpperCase();
        const item: ProblemMetadata = {
          contestId,
          index: idx,
          problemId: `${contestId}${idx}`,
          title: `${idx}. ${p.name}`,
          rating: p.rating,
          tags: p.tags,
        };
        map.set(`${contestId}:${idx}`, item);
        list.push(item);
      }
    }
    cachedProblemset = { fetchedAt: Date.now(), map, list };
  }

  return cachedProblemset;
}

/**
 * Searches Codeforces' official unblocked problemset API by ID or title.
 */
export async function searchCodeforcesProblems(
  query: string,
  cachedIds: Set<string>,
  limit = 8
): Promise<ProblemSearchResult[]> {
  const q = query.trim();
  if (!q) return [];

  const qUpper = q.toUpperCase().replace(/[\s/_-]+/g, '');
  const qLower = q.toLowerCase();

  try {
    const store = await ensureProblemsetLoaded();
    if (!store) return [];

    const scored: { item: ProblemMetadata; score: number; cached: boolean }[] = [];
    for (const item of store.list) {
      const idUpper = item.problemId.toUpperCase();
      const titleLower = item.title.toLowerCase();
      const isCached = cachedIds.has(idUpper);

      let score = 0;
      if (idUpper === qUpper) score = 1000;
      else if (idUpper.startsWith(qUpper)) score = 600;
      else if (item.contestId === qUpper) score = 450;
      else if (titleLower.includes(qLower)) score = 200;
      else continue;

      if (isCached) score += 150;
      scored.push({ item, score, cached: isCached });
    }

    scored.sort((a, b) => b.score - a.score || Number(b.item.contestId) - Number(a.item.contestId));
    return scored.slice(0, limit).map(({ item, cached }) => ({ ...item, cached }));
  } catch {
    return [];
  }
}

/**
 * Fetches official problem metadata (title, rating, tags) from Codeforces' JSON API,
 * which is not blocked by Cloudflare HTML protection.
 */
export async function fetchProblemMetadataFromApi(
  contestId: string,
  index: string
): Promise<ProblemMetadata | null> {
  const idx = index.toUpperCase();
  const key = `${contestId}:${idx}`;

  try {
    const store = await ensureProblemsetLoaded();
    const fromCache = store?.map.get(key);
    if (fromCache) return fromCache;

    // Fallback for very recent or gym contests not yet in problemset.problems
    const { data } = await axios.get<{
      status: string;
      result?: { problems?: CfApiProblem[] };
    }>(`https://codeforces.com/api/contest.standings?contestId=${encodeURIComponent(contestId)}`, {
      timeout: 6000,
    });

    if (data.status === 'OK' && Array.isArray(data.result?.problems)) {
      const matched = data.result.problems.find((p) => p.index?.toUpperCase() === idx);
      if (matched?.name) {
        return {
          contestId,
          index: idx,
          problemId: `${contestId}${idx}`,
          title: `${idx}. ${matched.name}`,
          rating: matched.rating,
          tags: matched.tags,
        };
      }
    }
  } catch {
    // Non-fatal: official API may be temporarily unavailable
  }

  return null;
}

function restoreMathJaxToLatex($: cheerio.CheerioAPI, root: cheerio.Cheerio<any>) {
  // MathJax v2: replace <script type="math/tex">...</script> with \(...\) or \[...\]
  root.find('script[type^="math/tex"]').each((_idx, el) => {
    const script = $(el);
    const typeAttr = script.attr('type') || '';
    const tex = script.html() || script.text() || '';
    const isDisplay = typeAttr.includes('mode=display');
    script.replaceWith(isDisplay ? `\\[${tex.trim()}\\]` : `\\(${tex.trim()}\\)`);
  });

  // Remove MathJax v2 rendered preview/visual/assistive wrappers that duplicate text
  root
    .find(
      '.MathJax, .MathJax_Display, .MathJax_Preview, .MathJax_CHTML, .MJX_Assistive_MathML, .MathJax_SVG, .MathJax_SVG_Display, nobr > .math'
    )
    .remove();

  // MathJax v3: replace <mjx-container> using its assistive TeX annotation if present
  root.find('mjx-container').each((_idx, el) => {
    const container = $(el);
    const tex = container.find('annotation[encoding="application/x-tex"]').first().text();
    if (tex) {
      const isDisplay = container.attr('display') === 'true';
      container.replaceWith(isDisplay ? `\\[${tex.trim()}\\]` : `\\(${tex.trim()}\\)`);
    }
  });
  root.find('mjx-assistive-mml').remove();
}

function sanitizeDomTree($: cheerio.CheerioAPI, root: cheerio.Cheerio<any>) {
  root.find('script, iframe, object, embed, style, link, meta, form').remove();
  root.find('*').each((_idx, el) => {
    const attribs = (el as unknown as { attribs?: Record<string, string> }).attribs;
    if (!attribs) return;
    for (const attr of Object.keys(attribs)) {
      const lower = attr.toLowerCase();
      const val = (attribs[attr] || '').trim().toLowerCase();
      if (lower.startsWith('on') || val.startsWith('javascript:') || val.startsWith('data:text/html')) {
        $(el).removeAttr(attr);
      }
    }
  });
}

export function sanitizeProblemHtml(html: string): string {
  if (!html) return '';
  const $ = cheerio.load(`<div id="__cf_root">${html}</div>`);
  const root = $('#__cf_root');
  sanitizeDomTree($, root);
  return root.html() || '';
}

export function parseCodeforcesHtml(
  html: string,
  target: Partial<ParsedTarget> = {},
  source: ProblemData['source'] = 'manual'
): ProblemData | null {
  if (!html) return null;

  const $ = cheerio.load(html);
  const statementRoot = $('.problem-statement').first();
  if (statementRoot.length === 0) {
    return null;
  }

  restoreMathJaxToLatex($, statementRoot);
  sanitizeDomTree($, statementRoot);
  absolutizeImages($, statementRoot);

  const header = statementRoot.find('.header').first();
  const problemId =
    target.problemId ||
    (target.contestId && target.index ? `${target.contestId}${target.index}` : 'MANUAL');
  const title =
    header.find('.title').text().trim() ||
    (target.index ? `${target.index}. Problem ${problemId}` : 'Problem');

  const timeLimitRaw = header.find('.time-limit').clone();
  timeLimitRaw.find('.property-title').remove();
  const timeLimit = timeLimitRaw.text().trim() || '1 second';

  const memoryLimitRaw = header.find('.memory-limit').clone();
  memoryLimitRaw.find('.property-title').remove();
  const memoryLimit = memoryLimitRaw.text().trim() || '256 megabytes';

  const bodyParts: string[] = [];
  statementRoot.children().each((_idx, el) => {
    const node = $(el);
    if (
      node.hasClass('header') ||
      node.hasClass('input-specification') ||
      node.hasClass('output-specification') ||
      node.hasClass('sample-tests') ||
      node.hasClass('note')
    ) {
      return;
    }
    const partHtml = node.html();
    if (partHtml) {
      bodyParts.push(partHtml);
    }
  });

  const inputSpecEl = statementRoot.find('.input-specification').first().clone();
  inputSpecEl.find('.section-title').remove();
  const inputSpecHtml = convertCodeforcesMath(inputSpecEl.html() || '');

  const outputSpecEl = statementRoot.find('.output-specification').first().clone();
  outputSpecEl.find('.section-title').remove();
  const outputSpecHtml = convertCodeforcesMath(outputSpecEl.html() || '');

  const noteEl = statementRoot.find('.note').first().clone();
  noteEl.find('.section-title').remove();
  const noteHtml = convertCodeforcesMath(noteEl.html() || '');

  const sampleTests: TestCase[] = [];
  const sampleTestContainer = statementRoot.find('.sample-test').first();
  const inputs = sampleTestContainer.find('.input pre');
  const outputs = sampleTestContainer.find('.output pre');

  const count = Math.max(inputs.length, outputs.length);
  for (let i = 0; i < count; i++) {
    const inputStr = inputs.eq(i).length ? extractPreText($, inputs.eq(i)) : '';
    const outputStr = outputs.eq(i).length ? extractPreText($, outputs.eq(i)) : '';
    sampleTests.push({
      id: `sample-${i + 1}`,
      name: `Sample ${i + 1}`,
      input: inputStr,
      expectedOutput: outputStr,
      isSample: true,
    });
  }

  return {
    contestId: target.contestId,
    index: target.index,
    problemId,
    url: target.url,
    title,
    timeLimit,
    memoryLimit,
    statementHtml: convertCodeforcesMath(bodyParts.join('\n')),
    inputSpecHtml: inputSpecHtml || undefined,
    outputSpecHtml: outputSpecHtml || undefined,
    noteHtml: noteHtml || undefined,
    sampleTests,
    source,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function linesToParagraphHtml(lines: string[]): string {
  const cleaned = lines.join('\n').trim();
  if (!cleaned) return '';
  return convertCodeforcesMath(
    cleaned
      .split(/\n{2,}/)
      .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br/>')}</p>`)
      .join('\n')
  );
}

/**
 * Parses visible text copied straight from a Codeforces problem page (Cmd+A, Cmd+C)
 * into structured statement sections and sample test cases.
 */
export function parseCodeforcesPlainText(
  rawText: string,
  target: Partial<ParsedTarget> = {},
  fallbackTitle?: string
): ProblemData | null {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized || normalized.length < 15) return null;

  const lines = normalized.split('\n');

  // Locate "time limit per test" as our strongest anchor for the problem header
  const timeIdx = lines.findIndex((l) => /^time limit per test$/i.test(l.trim()) || /^time limit per test:/i.test(l.trim()));

  let title = fallbackTitle?.trim() || '';
  let timeLimit = '1 second';
  let memoryLimit = '256 megabytes';
  let bodyStartIdx = 0;

  if (timeIdx !== -1) {
    // Look just above timeIdx for the problem title (e.g. "A. Cover in Water")
    for (let i = timeIdx - 1; i >= Math.max(0, timeIdx - 4); i--) {
      const candidate = lines[i].trim();
      if (candidate && !/^(PROBLEMS|SUBMIT|STATUS|STANDINGS|CUSTOM TEST|HACKS)$/i.test(candidate)) {
        title = candidate;
        break;
      }
    }

    const timeLine = lines[timeIdx].trim();
    if (/^time limit per test:\s*(.+)/i.test(timeLine)) {
      timeLimit = timeLine.replace(/^time limit per test:\s*/i, '').trim() || timeLimit;
    } else if (lines[timeIdx + 1]?.trim()) {
      timeLimit = lines[timeIdx + 1].trim();
    }

    let cursor = timeIdx + 1;
    while (cursor < Math.min(lines.length, timeIdx + 12)) {
      const trimmed = lines[cursor].trim();
      if (/^memory limit per test$/i.test(trimmed) && lines[cursor + 1]?.trim()) {
        memoryLimit = lines[cursor + 1].trim();
        cursor += 2;
        continue;
      }
      if (/^memory limit per test:\s*(.+)/i.test(trimmed)) {
        memoryLimit = trimmed.replace(/^memory limit per test:\s*/i, '').trim() || memoryLimit;
        cursor += 1;
        continue;
      }
      if (/^(input|output)$/i.test(trimmed) && /^(standard input|standard output|stdin|stdout)$/i.test((lines[cursor + 1] || '').trim())) {
        cursor += 2;
        continue;
      }
      if (
        trimmed === timeLimit ||
        /^(standard input|standard output)$/i.test(trimmed)
      ) {
        cursor += 1;
        continue;
      }
      if (trimmed) break;
      cursor += 1;
    }
    bodyStartIdx = cursor;
  } else {
    // No CF header anchor: use first non-empty line if it looks like "A. Title"
    const firstNonEmptyIdx = lines.findIndex((l) => l.trim().length > 0);
    if (firstNonEmptyIdx !== -1 && /^[A-Z][0-9]?\.\s+\S+/.test(lines[firstNonEmptyIdx].trim())) {
      title = lines[firstNonEmptyIdx].trim();
      bodyStartIdx = firstNonEmptyIdx + 1;
    }
  }

  // Stop at Codeforces footer noise if user did Cmd+A on the full page
  const footerMarkers = [
    /^Codeforces \(c\) Copyright/i,
    /^The only programming contests Web 2\.0 platform/i,
    /^Contest materials$/i,
    /^Problem tags$/i,
    /^Virtual participation$/i,
    /^Submit\?$/i,
  ];
  let endIdx = lines.length;
  for (let i = bodyStartIdx; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (footerMarkers.some((rx) => rx.test(trimmed))) {
      endIdx = i;
      break;
    }
  }

  const contentLines = lines.slice(bodyStartIdx, endIdx);

  type Section = 'statement' | 'input' | 'output' | 'examples' | 'note';
  let currentSection: Section = 'statement';
  const sections: Record<Section, string[]> = {
    statement: [],
    input: [],
    output: [],
    examples: [],
    note: [],
  };

  for (const line of contentLines) {
    const trimmed = line.trim();
    if (trimmed === 'Input' && currentSection === 'statement') {
      currentSection = 'input';
      continue;
    }
    if (trimmed === 'Output' && (currentSection === 'input' || currentSection === 'statement')) {
      currentSection = 'output';
      continue;
    }
    if (/^Examples?$/i.test(trimmed) && currentSection !== 'examples') {
      currentSection = 'examples';
      continue;
    }
    if (trimmed === 'Note' && (currentSection === 'examples' || currentSection === 'output')) {
      currentSection = 'note';
      continue;
    }
    sections[currentSection].push(line);
  }

  // Parse examples block ("Input", optional "Copy", lines..., "Output", optional "Copy", lines...)
  const sampleTests: TestCase[] = [];
  let mode: 'none' | 'in' | 'out' = 'none';
  let curIn: string[] = [];
  let curOut: string[] = [];

  const flushSample = () => {
    const inputVal = curIn.join('\n').replace(/^\n+/, '').trimEnd();
    const outputVal = curOut.join('\n').replace(/^\n+/, '').trimEnd();
    if (inputVal || outputVal) {
      const idx = sampleTests.length + 1;
      sampleTests.push({
        id: `sample-${idx}`,
        name: `Sample ${idx}`,
        input: inputVal,
        expectedOutput: outputVal,
        isSample: true,
      });
    }
    curIn = [];
    curOut = [];
  };

  for (const line of sections.examples) {
    const trimmed = line.trim();
    if (/^Input$/i.test(trimmed)) {
      if (mode === 'out' || curIn.length > 0) {
        flushSample();
      }
      mode = 'in';
      continue;
    }
    if (/^Output$/i.test(trimmed)) {
      mode = 'out';
      continue;
    }
    if (/^Copy$/i.test(trimmed)) {
      continue;
    }
    if (mode === 'in') curIn.push(line);
    else if (mode === 'out') curOut.push(line);
  }
  if (mode !== 'none') {
    flushSample();
  }

  const problemId =
    target.problemId ||
    (target.contestId && target.index ? `${target.contestId}${target.index}` : 'MANUAL');

  return {
    contestId: target.contestId,
    index: target.index,
    problemId,
    url: target.url,
    title: title || (target.index ? `${target.index}. Problem ${problemId}` : 'Imported Problem'),
    timeLimit,
    memoryLimit,
    statementHtml: linesToParagraphHtml(sections.statement) || '<p><em>No problem statement provided.</em></p>',
    inputSpecHtml: linesToParagraphHtml(sections.input) || undefined,
    outputSpecHtml: linesToParagraphHtml(sections.output) || undefined,
    noteHtml: linesToParagraphHtml(sections.note) || undefined,
    sampleTests,
    source: 'manual',
  };
}

async function fetchHtmlFromUrl(url: string): Promise<string | null> {
  const response = await axios.get<string>(url, {
    timeout: 10000,
    responseType: 'text',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: 'https://codeforces.com/',
      'Cache-Control': 'no-cache',
    },
    validateStatus: (status) => status < 500,
  });

  if (response.status === 403 || response.status === 429 || response.status >= 400) {
    return null;
  }

  const html = response.data;
  if (!html || isCloudflareChallenge(html)) {
    return null;
  }
  return html;
}

export async function fetchCodeforcesProblem(rawInput: string): Promise<ProblemData> {
  const target = parseCodeforcesTarget(rawInput);
  if (!target) {
    throw new Error(
      'Invalid Codeforces problem URL or ID. Try formats like "1900A", "1900/A", or a full Codeforces problem URL.'
    );
  }

  // 1. Check shared persistent server cache first (0ms, avoids Cloudflare completely)
  const cached = problemCache.get(target.problemId);
  if (cached) {
    return { ...cached, source: 'cache' };
  }

  // 2. Try primary URL and alternate URL pattern (contest vs problemset)
  const candidateUrls = [target.url];
  if (!target.isGym) {
    const altUrl = target.url.includes('/problemset/')
      ? `https://codeforces.com/contest/${target.contestId}/problem/${target.index}`
      : `https://codeforces.com/problemset/problem/${target.contestId}/${target.index}`;
    if (!candidateUrls.includes(altUrl)) {
      candidateUrls.push(altUrl);
    }
  }

  for (const url of candidateUrls) {
    try {
      const html = await fetchHtmlFromUrl(url);
      if (!html) continue;

      const parsed = parseCodeforcesHtml(html, target, 'codeforces');
      if (!parsed) continue;

      const meta = await fetchProblemMetadataFromApi(target.contestId, target.index);
      if (meta) {
        parsed.rating = meta.rating;
        parsed.tags = meta.tags;
      }

      problemCache.set(parsed);
      return parsed;
    } catch (err) {
      const axiosErr = err as AxiosError;
      if (axiosErr.code === 'ECONNABORTED') {
        continue;
      }
    }
  }

  throw new CloudflareBlockedError(
    `Codeforces blocked automated access for ${target.problemId} (HTTP 403).`,
    target,
    403
  );
}
