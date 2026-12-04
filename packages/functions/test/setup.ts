import { vi } from "vitest";

vi.mock("sst", () => ({
  Resource: {
    Connections: { name: "test-table" },
    CloudflareTurnKeyId: { value: "key-id" },
    CloudflareTurnApiToken: { value: "api-token" },
  },
}));
