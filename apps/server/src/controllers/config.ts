import { Elysia, t } from "elysia";
import { ConfigRepository } from "../db/ConfigRepository";
import { ConfigService } from "../services/ConfigService";
import { caddyProxyService } from "./services";

// Written as an explicit literal tuple (not THEMES.map(...)) so TypeScript infers a proper
// tuple of distinct TLiteral schemas — mapping over the const array collapses to a generic
// TLiteral<Theme>[] and TypeBox can't derive the union type from that. Keep in sync with
// packages/store/src/schemas/config.ts's THEMES.
const ThemeModel = t.Union([
  t.Literal("catppuccin-mocha"),
  t.Literal("rose-pine"),
  t.Literal("rose-pine-dawn"),
  t.Literal("tokyo-night"),
  t.Literal("tokyo-night-light"),
  t.Literal("kanagawa"),
  t.Literal("kanagawa-lotus"),
  t.Literal("nord"),
  t.Literal("dracula"),
]);

const ConfigModel = t.Object({
  healthCheckTimeoutMs: t.Number(),
  maxParallelFrameLoads: t.Number(),
  proxyDomain: t.Nullable(t.String()),
  proxyPort: t.Number(),
  uiScale: t.Number(),
  theme: ThemeModel,
});

// Every writable scalar setting except `proxySecret`, which only ever changes via the
// dedicated /proxy-secret/regenerate endpoint below, never through a plain PATCH. Bounds here
// mirror packages/store/src/schemas/config.ts's zod schema, so a bad value is rejected as a 422
// at the HTTP boundary instead of reaching @flip/store's own zod validation (which would throw
// an unhandled error and surface as a 500).
const ConfigPatchModel = t.Partial(
  t.Object({
    theme: ThemeModel,
    healthCheckTimeoutMs: t.Integer({ minimum: 1 }),
    maxParallelFrameLoads: t.Integer({ minimum: 1 }),
    uiScale: t.Number({ minimum: 0.5, maximum: 2 }),
  }),
);

const RawFileModel = t.Object({
  content: t.String(),
  updatedAt: t.String(),
});

const ProxySecretRegenerateResultModel = t.Object({
  regenerated: t.Boolean(),
});

const service = new ConfigService(new ConfigRepository());

export const configController = new Elysia({ prefix: "/config" })
  .model({
    Config: ConfigModel,
    ConfigPatch: ConfigPatchModel,
    RawFile: RawFileModel,
    ProxySecretRegenerateResult: ProxySecretRegenerateResultModel,
  })
  // The SPA calls this on every load before it builds any frame src, so it doubles as the
  // place FLIP's own origin is learned for the proxied frames' `frame-ancestors` — and it
  // awaits the resulting Caddy reload so frames never race a CSP that doesn't list them yet.
  .get(
    "/",
    async ({ request }) => {
      await caddyProxyService.learnOrigin(request.headers.get("host"));
      return service.get();
    },
    {
      response: "Config",
      detail: { summary: "Get app configuration", tags: ["config"] },
    },
  )
  .patch("/", ({ body }) => service.update(body), {
    body: "ConfigPatch",
    response: "Config",
    detail: { summary: "Update app configuration", tags: ["config"] },
  })
  .get("/raw", () => service.readRaw(), {
    response: "RawFile",
    detail: { summary: "Get config.yaml's live file text", tags: ["config"] },
  })
  // Rotates the secret every proxied service's subdomain label is derived from, invalidating
  // every currently-proxied service's session at once — the manual counterpart to the
  // disruption an ordinary restart used to cause on every boot.
  .post(
    "/proxy-secret/regenerate",
    async () => {
      await caddyProxyService.regenerateSecret();
      return { regenerated: true };
    },
    {
      response: "ProxySecretRegenerateResult",
      detail: {
        summary: "Rotate the proxy subdomain label secret",
        tags: ["config"],
      },
    },
  );
