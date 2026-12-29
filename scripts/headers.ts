// Browser security rules for the pages and files. Used by the Vercel build and by "npm run dev".
export const pages: Record<string, string> = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.razorpay.com; font-src 'self' data:; connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};
/** The STEP reader builds code as it runs, so its folder gets its own sealed rules. */
export const step = { ...pages, "Content-Security-Policy": "default-src 'none'; script-src 'self' 'unsafe-eval'" };
export const forever = { "Cache-Control": "public, max-age=31536000, immutable" };
