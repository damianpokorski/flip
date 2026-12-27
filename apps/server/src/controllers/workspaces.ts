import { Elysia, t } from "elysia";
import { WorkspacesRepository } from "../db/WorkspacesRepository";
import { errorPlugin } from "../errors";
import { WorkspacesService } from "../services/WorkspacesService";

const WorkspaceBodyModel = t.Object({
  name: t.String(),
  label: t.String(),
});

const WorkspaceModel = t.Object({
  id: t.String(),
  name: t.String(),
  label: t.String(),
});

const models = {
  Workspace: WorkspaceModel,
  WorkspaceBody: WorkspaceBodyModel,
  WorkspaceList: t.Array(WorkspaceModel),
};

const repository = new WorkspacesRepository();
const service = new WorkspacesService(repository);

export const workspacesController = new Elysia({ prefix: "/workspaces" })
  .use(errorPlugin)
  .model(models)
  .get("/", () => service.getAll(), {
    response: "WorkspaceList",
    detail: { summary: "List all workspaces", tags: ["workspaces"] },
  })
  .patch("/reorder", ({ body }) => service.reorder(body.ids), {
    body: t.Object({ ids: t.Array(t.String()) }),
    response: { 200: "WorkspaceList", 400: "BadRequestError" },
    detail: { summary: "Reorder workspaces", tags: ["workspaces"] },
  })
  .get("/:id", ({ params: { id } }) => service.getById(id), {
    params: t.Object({ id: t.String() }),
    response: { 200: "Workspace", 404: "NotFoundError" },
    detail: { summary: "Get a workspace by id", tags: ["workspaces"] },
  })
  .post("/", ({ body }) => service.create(body), {
    body: "WorkspaceBody",
    response: { 200: "Workspace", 400: "BadRequestError" },
    detail: { summary: "Create a new workspace", tags: ["workspaces"] },
  })
  .put("/:id", ({ params: { id }, body }) => service.update(id, body), {
    params: t.Object({ id: t.String() }),
    body: "WorkspaceBody",
    response: {
      200: "Workspace",
      400: "BadRequestError",
      404: "NotFoundError",
    },
    detail: { summary: "Update a workspace", tags: ["workspaces"] },
  })
  .delete("/:id", ({ params: { id } }) => service.delete(id), {
    params: t.Object({ id: t.String() }),
    response: {
      200: "Workspace",
      400: "BadRequestError",
      404: "NotFoundError",
    },
    detail: { summary: "Delete a workspace", tags: ["workspaces"] },
  })
  // All-or-nothing: 404s (naming every missing id) rather than deleting whichever ids did
  // exist, and 400s if the batch would empty every workspace — same guard delete() already
  // has for a single workspace, generalized to the whole batch.
  .delete("/", ({ body }) => service.deleteMany(body.ids), {
    body: t.Object({ ids: t.Array(t.String()) }),
    response: {
      200: "WorkspaceList",
      400: "BadRequestError",
      404: "NotFoundError",
    },
    detail: { summary: "Delete multiple workspaces", tags: ["workspaces"] },
  });
