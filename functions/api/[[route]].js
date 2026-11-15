import { handleApiRequest } from "../../shared/api-router.js";

export async function onRequest(context) {
  return handleApiRequest(context.request, {
    platform: "Cloudflare Pages Functions + Git Integration",
    env: context.env,
    ctx: context
  });
}
