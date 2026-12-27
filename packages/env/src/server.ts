import path from "node:path";
import "dotenv/config";
import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

// Anchored to this file's location (not the caller's cwd), so it resolves to the same
// place whether invoked from a workspace subdirectory in dev or from the Docker image
// root — repo-root/data in dev, overridden to /data in the Docker image.
const DEFAULT_DATA_DIR = path.resolve(import.meta.dir, "../../../data");

export const env = createEnv({
  server: {
    DATA_DIR: z.string().default(DEFAULT_DATA_DIR),
    // Unset (the default) means: no CORS headers in production — the SPA is served same-origin
    // through Caddy, so cross-origin access has no legitimate use — and Vite's dev origin
    // (http://localhost:5173) in development, where the SPA and API are separate origins.
    // Accepts a single origin or a comma-separated list, for homelab setups that reach
    // FLIP's API from more than one LAN hostname.
    CORS_ORIGIN: z
      .string()
      .optional()
      .transform((value) =>
        value
          ? value
              .split(",")
              .map((origin) => origin.trim())
              .filter(Boolean)
          : undefined,
      )
      .pipe(z.array(z.url()).optional()),
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    // Bun/Elysia's own listen port — internal-only. The embedded Caddy proxy (below) is now
    // the sole externally-reachable entrypoint in both dev and prod, so this is never meant
    // to be published/reached directly (see apps/server/src/index.ts's loopback bind).
    PORT: z.coerce.number().int().positive().default(3000),
    // Scheduler tick granularity for HealthCheckService — how often it polls to see whether
    // any service's own `every` interval has elapsed, not a per-service check interval
    // itself (that's each service's `every` field in config.yaml). Lower this for
    // finer-grained `every` values than the default tick allows; raise it to reduce
    // scheduler overhead. The per-check *timeout* is `healthCheckTimeoutMs` in config.yaml,
    // not an env var — it's a per-install business setting, not infra tuning, so it lives
    // with the rest of the human-edited config instead of here.
    HEALTH_CHECK_INTERVAL_MS: z.coerce.number().int().positive().default(5_000),
    // Base domain for FLIP's embedded per-service header-stripping proxy, e.g.
    // "flip.home.lan" — a service with `proxyHeaders: true` is addressed at
    // "<id>.<PROXY_DOMAIN>:<port>", where <port> is Caddy's fixed published port (80 in
    // production, 8080 in dev — see CaddyProxyService.resolveProxyPort; not an env var).
    // Requires a one-time wildcard DNS record (*.flip.home.lan -> this host) as manual
    // network setup — see README. Unset (the default) disables only this per-service
    // subdomain feature — the embedded Caddy proxy itself always runs regardless of this
    // variable, since it's also the sole entrypoint for FLIP's own UI/API traffic
    // (root/unmatched requests -> PORT).
    PROXY_DOMAIN: z.string().optional(),
    // Caddy's own admin API — always loopback-only, never published/exposed regardless of
    // this value. Configurable (rather than truly hardcoded) purely so a machine that
    // already has something else bound to the default 2019 (a real thing that happens —
    // e.g. another dev tool) can still run FLIP locally without a port fight.
    CADDY_ADMIN_PORT: z.coerce.number().int().positive().default(2019),
  },
  runtimeEnv: process.env,
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  emptyStringAsUndefined: true,
});

// Caddy's own published port — fixed by mode, not configurable (mirrors
// CaddyProxyService.resolveProxyPort; duplicated as a literal here rather than imported, since
// apps/server depends on this package, not the other way around).
const CADDY_PROXY_PORT = env.NODE_ENV === "production" ? 80 : 8080;

// Per-field zod schemas above can each validate PORT/CADDY_ADMIN_PORT in isolation but can't
// see each other, so a collision between them (or with Caddy's own fixed proxy port) would
// otherwise only surface as a confusing "address already in use" at listen time. Skipped
// alongside the rest of validation when SKIP_ENV_VALIDATION is set.
if (!process.env.SKIP_ENV_VALIDATION) {
  const ports: Array<[name: string, port: number]> = [
    ["PORT", env.PORT],
    ["CADDY_ADMIN_PORT", env.CADDY_ADMIN_PORT],
    ["Caddy's own proxy port", CADDY_PROXY_PORT],
  ];
  for (const [i, [nameA, portA]] of ports.entries()) {
    for (const [nameB, portB] of ports.slice(i + 1)) {
      if (portA === portB) {
        throw new Error(
          `Port collision: ${nameA} and ${nameB} are both ${portA}. Set distinct ports.`,
        );
      }
    }
  }
}
