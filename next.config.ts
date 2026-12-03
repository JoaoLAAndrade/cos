import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  // The development badge sits on top of the phone navigation bar.
  devIndicators: false,
  // Files a portal visitor sends (up to 4 MB, PORTAL_MAX_BYTES) plus the form
  // around them. The host cuts any request above 4.5 MB anyway.
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withNextIntl(nextConfig);
