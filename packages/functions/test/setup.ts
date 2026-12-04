import { vi } from "vitest";

vi.mock("sst", () => ({
  Resource: {
    Connections: { name: "test-table" },
    AdminKey: { value: "s3cret-admin-key" },
    Signaling: { managementEndpoint: "https://abc.execute-api.ap-south-1.amazonaws.com/$default" },
    CloudflareTurnKeyId: { value: "key-id" },
    CloudflareTurnApiToken: { value: "api-token" },
  },
}));
