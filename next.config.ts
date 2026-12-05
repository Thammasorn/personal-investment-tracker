import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  serverExternalPackages: ['postgres', 'web-push', 'node-cron'],
  experimental: {
    serverActions: { bodySizeLimit: '4mb' },
  },
}

export default nextConfig
