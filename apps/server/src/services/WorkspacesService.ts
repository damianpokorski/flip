import type {
  NewWorkspace,
  Workspace,
  WorkspacesRepository,
} from "../db/WorkspacesRepository";
import { BadRequestError, NotFoundError } from "../errors";
import { notifyDataChanged } from "../events";

export interface WorkspaceBody {
  name: string;
  label: string;
}

export class WorkspacesService {
  constructor(private readonly repo: WorkspacesRepository) {}

  getAll() {
    return this.repo.findAll();
  }

  async getById(id: string) {
    const workspace = await this.repo.findById(id);
    if (!workspace) throw new NotFoundError("Workspace not found");
    return workspace;
  }

  async create(data: NewWorkspace) {
    await this.assertLabelAvailable(data.label);
    const workspace = await this.repo.create(data);
    notifyDataChanged();
    return workspace;
  }

  async update(id: string, data: WorkspaceBody) {
    await this.getById(id);
    await this.assertLabelAvailable(data.label, id);
    const workspace = await this.repo.update(id, data);
    notifyDataChanged();
    // biome-ignore lint/style/noNonNullAssertion: getById above already confirmed existence
    return workspace!;
  }

  // Two workspaces sharing a 2-character spine label would be visually indistinguishable in
  // the UI (Spine.svelte renders the label as-is, with no disambiguating index) — this is a
  // business-rule check (not a not-found check), so it belongs here rather than in the
  // repository per CLAUDE.md's layering rule.
  private async assertLabelAvailable(
    label: string,
    excludingId?: string,
  ): Promise<void> {
    const existing = await this.repo.findAll();
    const taken = existing.some(
      (workspace) => workspace.id !== excludingId && workspace.label === label,
    );
    if (taken) {
      throw new BadRequestError(`Workspace label "${label}" is already in use`);
    }
  }

  // Reassigns member services to the next remaining workspace (by order) rather than
  // refusing the deletion — except when this is the last workspace left, since a service
  // always belongs to exactly one workspace and there'd be nowhere valid to reassign to.
  // The reassignment and the deletion happen as one atomic write (see
  // workspacesStore.deleteWithCascade) — there's no window where services have moved but
  // the workspace hasn't been removed yet, or vice versa.
  async delete(id: string) {
    const workspace = await this.getById(id);
    const [fallback] = (await this.repo.findAll()).filter((w) => w.id !== id);
    if (!fallback) {
      throw new BadRequestError("Cannot delete the only remaining workspace");
    }
    const deleted = await this.repo.deleteWithCascade(id, fallback.id);
    notifyDataChanged();
    return deleted ?? workspace;
  }

  // All-or-nothing: every id must exist, and at least one workspace must remain once they're
  // all gone, checked up front rather than discovered mid-loop via delete()'s own "last
  // workspace" guard — same reasoning as reorder()'s up-front id-set check. Reuses delete()
  // per id (its cascade reassignment recalculates the fallback target fresh on each call, so
  // services cascade correctly through a multi-hop chain when several workspaces in the
  // batch reassign to each other in turn).
  async deleteMany(ids: string[]) {
    const uniqueIds = [...new Set(ids)];
    const existing = await this.repo.findAll();
    const existingIds = new Set(existing.map((w) => w.id));
    const missing = uniqueIds.filter((id) => !existingIds.has(id));
    if (missing.length > 0) {
      throw new NotFoundError(`Workspace(s) not found: ${missing.join(", ")}`);
    }
    const remaining = existing.filter((w) => !uniqueIds.includes(w.id));
    if (remaining.length === 0) {
      throw new BadRequestError("Cannot delete every remaining workspace");
    }
    const deleted = [];
    for (const id of uniqueIds) {
      deleted.push(await this.delete(id));
    }
    return deleted;
  }

  async reorder(ids: string[]) {
    const current = await this.repo.findAll();
    const currentIds = new Set(current.map((workspace) => workspace.id));
    const sameSet =
      ids.length === currentIds.size && ids.every((id) => currentIds.has(id));
    if (!sameSet) {
      throw new BadRequestError(
        "ids must be exactly the set of existing workspace ids",
      );
    }
    const workspaces = await this.repo.reorder(ids);
    notifyDataChanged();
    return workspaces;
  }
}

export type { Workspace };
