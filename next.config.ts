import type { NextConfig } from "next";
import { photoRemotePattern } from "./src/lib/photos/url";

// Property photos: next/image may load only the public listing-photos bucket on this project's own Supabase host,
// with no query string. Built from NEXT_PUBLIC_SUPABASE_URL at build time; no key is read. Without the URL, no remote
// image is allowed at all.
const photos = photoRemotePattern(process.env.NEXT_PUBLIC_SUPABASE_URL);

const nextConfig: NextConfig = {
  images: {
    remotePatterns: photos ? [photos] : [],
  },
  experimental: {
    // Document and photo uploads go through a server action. The app allows files up to 4 MB (Vercel accepts about
    // 4.5 MB per request); 5 MB leaves room for the form's own bytes. The default is 1 MB.
    serverActions: { bodySizeLimit: "5mb" },
  },
};

export default nextConfig;
