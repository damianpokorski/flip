import { beforeEach, describe, expect, mock, test } from "bun:test";

const getAllMock = mock();
const getByIdMock = mock();
const createMock = mock();
const updateMock = mock();
const deleteMock = mock();
const deleteManyMock = mock();
const reorderMock = mock();
const probeMock = mock();
const seedPageMock = mock();
const allServiceMocks = [
  getAllMock,
  getByIdMock,
  createMock,
  updateMock,
  deleteMock,
  deleteManyMock,
  reorderMock,
  probeMock,
  seedPageMock,
];

// Must run before the controller is imported: it builds `new ServicesService(...)` and
// `new HealthCheckService(...)` at module scope, so all collaborators need to be faked first.
mock.module("../services/ServicesService", () => ({
  ServicesService: class {
    getAll = getAllMock;
    getById = getByIdMock;
    create = createMock;
    update = updateMock;
    delete = deleteMock;
    deleteMany = deleteManyMock;
    reorder = reorderMock;
    seedPage = seedPageMock;
  },
}));
mock.module("../db/ServicesRepository", () => ({
  ServicesRepository: class {},
}));
mock.module("../db/WorkspacesRepository", () => ({
  WorkspacesRepository: class {},
}));
// CaddyProxyService (real class, built with `new ConfigRepository()` at module scope in
// ./services) isn't itself mocked here, but its ConfigRepository dependency would otherwise
// pull in @flip/store's configStore — mocked to keep this file isolated from that, same as the
// two repositories above.
mock.module("../db/ConfigRepository", () => ({
  ConfigRepository: class {},
}));
mock.module("../services/HealthCheckService", () => ({
  HealthCheckService: class {
    getStatus() {
      return { ms: null, lastCheckedAt: null, bucket: "down" };
    }
    start() {}
    stop() {}
  },
}));
mock.module("../services/ProbeService", () => ({
  ProbeService: class {
    probe = probeMock;
  },
}));

const { servicesController } = await import("./services");
const { NotFoundError, BadRequestError } = await import("../errors");

const sampleService = {
  id: "1",
  name: "Example",
  mark: "EX",
  hue: "sapphire",
  hueAuto: false,
  host: "example.com",
  url: "https://example.com",
  healthCheckUrl: null,
  source: "external",
  localSlug: null,
  ws: "default",
  pin: null,
  codes: "200",
  every: "30s",
  target: "frame",
  proxyHeaders: false,
  proxyHost: null,
  inject: [],
  hidden: false,
  lazyLoad: false,
  health: { ms: null, lastCheckedAt: null, bucket: "down" },
};

beforeEach(() => {
  for (const m of allServiceMocks) m.mockReset();
});

describe("GET /services", () => {
  test("returns all services from the service layer", async () => {
    // Arrange
    getAllMock.mockResolvedValue([sampleService]);

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services"),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toEqual([sampleService]);
  });
});

describe("GET /services/:id", () => {
  test("returns the service when found", async () => {
    // Arrange
    getByIdMock.mockResolvedValue(sampleService);

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/1"),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toEqual(sampleService);
    expect(getByIdMock).toHaveBeenCalledWith("1");
  });

  test("maps NotFoundError to a 404 with a message body", async () => {
    // Arrange
    getByIdMock.mockRejectedValue(new NotFoundError("Service not found"));

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/missing"),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(404);
    expect(body).toEqual({ message: "Service not found" });
  });
});

describe("GET /services/:id/seed", () => {
  test("returns the service layer's HTML response untouched, passing next through", async () => {
    // Arrange
    seedPageMock.mockResolvedValue(
      new Response("<!doctype html>", {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),
    );

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/1/seed?next=%2Flovelace"),
    );

    // Assert
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/html; charset=utf-8",
    );
    expect(await response.text()).toBe("<!doctype html>");
    expect(seedPageMock).toHaveBeenCalledWith("1", "/lovelace");
  });

  test("maps NotFoundError to a 404", async () => {
    // Arrange
    seedPageMock.mockRejectedValue(new NotFoundError("Service not found"));

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/missing/seed"),
    );

    // Assert
    expect(response.status).toBe(404);
  });
});

describe("POST /services", () => {
  test("passes the body through to the service and returns the created service", async () => {
    // Arrange
    createMock.mockResolvedValue(sampleService);
    const requestBody = {
      name: "Example",
      mark: "EX",
      hue: "sapphire",
      host: "example.com",
      url: "https://example.com",
      ws: "default",
    };

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      }),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toEqual(sampleService);
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining(requestBody),
    );
  });

  test("maps BadRequestError (e.g. unknown workspace id) to a 400", async () => {
    // Arrange
    createMock.mockRejectedValue(
      new BadRequestError("Unknown workspace id: bogus"),
    );

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Example",
          mark: "EX",
          hue: "sapphire",
          host: "example.com",
          url: "https://example.com",
          ws: "bogus",
        }),
      }),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(400);
    expect(body).toEqual({ message: "Unknown workspace id: bogus" });
  });
});

describe("PUT /services/:id", () => {
  test("updates and returns the service", async () => {
    // Arrange
    updateMock.mockResolvedValue(sampleService);
    const requestBody = {
      name: "Renamed",
      mark: "EX",
      hue: "sapphire",
      host: "example.com",
      url: "https://example.com",
      ws: "default",
    };

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      }),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toEqual(sampleService);
    expect(updateMock).toHaveBeenCalledWith(
      "1",
      expect.objectContaining(requestBody),
    );
  });

  test("maps NotFoundError to a 404", async () => {
    // Arrange
    updateMock.mockRejectedValue(new NotFoundError("Service not found"));

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/missing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Example",
          mark: "EX",
          hue: "sapphire",
          host: "example.com",
          url: "https://example.com",
          ws: "default",
        }),
      }),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(404);
    expect(body).toEqual({ message: "Service not found" });
  });
});

describe("POST /services/probe", () => {
  test("passes the url through to ProbeService and returns the result", async () => {
    // Arrange
    const probeResult = {
      ms: 42,
      statusCode: 200,
      title: "Example",
      embeddable: true,
      suggestedTarget: "frame",
    };
    probeMock.mockResolvedValue(probeResult);

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://example.com" }),
      }),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toEqual(probeResult);
    expect(probeMock).toHaveBeenCalledWith("https://example.com");
  });
});

describe("DELETE /services/:id", () => {
  test("deletes and returns the service", async () => {
    // Arrange
    deleteMock.mockResolvedValue(sampleService);

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/1", { method: "DELETE" }),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toEqual(sampleService);
  });
});

describe("DELETE /services", () => {
  test("deletes every requested service and returns the list", async () => {
    // Arrange
    deleteManyMock.mockResolvedValue([sampleService]);

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: ["1"] }),
      }),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toEqual([sampleService]);
    expect(deleteManyMock).toHaveBeenCalledWith(["1"]);
  });

  test("maps NotFoundError to a 404", async () => {
    // Arrange
    deleteManyMock.mockRejectedValue(
      new NotFoundError("Service(s) not found: bogus"),
    );

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: ["bogus"] }),
      }),
    );

    // Assert
    expect(response.status).toBe(404);
  });
});

describe("PATCH /services/reorder", () => {
  test("reorders and returns the service list", async () => {
    // Arrange
    reorderMock.mockResolvedValue([sampleService]);

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/reorder", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: "default", ids: ["1"] }),
      }),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(200);
    expect(body).toEqual([sampleService]);
    expect(reorderMock).toHaveBeenCalledWith("default", ["1"]);
  });

  test("maps BadRequestError to a 400", async () => {
    // Arrange
    reorderMock.mockRejectedValue(
      new BadRequestError(
        "ids must be exactly this workspace's existing service ids",
      ),
    );

    // Act
    const response = await servicesController.handle(
      new Request("http://localhost/services/reorder", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: "default", ids: ["bogus"] }),
      }),
    );
    const body = await response.json();

    // Assert
    expect(response.status).toBe(400);
    expect(body).toEqual({
      message: "ids must be exactly this workspace's existing service ids",
    });
  });
});
