import fs from 'fs';
import path from 'path';
import { ProblemData } from '../types';

export interface CachedProblemSummary {
  problemId: string;
  contestId?: string;
  index?: string;
  title: string;
  rating?: number;
  tags?: string[];
  sampleCount: number;
  updatedAt: number;
}

interface StoredCacheEntry {
  problem: ProblemData;
  updatedAt: number;
}

const DEFAULT_CACHE_DIR = path.resolve(process.cwd(), 'data/problem-cache');

function getCacheDir(): string {
  return process.env.PROBLEM_CACHE_DIR?.trim() || DEFAULT_CACHE_DIR;
}

function normalizeCacheKey(problemId: string): string {
  return problemId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

class ProblemCacheService {
  private memory = new Map<string, StoredCacheEntry>();
  private initialized = false;

  private ensureInitialized() {
    if (this.initialized) return;
    this.initialized = true;

    const dir = getCacheDir();
    try {
      fs.mkdirSync(dir, { recursive: true });
      const files = fs.readdirSync(dir);
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        try {
          const raw = fs.readFileSync(path.join(dir, file), 'utf8');
          const parsed = JSON.parse(raw) as StoredCacheEntry;
          if (parsed?.problem?.problemId) {
            const key = normalizeCacheKey(parsed.problem.problemId);
            if (key) {
              this.memory.set(key, parsed);
            }
          }
        } catch {
          // Ignore corrupt cache files
        }
      }
    } catch {
      // Non-fatal if disk cache directory cannot be read/created
    }
  }

  get(problemId: string): ProblemData | null {
    this.ensureInitialized();
    const key = normalizeCacheKey(problemId);
    if (!key || key === 'MANUAL') return null;
    const entry = this.memory.get(key);
    return entry ? { ...entry.problem } : null;
  }

  has(problemId: string): boolean {
    this.ensureInitialized();
    const key = normalizeCacheKey(problemId);
    return Boolean(key && key !== 'MANUAL' && this.memory.has(key));
  }

  set(problem: ProblemData): void {
    this.ensureInitialized();
    const key = normalizeCacheKey(problem.problemId || '');
    if (!key || key === 'MANUAL') return;

    // Only cache real problems with either statement content or sample cases
    const hasContent =
      Boolean(problem.statementHtml && problem.statementHtml.trim().length > 20) ||
      (Array.isArray(problem.sampleTests) && problem.sampleTests.length > 0);
    if (!hasContent) return;

    const entry: StoredCacheEntry = {
      problem: {
        ...problem,
        problemId: key,
      },
      updatedAt: Date.now(),
    };

    this.memory.set(key, entry);

    const dir = getCacheDir();
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${key}.json`), JSON.stringify(entry), 'utf8');
    } catch {
      // Ignore disk write failure; memory cache still works
    }
  }

  listSummaries(limit = 30): CachedProblemSummary[] {
    this.ensureInitialized();
    return Array.from(this.memory.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit)
      .map(({ problem, updatedAt }) => ({
        problemId: problem.problemId,
        contestId: problem.contestId,
        index: problem.index,
        title: problem.title,
        rating: problem.rating,
        tags: problem.tags,
        sampleCount: problem.sampleTests?.length || 0,
        updatedAt,
      }));
  }

  getCachedIdSet(): Set<string> {
    this.ensureInitialized();
    return new Set(this.memory.keys());
  }
}

export const problemCache = new ProblemCacheService();
