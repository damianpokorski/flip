import { cors } from "@elysiajs/cors";
import staticPlugin from "@elysiajs/static";
import { env } from "@flip/env/server";
import { configStore, initDataFiles, servicesStore } from "@flip/store";
import Elysia from "elysia";
import { caddyProxyService, healthCheckService } from "./controllers/services";
import { notifyDataChanged } from "./events";
import { router } from "./router";
import { TICK_MS } from "./services/HealthCheckService";
import { startTelemetry, stopTelemetry } from "./telemetry";

// Extra safety net in front of apps/bootstrap (which already runs this in production/Docker
// before the server starts) — ensures DATA_DIR and its default YAML files exist even when
// running `bun run dev:server` directly against a fresh checkout.
await initDataFiles();

// Watch config.yaml (services/workspaces/settings, all one file) for hand-edits and push them
// out over SSE — @flip/store only reloads its in-memory cache once something is actually
// watching, so this has to run once per process, not per-request.
configStore.watch();
configStore.onChange(async () => {
  notifyDataChanged();
  caddyProxyService.reload(await servicesStore.findAll());
});

// Skipped under e2e (DISABLE_HEALTH_CHECKS, set by apps/web/playwright.config.ts) — health
// checks are live fetches against each service's real URL, which would make screenshot/e2e
// runs depend on real network timing and third-party reachability.
if (!process.env.DISABLE_HEALTH_CHECKS) healthCheckService.start();

// Caddy is the sole entrypoint, so if it dies the app is unreachable while this process keeps
// running — and Docker's restart policy only reacts to an *exit*, never to an unhealthy
// HEALTHCHECK. Exit so the container gets restarted instead of hanging until someone notices.
// Production only: `bun run --hot` re-runs this module in the same process, and the re-spawned
// caddy exits immediately on the admin port the first one still holds.
caddyProxyService.onUnexpectedExit(() => {
  if (env.NODE_ENV !== "production") return;
  console.error(
    "[server] caddy is gone — exiting so the container can restart",
  );
  process.exit(1);
});
await caddyProxyService.start();

startTelemetry({
  health: healthCheckService,
  caddy: caddyProxyService,
  // A few missed ticks' worth of slack — a single slow tick isn't a stall.
  healthTickStaleMs: TICK_MS * 6,
});

const shutdown = async (reason: string, exitCode: number) => {
  console.log(`[server] ${reason}, shutting down`);
  stopTelemetry();
  healthCheckService.stop();
  await caddyProxyService.stop();
  process.exit(exitCode);
};
process.on("SIGTERM", () => shutdown("SIGTERM received", 0));
process.on("SIGINT", () => shutdown("SIGINT received", 0));
// Without these, a stray unhandled rejection/exception anywhere in the process would crash it
// without going through the graceful-shutdown path above — leaving caddy running as an orphan
// subprocess instead of being stopped cleanly. Exit code 1 (unlike the signal handlers' 0)
// since this is an actual failure, not a requested shutdown.
process.on("uncaughtException", (err) => {
  console.error("[server] uncaughtException", err);
  shutdown("uncaughtException", 1);
});
process.on("unhandledRejection", (reason) => {
  console.error("[server] unhandledRejection", reason);
  shutdown("unhandledRejection", 1);
});

let fullstack = new Elysia({});

// Production is same-origin (SPA and API both behind Caddy), so CORS is only attached there
// when CORS_ORIGIN is set explicitly; dev falls back to Vite's origin. CORS_ORIGIN may list
// more than one origin (comma-separated), which @elysiajs/cors accepts as a string array.
const corsOrigin =
  env.CORS_ORIGIN ??
  (env.NODE_ENV === "production" ? undefined : ["http://localhost:5173"]);
fullstack.use(
  corsOrigin ? router.use(cors({ origin: corsOrigin, methods: "*" })) : router,
);

// Conditionally load static assets from a public dir if defined — the production Docker
// image serves the built SvelteKit SPA from here; local dev serves it via `vite dev` instead.
const publicDir = process.env.PUBLIC_DIR;
if (publicDir) {
  console.log(`Serving static assets from ${publicDir}`);
  fullstack = fullstack
    .use(staticPlugin({ assets: publicDir, prefix: "/" }))
    .get("/*", () =>
      Bun.file(`${publicDir}/index.html`),
    ) as unknown as typeof fullstack;
}

// Loopback-only: PORT is never meant to be reached except by the embedded Caddy proxy on the
// same host, which is now the sole entrypoint (see CaddyProxyService). Binding 0.0.0.0 here
// would let a stray container port-publish or LAN request bypass Caddy entirely.
fullstack.listen({ port: env.PORT, hostname: "127.0.0.1" }, () =>
  console.log(
    `Server running on port ${env.PORT} (internal-only, fronted by Caddy)`,
  ),
);
