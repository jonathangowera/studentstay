import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Document uploads go through a server action. The app allows files up to 4 MB (Vercel accepts about 4.5 MB per
    // request); 5 MB leaves room for the form's own bytes. The default is 1 MB.
    serverActions: { bodySizeLimit: "5mb" },
  },
};

export default nextConfig;
