import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  reactStrictMode: false,
  transpilePackages: ['@excalidraw/excalidraw'],
  serverExternalPackages: ['katex'],
};

export default nextConfig;
