import { beforeEach, describe, expect, mock, test } from "bun:test";
import { BadRequestError, NotFoundError } from "../errors";
import { WorkspacesService } from "./WorkspacesService";

const workspace = (id: string) => ({
  id,
  name: id.toUpperCase(),
  label: id.slice(0, 2).toUpperCase(),
});

function fakeWorkspacesRepo(workspaces: ReturnType<typeof workspace>[]) {
  return {
    findAll: async () => workspaces,
    findById: async (id: string) => workspaces.find((w) => w.id === id),
    create: mock(),
    update: mock(),
    reorder: mock(),
    deleteWithCascade: mock(async (id: string) =>
      workspaces.find((w) => w.id === id),
    ),
  };
}

describe("WorkspacesService.delete", () => {
  let workspacesRepo: ReturnType<typeof fakeWorkspacesRepo>;
  let service: WorkspacesService;

  beforeEach(() => {
    workspacesRepo = fakeWorkspacesRepo([
      workspace("default"),
      workspace("media"),
    ]);
    // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
    service = new WorkspacesService(workspacesRepo as any);
  });

  test("cascades to the first remaining workspace via one atomic call, then returns the deleted workspace", async () => {
    // Arrange — deleting "default" should fall back to "media" (the only one left)

    // Act
    const result = await service.delete("default");

    // Assert
    expect(workspacesRepo.deleteWithCascade).toHaveBeenCalledWith(
      "default",
      "media",
    );
    expect(result.id).toBe("default");
  });

  test("refuses to delete the only remaining workspace", async () => {
    // Arrange
    workspacesRepo = fakeWorkspacesRepo([workspace("default")]);
    // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
    service = new WorkspacesService(workspacesRepo as any);

    // Act & Assert
    await expect(service.delete("default")).rejects.toThrow(BadRequestError);
    expect(workspacesRepo.deleteWithCascade).not.toHaveBeenCalled();
  });

  test("throws NotFoundError for a nonexistent workspace before any cascade logic runs", async () => {
    // Act & Assert
    await expect(service.delete("missing")).rejects.toThrow(NotFoundError);
    expect(workspacesRepo.deleteWithCascade).not.toHaveBeenCalled();
  });

  test("deleteMany cascades through every requested workspace, leaving the rest intact", async () => {
    // Arrange — three workspaces, deleting two of them must still leave one remaining
    workspacesRepo = fakeWorkspacesRepo([
      workspace("default"),
      workspace("media"),
      workspace("extra"),
    ]);
    // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
    service = new WorkspacesService(workspacesRepo as any);

    // Act
    const result = await service.deleteMany(["default", "media"]);

    // Assert
    expect(result.map((w) => w.id)).toEqual(["default", "media"]);
    expect(workspacesRepo.deleteWithCascade).toHaveBeenCalledTimes(2);
  });

  test("deleteMany throws NotFoundError naming every missing id, without deleting any", async () => {
    // Act & Assert
    await expect(service.deleteMany(["default", "bogus"])).rejects.toThrow(
      /bogus/,
    );
    expect(workspacesRepo.deleteWithCascade).not.toHaveBeenCalled();
  });

  test("deleteMany refuses to delete every remaining workspace", async () => {
    // Act & Assert
    await expect(service.deleteMany(["default", "media"])).rejects.toThrow(
      BadRequestError,
    );
    expect(workspacesRepo.deleteWithCascade).not.toHaveBeenCalled();
  });

  test("deleteMany de-duplicates repeated ids", async () => {
    // Act
    const result = await service.deleteMany(["default", "default"]);

    // Assert
    expect(result).toHaveLength(1);
    expect(workspacesRepo.deleteWithCascade).toHaveBeenCalledTimes(1);
  });
});

describe("WorkspacesService.getAll/getById", () => {
  let workspacesRepo: ReturnType<typeof fakeWorkspacesRepo>;
  let service: WorkspacesService;

  beforeEach(() => {
    workspacesRepo = fakeWorkspacesRepo([workspace("default")]);
    // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
    service = new WorkspacesService(workspacesRepo as any);
  });

  test("getAll delegates directly to the repository", async () => {
    // Act
    const result = await service.getAll();

    // Assert
    expect(result).toEqual([workspace("default")]);
  });

  test("getById returns the workspace when found", async () => {
    // Act
    const result = await service.getById("default");

    // Assert
    expect(result.id).toBe("default");
  });

  test("getById throws NotFoundError when the workspace doesn't exist", async () => {
    // Act & Assert
    await expect(service.getById("missing")).rejects.toThrow(NotFoundError);
  });
});

describe("WorkspacesService.create/update", () => {
  let workspacesRepo: ReturnType<typeof fakeWorkspacesRepo>;
  let service: WorkspacesService;

  beforeEach(() => {
    workspacesRepo = fakeWorkspacesRepo([workspace("default")]);
    // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
    service = new WorkspacesService(workspacesRepo as any);
  });

  test("create delegates to the repository", async () => {
    // Arrange
    workspacesRepo.create.mockResolvedValue(workspace("media"));

    // Act
    const result = await service.create({ name: "Media", label: "MD" });

    // Assert
    expect(workspacesRepo.create).toHaveBeenCalledWith({
      name: "Media",
      label: "MD",
    });
    expect(result.id).toBe("media");
  });

  test("update throws NotFoundError before touching the repository when missing", async () => {
    // Act & Assert
    await expect(
      service.update("missing", { name: "x", label: "XX" }),
    ).rejects.toThrow(NotFoundError);
    expect(workspacesRepo.update).not.toHaveBeenCalled();
  });

  test("update patches an existing workspace", async () => {
    // Arrange
    workspacesRepo.update.mockResolvedValue({
      ...workspace("default"),
      name: "Renamed",
    });

    // Act
    const result = await service.update("default", {
      name: "Renamed",
      label: "DF",
    });

    // Assert
    expect(result.name).toBe("Renamed");
  });

  test("create throws BadRequestError when the label is already used by another workspace", async () => {
    // Arrange
    workspacesRepo = fakeWorkspacesRepo([workspace("default")]);
    // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
    service = new WorkspacesService(workspacesRepo as any);

    // Act & Assert
    await expect(
      service.create({ name: "Duplicate", label: "DE" }),
    ).rejects.toThrow(BadRequestError);
    expect(workspacesRepo.create).not.toHaveBeenCalled();
  });

  test("update throws BadRequestError when changing the label to one another workspace already has", async () => {
    // Arrange
    workspacesRepo = fakeWorkspacesRepo([
      workspace("default"),
      workspace("media"),
    ]);
    // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
    service = new WorkspacesService(workspacesRepo as any);

    // Act & Assert
    await expect(
      service.update("default", { name: "Default", label: "ME" }),
    ).rejects.toThrow(BadRequestError);
    expect(workspacesRepo.update).not.toHaveBeenCalled();
  });

  test("update allows a workspace to keep its own existing label", async () => {
    // Arrange
    workspacesRepo.update.mockResolvedValue(workspace("default"));

    // Act
    const result = await service.update("default", {
      name: "Default",
      label: "DE",
    });

    // Assert
    expect(result.id).toBe("default");
    expect(workspacesRepo.update).toHaveBeenCalledWith("default", {
      name: "Default",
      label: "DE",
    });
  });
});

describe("WorkspacesService.reorder", () => {
  let workspacesRepo: ReturnType<typeof fakeWorkspacesRepo>;
  let service: WorkspacesService;

  beforeEach(() => {
    workspacesRepo = fakeWorkspacesRepo([
      workspace("default"),
      workspace("media"),
    ]);
    // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
    service = new WorkspacesService(workspacesRepo as any);
  });

  test("throws BadRequestError when the id set doesn't match existing workspaces", async () => {
    // Act & Assert
    await expect(service.reorder(["bogus"])).rejects.toThrow(BadRequestError);
    expect(workspacesRepo.reorder).not.toHaveBeenCalled();
  });

  test("reorders when the id set exactly matches existing workspaces", async () => {
    // Act
    await service.reorder(["media", "default"]);

    // Assert
    expect(workspacesRepo.reorder).toHaveBeenCalledWith(["media", "default"]);
  });
});
