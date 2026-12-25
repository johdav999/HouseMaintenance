/** @type {import('next').NextConfig} */
const config = {
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "no-referrer" },
        // The authenticated PDF viewer creates a temporary blob URL for the selected file.
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src blob:" },
      ],
    }];
  },
};

export default config;
