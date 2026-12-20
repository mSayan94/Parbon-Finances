import type { NextConfig } from 'next';

// Static export: the database enforces every rule (RLS + SECURITY DEFINER functions), so no Next server is needed.
// Set NEXT_PUBLIC_BASE_PATH when serving from a sub-path (e.g. GitHub Pages project site); relative everywhere else.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  basePath,
  images: { unoptimized: true },
  reactStrictMode: true,

  allowedDevOrigins: [
  "*.trycloudflare.com",
  "*.devtunnels.ms",
],
};

export default config;
