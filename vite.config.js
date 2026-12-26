import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Content Security Policy, injected per environment:
//  - production (file:// dist build): strict — scripts only from 'self'
//    (Vite emits no inline scripts) plus blob: for the AudioWorklet taps.
//  - dev (http://localhost:5173): adds 'unsafe-inline' to script-src because
//    @vitejs/plugin-react injects an inline react-refresh preamble. Dev-only
//    relaxation, documented here and in the security audit.
// img/media/connect allow the loopback media server (http://127.0.0.1:*)
// used by mediaUrl(); object/frame are fully denied.
const CSP_TAIL =
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: http://127.0.0.1:*; " +
  "media-src 'self' blob: http://127.0.0.1:*; " +
  "connect-src 'self' http://127.0.0.1:* http://localhost:5173 ws://localhost:5173; " +
  "font-src 'self' data:; worker-src 'self' blob:; " +
  "object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"

const CSP_MARKER =
  '<!-- Content-Security-Policy meta is injected by vite.config.js\n         (different policy for dev vs production build). -->'

const cspPlugin = {
  name: 'faithpresenter-csp',
  transformIndexHtml(html, ctx) {
    const scriptSrc = ctx.server
      ? "script-src 'self' 'unsafe-inline' blob:; "
      : "script-src 'self' blob:; "
    const csp = `default-src 'self'; ${scriptSrc}${CSP_TAIL}`
    return html.replace(
      CSP_MARKER,
      `<meta http-equiv="Content-Security-Policy" content="${csp}" />`
    )
  },
}

// https://vite.dev/config/
export default defineConfig({
  base: "./",
  plugins: [react(), cspPlugin],
})
