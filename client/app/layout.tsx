import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import 'katex/dist/katex.min.css';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
});

export const metadata: Metadata = {
  title: 'CFCollab — Real-Time Collaborative Codeforces Workspace',
  description:
    'Solve Codeforces problems together in real time with synced Monaco editor, Excalidraw whiteboard, WebRTC voice chat, and test runner with diff viewer.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`dark ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body className="bg-slate-50 text-slate-900 dark:bg-[#0d1015] dark:text-zinc-100 font-sans antialiased transition-colors duration-200">
        {children}
      </body>
    </html>
  );
}
