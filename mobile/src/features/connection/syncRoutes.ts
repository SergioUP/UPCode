import {
  type ConnectionCatalogEntry,
  connectionRouteId,
  connectionRoutes,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import { syncConnectionId } from "@t3tools/shared/remote";

// The catalog survives interruptions between registering a route and saving the account's ids.
export function syncRouteIds(
  entries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>,
  origin: string,
) {
  const ids = new Set<EnvironmentId>();
  for (const [id, entry] of entries) {
    const expected = syncConnectionId(id, origin);
    if (connectionRoutes(entry).some((route) => connectionRouteId(route.target) === expected)) {
      ids.add(id);
    }
  }
  return ids;
}
