import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  buildConnectCliClerkAuthorizeUrl,
  connectCliSignInRedirectUrl,
  hasConnectCliAuthConfig,
} from "./connectCliAuth";

// Any pk_test_* key decodes to <base64 hostname>.clerk.accounts.dev.
const TEST_PUBLISHABLE_KEY = `pk_test_${btoa("witty-mole-42.clerk.accounts.dev$")}`;

describe("connectCliAuth", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("ignores legacy OAuth configuration and never redirects to Clerk", () => {
    vi.stubEnv("VITE_CLERK_PUBLISHABLE_KEY", TEST_PUBLISHABLE_KEY);
    vi.stubEnv("VITE_CLERK_JWT_TEMPLATE", "upcode-relay");
    vi.stubEnv("VITE_UPCODE_RELAY_URL", "https://relay.example.com");
    vi.stubEnv("VITE_CLERK_CLI_OAUTH_CLIENT_ID", "oauthapp_123");
    expect(hasConnectCliAuthConfig()).toBe(false);
    const request = { state: "state-1", challenge: "challenge-1", loopbackPort: 34338 };
    expect(buildConnectCliClerkAuthorizeUrl(request)).toBeNull();
    const local = "https://example.test/connect";
    expect(connectCliSignInRedirectUrl(request, local)).toBe(local);
  });

  it("returns null when the CLI OAuth client id is not configured", () => {
    vi.stubEnv("VITE_CLERK_PUBLISHABLE_KEY", TEST_PUBLISHABLE_KEY);
    expect(
      buildConnectCliClerkAuthorizeUrl({
        state: "state-1",
        challenge: "challenge-1",
        loopbackPort: 34338,
      }),
    ).toBeNull();
  });

  it("falls back to the current URL when the authorize URL cannot be built", () => {
    vi.stubEnv("VITE_CLERK_PUBLISHABLE_KEY", TEST_PUBLISHABLE_KEY);

    const connectUrl =
      "https://app.upcode.codes/connect#state=state-1&challenge=challenge-1&port=34338";
    expect(
      connectCliSignInRedirectUrl(
        { state: "state-1", challenge: "challenge-1", loopbackPort: 34338 },
        connectUrl,
      ),
    ).toBe(connectUrl);
  });
});
