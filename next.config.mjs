/** @type {import('next').NextConfig} */
const nextConfig = {
  // A second dev server (e.g. the sample petition) can build into its own
  // folder (NEXT_DIST_DIR=.next-sample) instead of overwriting .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    // Optional headless browser used to print ranking pages; never bundled.
    serverComponentsExternalPackages: ["playwright-core", "pdfjs-dist", "@resvg/resvg-js"],
    // Chart fonts are read from disk at export time.
    outputFileTracingIncludes: { "/api/**/*": ["./assets/fonts/**"] },
  },
  async headers() {
    const securityHeaders = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-DNS-Prefetch-Control", value: "off" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
      {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      },
    ];

    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
