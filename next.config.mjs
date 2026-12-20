export default {
  outputFileTracingIncludes: {
    "/api/**/*": [
      "./lib/media.ts",
      "./lib/youtube.ts",
      "./scripts/sandbox*",
      "./scripts/download_video.py",
    ],
  },
  outputFileTracingExcludes: {
    "/api/**/*": [
      "./node_modules/ffmpeg-static/**",
      "./node_modules/@ffprobe-installer/**",
    ],
  },
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: [
    "@node-rs/argon2",
    "@vercel/sandbox",
    "@prisma/client",
    "@prisma/adapter-pg",
    "@aws-sdk/client-s3",
  ],
  async headers() {
    return [
      ...["/api/:path*", "/library", "/offline.html"].map((source) => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, nosnippet" }],
      })),
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
  async rewrites() {
    const server = process.env.API_ORIGIN;
    return {
      beforeFiles: server
        ? [{ source: "/api/:path*", destination: server + "/api/:path*" }]
        : [],
    };
  },
};
