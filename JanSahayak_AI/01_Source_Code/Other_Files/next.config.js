/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    instrumentationHook: true,
    serverComponentsExternalPackages: ['exceljs-hardened'],
    outputFileTracingIncludes: {
      '/api/admin/extensions/**': ['./data/policy_updates/**/*'],
    },
  },
};

module.exports = nextConfig;
