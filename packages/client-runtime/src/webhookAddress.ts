import type { ScheduledTaskWebhookEndpoint } from "@upcode/contracts";
import { syncBasePath } from "@upcode/shared/remote";
import { isLocalLoopbackHost } from "@upcode/shared/hostClassification";

export interface WebhookAddress {
  /** The URL to give a sender, or the bare path when no address is known. */
  readonly address: string;
  /** Whether `address` is a full URL a sender can call. */
  readonly copyable: boolean;
  /** One line on who can reach `address`; null for a public URL. */
  readonly note: string | null;
}

export function webhookAddress(
  endpoint: ScheduledTaskWebhookEndpoint,
  httpBaseUrl: string | null,
): WebhookAddress {
  if (endpoint.url !== null) {
    return { address: endpoint.url, copyable: true, note: null };
  }
  if (httpBaseUrl === null || syncBasePath(new URL(httpBaseUrl)) !== "/") {
    return {
      address: endpoint.path,
      copyable: false,
      note: "Use this path with an environment address the sender can reach.",
    };
  }
  const url = new URL(endpoint.path, httpBaseUrl);
  return {
    address: url.href,
    copyable: true,
    note: isLocalLoopbackHost(url.hostname)
      ? "Only this computer can call this address."
      : "Works wherever this environment's address is reachable, for example over Tailscale or your own proxy.",
  };
}
