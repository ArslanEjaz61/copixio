/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig = {
  poweredByHeader: false,
  // GramJS and mongoose run as plain Node modules on the server (not bundled)
  serverExternalPackages: ["telegram", "mongoose", "ioredis", "ccxt"],
  // 6 Dec (owner/Raid): affiliate links look like copixio.com/@handle
  async rewrites() {
    return [{ source: "/@:handle", destination: "/a/:handle" }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
