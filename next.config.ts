import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // docker/Dockerfile runs the self-contained server from .next/standalone
  output: 'standalone',
  devIndicators: false,
  serverExternalPackages: ['postgres', 'web-push', 'node-cron'],
  experimental: {
    serverActions: { bodySizeLimit: '4mb' },
  },
}

export default nextConfig
