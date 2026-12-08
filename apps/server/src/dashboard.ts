import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";

export function registerDashboard(
  app: FastifyInstance,
  directory: string,
): void {
  app.get("/", (_request, reply) => {
    try {
      const html = readFileSync(join(directory, "index.html"), "utf8");
      return reply
        .header(
          "Content-Security-Policy",
          "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        .type("text/html")
        .send(html);
    } catch {
      return reply
        .code(404)
        .type("text/plain")
        .send("Dashboard build unavailable. Run pnpm build.");
    }
  });
  app.get<{ Params: { asset: string } }>(
    "/assets/:asset",
    ({ params }, reply) => {
      const { asset } = params;
      if (!/^[a-z\d_-]+\.(?:js|css)$/iu.test(asset))
        return reply.code(404).send();
      try {
        const bytes = readFileSync(join(directory, "assets", asset));
        return reply
          .type(asset.endsWith(".css") ? "text/css" : "text/javascript")
          .send(bytes);
      } catch {
        return reply.code(404).send();
      }
    },
  );
}
