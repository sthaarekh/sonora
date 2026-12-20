export default {
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: [
    "@node-rs/argon2",
    "@prisma/client",
    "@prisma/adapter-pg",
    "@aws-sdk/client-s3",
  ],
  async headers() {
    return [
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
