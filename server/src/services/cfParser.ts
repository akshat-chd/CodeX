import axios, { AxiosError } from 'axios';
import * as cheerio from 'cheerio';
import { ProblemData, TestCase } from '../types';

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
  title: string;
  rating?: number;
  tags?: string[];
}

interface CfApiProblem {
  contestId?: number;
  index?: string;
  name?: string;
  rating?: number;
  tags?: string[];
}

let cachedProblemset: { fetchedAt: number; map: Map<string, ProblemMetadata> } | null = null;
const PROBLEMSET_CACHE_TTL_MS = 30 * 60 * 1000;

/**
 * Fetches official problem metadata (title, rating, tags) from Codeforces' JSON API,
 * which is not blocked by Cloudflare HTML protection.
 */
export async function fetchProblemMetadataFromApi(
  contestId: string,
  index: string
): Promise<ProblemMetadata | null> {
  const key = `${contestId}:${index.toUpperCase()}`;

  try {
    if (!cachedProblemset || Date.now() - cachedProblemset.fetchedAt > PROBLEMSET_CACHE_TTL_MS) {
      const { data } = await axios.get<{
        status: string;
        result?: { problems?: CfApiProblem[] };
      }>('https://codeforces.com/api/problemset.problems', { timeout: 6000 });

      if (data.status === 'OK' && Array.isArray(data.result?.problems)) {
        const map = new Map<string, ProblemMetadata>();
        for (const p of data.result.problems) {
          if (p.contestId && p.index && p.name) {
            map.set(`${p.contestId}:${p.index.toUpperCase()}`, {
              title: `${p.index.toUpperCase()}. ${p.name}`,
              rating: p.rating,
              tags: p.tags,
            });
          }
        }
        cachedProblemset = { fetchedAt: Date.now(), map };
      }
    }

    const fromCache = cachedProblemset?.map.get(key);
    if (fromCache) return fromCache;

    // Fallback for very recent or gym contests not yet in problemset.problems
    const { data } = await axios.get<{
      status: string;
      result?: { problems?: CfApiProblem[] };
    }>(`https://codeforces.com/api/contest.standings?contestId=${encodeURIComponent(contestId)}`, {
      timeout: 6000,
    });

    if (data.status === 'OK' && Array.isArray(data.result?.problems)) {
      const matched = data.result.problems.find(
        (p) => p.index?.toUpperCase() === index.toUpperCase()
      );
      if (matched?.name) {
        return {
          title: `${index.toUpperCase()}. ${matched.name}`,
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
  source: 'codeforces' | 'manual' | 'extension' = 'manual'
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

export async function fetchCodeforcesProblem(rawInput: string): Promise<ProblemData> {
  const target = parseCodeforcesTarget(rawInput);
  if (!target) {
    throw new Error(
      'Invalid Codeforces problem URL or ID. Try formats like "1900A", "1900/A", or a full Codeforces problem URL.'
    );
  }

  let html: string;
  try {
    const response = await axios.get<string>(target.url, {
      timeout: 12000,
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

    if (response.status === 403 || response.status === 429) {
      throw new CloudflareBlockedError(
        `Codeforces returned HTTP ${response.status} (Cloudflare protection).`,
        target,
        response.status
      );
    }

    if (response.status >= 400) {
      throw new Error(`Codeforces returned HTTP ${response.status} for ${target.problemId}.`);
    }

    html = response.data;
  } catch (err) {
    if (err instanceof CloudflareBlockedError) {
      throw err;
    }
    const axiosErr = err as AxiosError;
    if (axiosErr.response?.status === 403 || axiosErr.response?.status === 429) {
      throw new CloudflareBlockedError(
        `Codeforces returned HTTP ${axiosErr.response.status} (Cloudflare protection).`,
        target,
        axiosErr.response.status
      );
    }
    throw new Error(
      `Failed to fetch problem from Codeforces: ${axiosErr.message || 'Network error'}`
    );
  }

  if (!html || isCloudflareChallenge(html)) {
    throw new CloudflareBlockedError(
      'Codeforces blocked automated access with a Cloudflare challenge.',
      target,
      403
    );
  }

  const parsed = parseCodeforcesHtml(html, target, 'codeforces');
  if (!parsed) {
    throw new CloudflareBlockedError(
      'Could not locate problem statement in Codeforces response (possible Cloudflare challenge or unavailable problem).',
      target,
      403
    );
  }

  return parsed;
}
