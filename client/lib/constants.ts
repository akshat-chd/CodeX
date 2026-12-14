import { Language } from '@/types/room';

const USE_SAME_ORIGIN = process.env.NEXT_PUBLIC_SAME_ORIGIN === 'true';

export const API_URL = USE_SAME_ORIGIN
  ? ''
  : process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export function getSocketUrl(): string {
  if (USE_SAME_ORIGIN) {
    return typeof window !== 'undefined' ? window.location.origin : '';
  }
  return process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000';
}

export function getYjsWsUrl(): string {
  if (USE_SAME_ORIGIN) {
    if (typeof window === 'undefined') return '/yjs';
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/yjs`;
  }
  return process.env.NEXT_PUBLIC_YJS_WS_URL || 'ws://localhost:4000/yjs';
}

export function getPublicApiOrigin(): string {
  if (API_URL) return API_URL;
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export const LANGUAGE_OPTIONS: { value: Language; label: string; monacoLang: string }[] = [
  { value: 'cpp', label: 'C++ (GCC 17/20)', monacoLang: 'cpp' },
  { value: 'python', label: 'Python 3', monacoLang: 'python' },
  { value: 'java', label: 'Java', monacoLang: 'java' },
];

export const STARTER_TEMPLATES: Record<Language, string> = {
  cpp: `#include <bits/stdc++.h>
using namespace std;

void solve() {
    // Write your solution here
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t = 1;
    cin >> t;
    while (t--) {
        solve();
    }
    return 0;
}
`,
  python: `import sys

input = sys.stdin.readline


def solve():
    # Write your solution here
    pass


def main():
    t = int(input())
    for _ in range(t):
        solve()


if __name__ == "__main__":
    main()
`,
  java: `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        StringTokenizer st;
        String line = br.readLine();
        if (line == null) return;
        int t = Integer.parseInt(line.trim());
        while (t-- > 0) {
            // Write your solution here
        }
    }
}
`,
};

export const USER_COLORS = [
  '#10b981', // emerald
  '#38bdf8', // sky
  '#f59e0b', // amber
  '#a78bfa', // violet
  '#fb7185', // rose
  '#2dd4bf', // teal
  '#f97316', // orange
  '#e879f9', // fuchsia
];

export function generateRoomId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < 8; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

const STORAGE_NAME_KEY = 'cfcollab_display_name';
const STORAGE_ID_KEY = 'cfcollab_user_id';
const STORAGE_COLOR_KEY = 'cfcollab_user_color';

export function getStoredDisplayName(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem(STORAGE_NAME_KEY) || '';
}

export function saveDisplayName(name: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_NAME_KEY, name.trim());
}

export function getOrCreateUserProfile(): { userId: string; name: string; color: string } {
  if (typeof window === 'undefined') {
    return { userId: 'ssr', name: 'Guest', color: USER_COLORS[0] };
  }

  let userId = localStorage.getItem(STORAGE_ID_KEY);
  if (!userId) {
    userId = `user_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(STORAGE_ID_KEY, userId);
  }

  let color = localStorage.getItem(STORAGE_COLOR_KEY);
  if (!color) {
    color = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
    localStorage.setItem(STORAGE_COLOR_KEY, color);
  }

  const name = localStorage.getItem(STORAGE_NAME_KEY) || `Coder-${userId.slice(-4)}`;
  return { userId, name, color };
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand on HTTP or restricted contexts
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
