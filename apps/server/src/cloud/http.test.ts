import * as NodeServices from "@effect/platform-node/NodeServices";
import { EnvironmentHttpApi } from "@upcode/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Layer from "effect/Layer";
import * as Etag from "effect/http/Etag";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as AuthHttp from "../auth/http.ts";
import { UpcodeSync } from "./UpcodeSync.ts";
import * as ConnectHttp from "./http.ts";

class ConnectTestApi extends HttpApi.make("environment").add(EnvironmentHttpApi.groups.connect) {}

const requestLegacyRoute = async (path: string) => {
  const layerRoutes = HttpApiBuilder.layer(ConnectTestApi).pipe(
    Layer.provide(ConnectHttp.layer),
    Layer.provide(Layer.mock(UpcodeSync)({})),
    Layer.provide(AuthHttp.layerAuthenticatedAuth),
    Layer.provide(Layer.mock(EnvironmentAuth.EnvironmentAuth)({})),
    Layer.provideMerge(
      HttpPlatform.layer.pipe(
        Layer.provideMerge(NodeServices.layer),
        Layer.provideMerge(Etag.layerWeak),
      ),
    ),
  );
  const { handler, dispose } = HttpRouter.toWebHandler(layerRoutes, {
    disableLogger: true,
  });
  try {
    const response = await handler(
      new Request("http://127.0.0.1" + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proof: "proof" }),
      }),
    );
    return { status: response.status, body: (await response.json()) as unknown };
  } finally {
    await dispose();
  }
};

describe("retired Connect endpoints", () => {
  it.each([
    "/api/upcode-connect/health",
    "/api/upcode-connect/mint-credential",
    "/api/connect/mint-credential",
  ])("rejects %s without contacting the managed relay", async (path) => {
    expect(await requestLegacyRoute(path)).toMatchObject({
      status: 403,
      body: { _tag: "EnvironmentHttpForbiddenError" },
    });
  });
});
