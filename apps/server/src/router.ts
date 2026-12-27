import { openapi } from "@elysia/openapi";
import { Elysia } from "elysia";
import { z } from "zod";
import { configController } from "./controllers/config";
import { eventsController } from "./controllers/events";
import { healthController } from "./controllers/health";
import { servicesController } from "./controllers/services";
import { sitesController } from "./controllers/sites";
import { workspacesController } from "./controllers/workspaces";
import { errorPlugin } from "./errors";

// Keyed by Request rather than stored in Elysia's context store, so the same instant is still
// readable in onAfterResponse without threading a typed `derive()` value through every
// intervening lifecycle hook. Entries are removed as soon as they're read.
const requestStartedAtMs = new WeakMap<Request, number>();

export const router = new Elysia({ prefix: "/api" })
  // Minimal structured access log — method/path/status/duration — since there was previously
  // no record of API/proxy traffic beyond ad hoc console.log/error calls inside individual
  // services, making after-the-fact debugging of LAN client behavior hard.
  .onRequest(({ request }) => {
    requestStartedAtMs.set(request, performance.now());
  })
  .onAfterResponse(({ request, path, set }) => {
    const startedAtMs = requestStartedAtMs.get(request);
    requestStartedAtMs.delete(request);
    const durationMs =
      startedAtMs === undefined
        ? "?"
        : Math.round(performance.now() - startedAtMs);
    console.log(
      `[http] ${request.method} ${path} ${set.status} ${durationMs}ms`,
    );
  })
  .use(errorPlugin)
  .use(
    openapi({
      documentation: {
        info: { title: "FLIP API", version: "1.0.0" },
      },
      mapJsonSchema: { zod: z.toJSONSchema },
    }),
  )
  .get("/", () => "OK")
  .use(healthController)
  .use(configController)
  .use(servicesController)
  .use(sitesController)
  .use(workspacesController)
  .use(eventsController);
