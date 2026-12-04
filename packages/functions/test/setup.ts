import { vi } from "vitest";

vi.mock("sst", () => ({
  Resource: {
    Connections: { name: "test-table" },
    AdminKey: { value: "s3cret-admin-key" },
    CloudflareTurnKeyId: { value: "key-id" },
    CloudflareTurnApiToken: { value: "api-token" },
  },
}));
