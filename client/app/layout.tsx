import type { Metadata } from 'next';
import { Inter, JetBrains_Mono, Newsreader } from 'next/font/google';
import 'katex/dist/katex.min.css';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
});

const newsreader = Newsreader({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-serif',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
});

export const metadata: Metadata = {
  title: 'CFCollab — Real-Time Collaborative Codeforces Workspace',
  description:
    'Collaborative Codeforces rooms with real-time editing, shared whiteboard, and live test execution.',
  other: {
    'cfcollab-app': '1',
  },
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
      className={`${inter.variable} ${newsreader.variable} ${jetbrainsMono.variable}`}
    >
      <body className="bg-white text-slate-900 dark:bg-[#0c1016] dark:text-zinc-100 font-sans antialiased transition-colors duration-200">
        {children}
      </body>
    </html>
  );
}
