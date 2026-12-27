import { createHmac } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { env } from "@flip/env/server";
import { SEED_INJECTION_KINDS } from "@flip/store/injection";
import type { ConfigRepository } from "../db/ConfigRepository";
import type { Service, ServicesRepository } from "../db/ServicesRepository";
import { notifyDataChanged } from "../events";

const BOOTSTRAP_CONFIG_PATH = path.join(
  os.tmpdir(),
  "flip-caddy-bootstrap.json",
);
// Matches Vite/SvelteKit's own default dev-server port — never configured elsewhere in the
// repo, so not worth promoting to an env var just for this.
const VITE_DEV_PORT = 5173;
// Caddy's own published port — fixed by mode, not configurable. Prod is hardcoded to 80 so
// there's a single, unambiguous entry point (Docker users remap the host side via
// `-p HOST:80` if they need a different external port). Dev stays on 8080 since binding 80
// requires root/elevated privileges on Linux, which local dev has no mechanism to grant.
const PROD_PROXY_PORT = 80;
const DEV_PROXY_PORT = 8080;

export function resolveProxyPort(mode: "dev" | "prod"): number {
  return mode === "prod" ? PROD_PROXY_PORT : DEV_PROXY_PORT;
}

// Cap on distinct FLIP origins learned from request Host headers (see learnOrigin) — a
// deliberately small bound so a stream of forged Host values can't grow the Caddyfile unboundedly.
const MAX_LEARNED_HOSTS = 8;
// See the global options block in buildCaddyfile.
const RELOAD_GRACE_PERIOD = "10s";
// How long stop() waits for caddy to exit after SIGTERM before escalating to SIGKILL — a
// wedged caddy process would otherwise hang the server's own graceful shutdown indefinitely,
// past Docker's `docker stop` grace period.
const STOP_TIMEOUT_MS = 5_000;
const HOST_PATTERN =
  /^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:]+\])(?::\d{1,5})?$/;

// 256 bits from the CSPRNG, hex-encoded — the HMAC key labels are derived from, not a label
// itself, so it isn't bound to the 63-char DNS-label limit label generation is.
function generateSecret(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString(
    "hex",
  );
}

// Deterministic per-service label: same secret + service id always yields the same label, so a
// service's proxied subdomain (and any cookies a proxied app sets on it) survives a restart
// instead of rotating every boot — the secret itself is what stays unguessable to a LAN client,
// not the boot-to-boot churn. 32 lowercase hex chars, matching the old CSPRNG label's shape
// (a valid DNS label, <= 63 chars).
function deriveLabel(secret: string, serviceId: string): string {
  return createHmac("sha256", secret)
    .update(serviceId)
    .digest("hex")
    .slice(0, 32);
}

// Double-quoted Caddyfile token. Line breaks never reach here (InjectionSchema rejects them), so
// escaping the quote is enough to keep a value from ending its own token early. `{...}` inside is
// still a Caddy placeholder by design (e.g. {env.NAME}) — Caddy's own semantics, not ours.
function caddyQuote(value: string): string {
  return `"${value.replaceAll('"', '\\"')}"`;
}

// Path the proxied origin serves the cookie/localStorage seed page on. Deliberately obscure so it
// can't plausibly shadow a real route of the upstream app.
export const SEED_PATH = "/__flip/seed";

export interface BuildCaddyfileOptions {
  services: Service[];
  // "prod": one process (PORT) already serves both the SPA and /api — a single root
  // reverse_proxy is enough. "dev": the SPA (Vite) and API (Bun) are two separate
  // processes/ports, so the root block itself has to split by path.
  mode: "dev" | "prod";
  appPort: number;
  proxyPort: number;
  domain: string | undefined;
  adminPort: number;
  // Per-service subdomain label — an unguessable, per-boot value from CaddyProxyService in
  // real use. Defaults to the service id only so pure-function callers/tests needn't supply one.
  labelFor?: (service: Service) => string;
  // Hosts (`host[:port]`) allowed to frame the proxied services — emitted as both http:// and
  // https:// origins in a `frame-ancestors` CSP. Empty means "no one" ('none').
  frameAncestorHosts?: string[];
}

// Caddy's admin API forwards a POST body to whichever config adapter matches its Content-Type
// — Caddyfile syntax here, so we never have to hand-author Caddy's internal JSON config tree.
// Emits, in order: a root/catch-all block (always present, regardless of PROXY_DOMAIN — this is
// what makes Caddy the sole entrypoint for FLIP's own UI/API) and then one exact-host block per
// proxy-enabled service when a domain is configured. Caddy's Caddyfile adapter sorts routes by
// host-matcher specificity regardless of block order, so the exact per-service hosts always win
// over the bare-port catch-all for their own subdomain, even though they share the same port.
export function buildCaddyfile({
  services,
  mode,
  appPort,
  proxyPort,
  domain,
  adminPort,
  labelFor = (service) => service.id,
  frameAncestorHosts = [],
}: BuildCaddyfileOptions): string {
  // 127.0.0.1 for Bun specifically, not "localhost" — Bun binds the IPv4 loopback explicitly
  // (see index.ts), and "localhost" can resolve to ::1 first on a dual-stack host; if
  // something else happens to be listening on the same port number over IPv6, that ambiguity
  // would silently proxy traffic to the wrong process instead of failing loudly. Vite's own
  // bind address isn't controlled here (and has been observed IPv6-only in some setups), so
  // its target is left as "localhost" to follow whatever it actually resolves to.
  // http:// is load-bearing, not decorative: a bare "host:port" address is ambiguous to
  // Caddy's Caddyfile adapter, which responds by attaching a stub TLS connection policy to
  // the whole shared server "just in case" — even under the global auto_https off below,
  // which only suppresses automatic *certificate* management, not this policy attachment.
  // That stub alone makes Caddy wrap the entire port-8080 listener in TLS, breaking every
  // site sharing it (root included) the instant any one of them has a bare hostname:port
  // address. An explicit http:// scheme tells the adapter this address is unambiguously
  // plain HTTP, so it never contributes a TLS policy in the first place. Confirmed via
  // Caddy's own admin API (GET /config/): a bare per-service address produced
  // "tls_connection_policies":[{}] on srv0 and broke root-domain requests with "Client sent
  // an HTTP request to an HTTPS server" even though automatic_https.disable was true.
  const rootBlock =
    mode === "dev"
      ? `http://:${proxyPort} {
	handle /api/* {
		reverse_proxy 127.0.0.1:${appPort}
	}
	handle {
		reverse_proxy localhost:${VITE_DEV_PORT}
	}
}`
      : `http://:${proxyPort} {
	reverse_proxy 127.0.0.1:${appPort}
}`;

  const frameAncestors =
    frameAncestorHosts.length > 0
      ? frameAncestorHosts
          .flatMap((host) => [`http://${host}`, `https://${host}`])
          .join(" ")
      : "'none'";

  const serviceBlocks = domain
    ? services
        .filter((service) => service.proxyHeaders)
        .flatMap((service) => {
          // Hand-edited YAML skips ServicesService's validation, so an unparseable url must
          // only drop this one service's block — throwing here would abort the whole reload
          // and take every other proxied service (and the root block) down with it.
          let upstream: string;
          try {
            const url = new URL(service.url);
            if (url.protocol !== "http:" && url.protocol !== "https:") {
              throw new Error(`unsupported protocol ${url.protocol}`);
            }
            // Origin only (scheme+host+port) — dropping any path is the whole point of
            // subdomain routing: the proxied app is served at its own root, so its own
            // root-absolute asset references keep working unmodified.
            upstream = url.origin;
          } catch {
            console.error(
              `[CaddyProxyService] skipping proxy block for "${service.id}": invalid url`,
            );
            return [];
          }
          // header_down is a reverse_proxy sub-directive, not a standalone one — it
          // has to be nested inside reverse_proxy's own block to be recognized.
          // header_up Host rewrites the outbound Host header to the real upstream's own
          // host:port instead of leaving FLIP's proxy-facing hostname on it (Caddy's
          // reverse_proxy default is to preserve whatever Host the client sent). Without
          // this, any downstream infrastructure that also routes by Host header — e.g. a
          // LAN-wide reverse proxy fronting the real service too — sees FLIP's own
          // subdomain instead of the service's real one and can bounce the request right
          // back to FLIP, looping forever (confirmed: request/Via headers grew unbounded
          // until Caddy dropped the connection with EOF).
          // The upstream's own frame-ancestors/XFO are stripped so FLIP can embed it, then a
          // scoped frame-ancestors is added back so *only* FLIP can (a second CSP header
          // intersects with whatever else the upstream sent). The add has to be a deferred
          // site-level `header`, not a header_down next to the strip: Caddy applies one
          // header-op set as add, set, delete, *then* replace, so a header_down add is
          // wiped by the header_down replace that runs after it (confirmed: the response
          // came back with an empty Content-Security-Policy). `defer` applies it when the
          // response is written, after reverse_proxy's header_down ops, and also covers
          // the seed page and the 403. Referrer-Policy is a site-level
          // `header` (reverse_proxy's header_down rejects `?`) and only a default (?), so an upstream's own choice wins; same-origin keeps the unguessable
          // subdomain from leaking to third parties via Referer on link-outs.
          // Sec-Fetch-Dest: document is a top-level navigation — the browser, not page JS,
          // sets it, so a link opened straight to this subdomain is refused while the iframe
          // (dest: iframe) and its subresources (script/image/empty/...) are unaffected.
          // Best-effort: curl can forge it, and clients that omit it are let through.
          // Injected headers come after FLIP's own header rules so a user row can add to
          // them but never undo the Host rewrite (InjectionSchema rejects a Host row).
          const injectedHeaders = service.inject.flatMap((injection) => {
            if (injection.kind === "requestHeader") {
              return [
                `\t\theader_up ${injection.key} ${caddyQuote(injection.value)}`,
              ];
            }
            if (injection.kind === "responseHeader") {
              return [
                `\t\theader_down ${injection.key} ${caddyQuote(injection.value)}`,
              ];
            }
            return [];
          });
          const proxy = `	reverse_proxy ${upstream} {
		header_up Host {http.reverse_proxy.upstream.hostport}
		header_down -X-Frame-Options
		header_down Content-Security-Policy "frame-ancestors[^;]*;?\\s*" ""
${injectedHeaders.map((line) => `${line}\n`).join("")}	}`;
          const needsSeed = service.inject.some((injection) =>
            SEED_INJECTION_KINDS.includes(injection.kind),
          );
          // Without a seed route the block stays flat. With one, the body is wrapped in
          // `route` to pin literal order: Caddy otherwise sorts `handle` ahead of
          // `respond`, which would let a top-level navigation reach the seed page past the
          // 403. The seed request is rewritten onto FLIP's own API (the same Bun target in
          // dev and prod), so FLIP renders the page while the browser still sees it on
          // this service's origin.
          const body = needsSeed
            ? `	route {
		respond @toplevel "Forbidden" 403
		handle ${SEED_PATH} {
			rewrite * /api/services/${encodeURIComponent(service.id)}/seed?{query}
			reverse_proxy 127.0.0.1:${appPort}
		}
${proxy.replace(/^/gm, "\t")}
	}`
            : `	respond @toplevel "Forbidden" 403
${proxy}`;
          return [
            `http://${labelFor(service)}.${domain}:${proxyPort} {
	@toplevel header Sec-Fetch-Dest document
	header ?Referrer-Policy same-origin
	header {
		+Content-Security-Policy "frame-ancestors ${frameAncestors}"
		defer
	}
${body}
}`,
          ];
        })
    : [];

  // auto_https off only disables Caddy's *automatic* cert management (ACME, http->https
  // redirects) — it doesn't stop Caddy from defaulting every server to advertise h2/h3, and
  // h3 (QUIC) mandates TLS, so a plain "auto_https off" server can still stand up a
  // TLS-requiring listener via Caddy's local self-signed identity. Pin to h1 explicitly so
  // this proxy never offers a protocol that needs TLS, matching the "plain HTTP only" design.
  // grace_period bounds how long a config reload waits on open connections before closing
  // them — Caddy's default is eternal, and every browser tab holds a never-ending SSE stream
  // (/api/events), so without it each reload leaves the old server instance draining forever.
  // The SPA's EventSource reconnects on its own once the old connection is cut.
  return `{
	admin localhost:${adminPort}
	auto_https off
	grace_period ${RELOAD_GRACE_PERIOD}
	log stdout
	servers {
		protocols h1
	}
}

${[rootBlock, ...serviceBlocks].join("\n\n")}
`;
}

// Manages FLIP's embedded Caddy reverse proxy — the sole network entrypoint for FLIP in both
// dev and prod. Always spawned and always fronting root/UI/API traffic; PROXY_DOMAIN only
// gates the additional per-service subdomain header-stripping blocks (see buildCaddyfile).
// A stateless-ish capability like ProbeService (no persisted state of its own — the source of
// truth is still services.yaml via the repository) but with a subprocess to own, instantiated
// the same way as everything else in this layer for consistency, not because it needs a
// repository for business logic.
export class CaddyProxyService {
  private process: ReturnType<typeof Bun.spawn> | undefined;
  private alive = false;
  private stopping = false;
  private unexpectedExitListener: ((code: number) => void) | undefined;
  // Cached in-memory once loaded/generated so labelFor() and every reload agree on the same
  // value without re-reading config.yaml on every call — see ensureSecret().
  private secret: string | undefined;
  private secretPromise: Promise<string> | undefined;
  // Hosts (`host[:port]`) FLIP itself has been reached on, learned from request Host headers.
  private readonly frameAncestorHosts = new Set<string>();
  // Reloads are serialized so a learnOrigin() reload and a file-watcher reload can never race
  // each other's POST /load — the last one to *run* always builds from the newest state.
  private reloadQueue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repo: ServicesRepository,
    private readonly configRepo: ConfigRepository,
  ) {}

  // Loads the persisted secret, generating and persisting one on first use — cached and
  // deduped so concurrent callers (e.g. a reload racing a GET /services) all settle on the
  // same value instead of a last-write-wins double-generate.
  private ensureSecret(): Promise<string> {
    if (this.secret) return Promise.resolve(this.secret);
    if (!this.secretPromise) this.secretPromise = this.loadOrCreateSecret();
    return this.secretPromise;
  }

  private async loadOrCreateSecret(): Promise<string> {
    const config = await this.configRepo.get();
    const secret = config.proxySecret ?? (await this.persistNewSecret());
    this.secret = secret;
    return secret;
  }

  private async persistNewSecret(): Promise<string> {
    const secret = generateSecret();
    await this.configRepo.update({ proxySecret: secret });
    return secret;
  }

  // Stable across restarts (see deriveLabel) — only changes when the underlying secret does,
  // i.e. on regenerateSecret().
  async labelFor(serviceId: string): Promise<string> {
    return deriveLabel(await this.ensureSecret(), serviceId);
  }

  // Rotates the secret every proxied service's label is derived from, invalidating every
  // currently-proxied session at once (each gets a brand new, unrelated subdomain) — the
  // user-facing "I suspect this leaked, cut it off" action. Reloads Caddy with the new labels
  // and notifies connected clients so their iframes pick up the new proxyHost immediately,
  // the same path an ordinary restart's label change already goes through.
  async regenerateSecret(): Promise<void> {
    const secret = await this.persistNewSecret();
    this.secret = secret;
    this.secretPromise = Promise.resolve(secret);
    await this.reload(await this.repo.findAll());
    notifyDataChanged();
  }

  // Records the Host FLIP's own UI/API was reached on so proxied frames can be locked to it via
  // `frame-ancestors`. The Host header is set by the browser (page JS can't forge it), so this
  // defends against third-party *websites* framing a service; a LAN client can still forge it,
  // which is acceptable under FLIP's trusted-LAN assumption. Resolves only after Caddy has
  // reloaded with the new origin, so the caller can hold its response until frames will load.
  async learnOrigin(hostHeader: string | null): Promise<void> {
    const host = hostHeader?.trim().toLowerCase();
    if (!host || !HOST_PATTERN.test(host)) return;
    if (this.frameAncestorHosts.has(host)) return;
    if (this.frameAncestorHosts.size >= MAX_LEARNED_HOSTS) return;
    // A host strictly *under* PROXY_DOMAIN is a proxied-service subdomain, never FLIP itself.
    // The bare domain is allowed — FLIP served at PROXY_DOMAIN with services beneath it is the
    // natural setup.
    const domain = env.PROXY_DOMAIN?.toLowerCase();
    if (domain && host.replace(/:\d+$/, "").endsWith(`.${domain}`)) return;
    this.frameAncestorHosts.add(host);
    await this.reload(await this.repo.findAll());
  }

  // Whether the spawned caddy process is still running — surfaced via /api/health.
  get isAlive(): boolean {
    return this.alive;
  }

  // Called if caddy exits without stop() having been called. The service only reports it —
  // what to do about it (index.ts exits the whole process so Docker's restart policy can
  // recover, since a FLIP whose sole entrypoint is gone is unreachable) is the caller's call.
  onUnexpectedExit(listener: (code: number) => void): void {
    this.unexpectedExitListener = listener;
  }

  private mode(): "dev" | "prod" {
    return env.NODE_ENV === "production" ? "prod" : "dev";
  }

  private adminUrl(): string {
    return `http://localhost:${env.CADDY_ADMIN_PORT}`;
  }

  async start(): Promise<void> {
    await Bun.write(
      BOOTSTRAP_CONFIG_PATH,
      JSON.stringify({
        admin: { listen: `localhost:${env.CADDY_ADMIN_PORT}` },
      }),
    );

    try {
      // No --adapter flag: JSON is Caddy's native config format and needs no adapter at
      // all (an adapter converts some *other* format, e.g. Caddyfile, into this one) —
      // passing "--adapter json" is rejected as an unrecognized adapter name.
      this.process = Bun.spawn(
        ["caddy", "run", "--config", BOOTSTRAP_CONFIG_PATH],
        { stdout: "inherit", stderr: "inherit" },
      );
    } catch (err) {
      console.error(
        "[CaddyProxyService] failed to spawn caddy — is it installed on PATH? Caddy is FLIP's only entrypoint now, so the app is unreachable until this is fixed",
        err,
      );
      return;
    }

    const spawned = this.process;
    this.alive = true;
    this.stopping = false;
    spawned.exited.then((code) => {
      if (this.process !== spawned) return;
      this.alive = false;
      if (this.stopping) return;
      console.error(
        `[CaddyProxyService] caddy exited unexpectedly (code ${code})`,
      );
      this.unexpectedExitListener?.(code);
    });

    await this.reloadWithRetry(await this.repo.findAll());
  }

  // timeoutMs is a parameter (defaulting to the module constant) rather than hardcoded so
  // tests can exercise the SIGKILL-escalation path without a real multi-second wait.
  async stop(timeoutMs = STOP_TIMEOUT_MS): Promise<void> {
    if (!this.process) return;
    this.stopping = true;
    const spawned = this.process;
    spawned.kill();
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const exitedInTime = await Promise.race([
      spawned.exited.then(() => true),
      new Promise<boolean>((resolve) => {
        timeoutHandle = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    clearTimeout(timeoutHandle);
    if (!exitedInTime) {
      console.error(
        `[CaddyProxyService] caddy didn't exit within ${timeoutMs}ms of SIGTERM — sending SIGKILL`,
      );
      spawned.kill("SIGKILL");
      await spawned.exited;
    }
    this.alive = false;
    this.process = undefined;
  }

  reload(services: Service[]): Promise<boolean> {
    const run = this.reloadQueue.then(() => this.pushConfig(services));
    this.reloadQueue = run.catch(() => undefined);
    return run;
  }

  private async pushConfig(services: Service[]): Promise<boolean> {
    const mode = this.mode();
    const domain = env.PROXY_DOMAIN;
    // Only touch the secret when there's actually something to label — PROXY_DOMAIN unset
    // means buildCaddyfile emits no per-service blocks at all, so a FLIP install that never
    // uses the proxy feature never generates/persists a proxySecret it'll never need.
    // buildCaddyfile's labelFor callback is synchronous (it's a pure string-building
    // function, tested independently of secret loading) — resolve every label up front,
    // once, off the one secret this reload will use.
    const secret = domain ? await this.ensureSecret() : undefined;
    const caddyfile = buildCaddyfile({
      services,
      mode,
      appPort: env.PORT,
      proxyPort: resolveProxyPort(mode),
      domain,
      adminPort: env.CADDY_ADMIN_PORT,
      labelFor: secret
        ? (service) => deriveLabel(secret, service.id)
        : undefined,
      frameAncestorHosts: [...this.frameAncestorHosts],
    });
    try {
      // A timeout guards against the admin API never responding at all (e.g. something
      // else already bound to its port) — without one, a hung request here would stall
      // this.reloadWithRetry()'s loop indefinitely, which now blocks the whole app coming
      // up, not just the opt-in per-service proxy feature.
      const response = await fetch(`${this.adminUrl()}/load`, {
        method: "POST",
        headers: { "Content-Type": "text/caddyfile" },
        body: caddyfile,
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) {
        console.error(
          "[CaddyProxyService] config reload rejected",
          response.status,
          await response.text(),
        );
        return false;
      }
      return true;
    } catch (err) {
      console.error("[CaddyProxyService] config reload request failed", err);
      return false;
    }
  }

  // The very first push races Caddy's admin listener coming up right after spawn. Previously a
  // missed race just left the opt-in per-service proxy silently broken; now Caddy fronts the
  // whole app, so a short bounded retry avoids a flaky "nothing loaded yet" window on every
  // boot instead of relying on luck plus Docker's --start-period grace window.
  private async reloadWithRetry(services: Service[]): Promise<void> {
    const attempts = 5;
    const delayMs = 100;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (await this.reload(services)) return;
      if (attempt < attempts) await Bun.sleep(delayMs);
    }
    console.error(
      `[CaddyProxyService] failed to push initial config after ${attempts} attempts`,
    );
  }
}
