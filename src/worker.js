import { handleApiRequest, refreshSatelliteCatalogKV } from "../shared/api-router.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, {
        platform: "Cloudflare Workers + Git Integration",
        env,
        ctx
      });
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(refreshSatelliteCatalogKV(env));
  }
};
