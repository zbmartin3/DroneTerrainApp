/**
 * Production renderer policy. No wildcard, no unsafe-eval, no unsafe-inline.
 * `terrain:` is the model protocol. Styles are files, so style-src stays 'self'.
 */
export const RENDERER_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob:",
  "connect-src 'self' terrain:",
  "worker-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
].join("; ");
