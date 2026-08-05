import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],

  // The Emergent preview URL proxies traffic to :3000 with a Host header
  // like `<uuid>.cluster-XX.preview.emergentcf.cloud`, which Vite's
  // preview server rejects by default (host-mismatch protection). We
  // allow any host here because the outer preview URL is already gated
  // by Cloudflare + Emergent auth, and the Vite preview only ever
  // serves static assets from dist/ — there's no dev API to attack.
  preview: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
    allowedHosts: true,
  },

  // Also relax the dev server (if `npm run dev` is used inside the pod).
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
    allowedHosts: true,
  },
});
