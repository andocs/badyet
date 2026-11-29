import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";
const supabase = "https://*.supabase.co";

// What a page may load and who may show it. Inline scripts stay allowed because Next.js and the theme script need them; scripts from
// any other address are blocked, no other site can frame the app, and forms only go here or to the Google sign-in.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabase}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabase}${dev ? " ws:" : ""}`,
  `form-action 'self' ${supabase} https://accounts.google.com`,
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

// Every page is per-user (your accounts, budget and forecast), so there is nothing to prerender in full. Instead:
//  - app/(v13)/loading.tsx gives every page an instant skeleton while its data loads, and
//  - the nav links prefetch their whole page (prefetch on <Link>), and staleTimes keeps a prefetched or visited page in the browser
//    for a minute, so a tab change shows its real content at once instead of waiting on the server.
// Anything you change (a server action that calls revalidatePath) clears that cache, so you never see stale figures after an edit.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
  experimental: {
    staleTimes: { dynamic: 60, static: 180 },
  },
};

export default nextConfig;
