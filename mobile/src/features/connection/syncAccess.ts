import type { Session } from "./syncSession";

export function accessHeaders(access: Session["access"]): Record<string, string> {
  if (!access) return {};
  return {
    "CF-Access-Client-Id": access.clientId,
    "CF-Access-Client-Secret": access.clientSecret,
  };
}

// A shared network runtime also handles direct pairings, other servers and arbitrary media.
export function routeAccess(url: string, session: Session | null | undefined) {
  if (!session?.access || session.expires <= Date.now()) return;
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return;
  }
  if (target.protocol === "wss:") target.protocol = "https:";
  if (
    target.protocol !== "https:" ||
    target.origin !== session.origin ||
    target.username ||
    target.password ||
    !/^\/sync\/[a-f0-9]{64}\//.test(target.pathname)
  )
    return;
  return session.access;
}

// Accept the portable Access text file. Do not expose its contents in validation errors.
export function parseAccessProfile(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length !== 3 || !lines[0]) throw Error("Invalid profile");
  const url = new URL(lines[0]);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error("Invalid server");
  const field = (name: string) => {
    const matches = lines
      .slice(1)
      .map((line) => line.split(/\s*[:=]\s*/))
      .filter((parts) => parts.length === 2 && parts[0]?.toLowerCase() === name);
    const value = matches[0]?.[1];
    if (matches.length !== 1 || !value || !/^[a-zA-Z0-9._-]{16,256}$/.test(value))
      throw Error("Invalid Access credential");
    return value;
  };
  return {
    origin: url.origin,
    clientId: field("cf-access-client-id"),
    clientSecret: field("cf-access-client-secret"),
  };
}

export const defaultSyncOrigin = "https://upcode-sync.serguialescloud.dev";

export function parseLinkCode(raw: string) {
  const match = /^(?:upcode-link:v1:)?([A-HJ-NP-Z2-9]{4})[ -]?([A-HJ-NP-Z2-9]{4})$/i.exec(
    raw.trim(),
  );
  return match ? (match[1]! + match[2]!).toUpperCase() : null;
}
