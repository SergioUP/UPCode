import {
  BearerConnectionTarget,
  type ConnectionCatalogEntry,
} from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts";
import { syncConnectionId } from "@t3tools/shared/remote";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";
import { syncRouteIds } from "./syncRoutes";

const id = EnvironmentId.make("desk");
const origin = "https://sync.example";
function route(connectionId: string): ConnectionCatalogEntry {
  return {
    enabled: true,
    target: new BearerConnectionTarget({ environmentId: id, label: "Desk", connectionId }),
    profile: Option.none(),
  };
}

describe("Sync routes", () => {
  it("needs pairing again if only LAN or a different server remains", () => {
    const entry = {
      ...route("lan"),
      alternateRoutes: [route(syncConnectionId(id, "https://other.example"))],
    };
    expect(syncRouteIds(new Map([[id, entry]]), origin).size).toBe(0);
  });

  it("includes a registered backup route for sign-out even before the account ids are saved", () => {
    const entry = { ...route("lan"), alternateRoutes: [route(syncConnectionId(id, origin))] };
    expect([...syncRouteIds(new Map([[id, entry]]), origin)]).toEqual([id]);
  });
});
