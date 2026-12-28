import { assert, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { CodexSettings } from "@upcode/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

import {
  checkCodexProviderStatus,
  mapCodexModelCapabilities,
  parseCodexModelListResponse,
} from "./CodexProvider.ts";

it.effect("keeps a successful provider response through slow subprocess cleanup", () =>
  Effect.gen(function* () {
    const closing = yield* Deferred.make<void>();
    const fiber = yield* checkCodexProviderStatus(Schema.decodeSync(CodexSettings)({}), () =>
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() =>
          Deferred.succeed(closing, undefined).pipe(Effect.andThen(Effect.sleep("30 seconds"))),
        );
        return {
          account: { account: { type: "apiKey" }, requiresOpenaiAuth: false },
          version: "0.180.0",
          models: [{ slug: "gpt-test", name: "GPT Test", isCustom: false, capabilities: null }],
          skills: [],
        };
      }),
    ).pipe(Effect.forkScoped);
    yield* Deferred.await(closing);
    yield* TestClock.adjust("30 seconds");
    const result = yield* Fiber.join(fiber);
    assert.equal(result.status, "ready");
    assert.equal(result.models[0]?.slug, "gpt-test");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it("maps current Codex model capability fields", () => {
  const capabilities = mapCodexModelCapabilities({
    additionalSpeedTiers: [],
    defaultReasoningEffort: "super-high",
    description: "Test model",
    displayName: "GPT Test",
    hidden: false,
    id: "gpt-test",
    isDefault: true,
    model: "gpt-test",
    defaultServiceTier: "flex",
    serviceTiers: [
      {
        id: "priority",
        name: "Fast",
        description: "Lower latency responses.",
      },
      {
        id: "flex",
        name: "Flex",
        description: "Lower-cost asynchronous routing.",
      },
    ],
    supportedReasoningEfforts: [
      {
        description: "Maximum reasoning",
        reasoningEffort: "super-high",
      },
    ],
  });

  assert.deepStrictEqual(capabilities.optionDescriptors, [
    {
      id: "reasoningEffort",
      label: "Reasoning",
      type: "select",
      options: [{ id: "super-high", label: "super-high", isDefault: true }],
      currentValue: "super-high",
    },
    {
      id: "serviceTier",
      label: "Service Tier",
      type: "select",
      options: [
        { id: "default", label: "Standard" },
        {
          id: "priority",
          label: "Fast",
          description: "Lower latency responses.",
        },
        {
          id: "flex",
          label: "Flex",
          description: "Lower-cost asynchronous routing.",
          isDefault: true,
        },
      ],
      currentValue: "flex",
    },
  ]);
});

it("uses standard routing when the catalog has no default service tier", () => {
  const capabilities = mapCodexModelCapabilities({
    additionalSpeedTiers: ["fast"],
    defaultReasoningEffort: "medium",
    defaultServiceTier: null,
    description: "Test model",
    displayName: "GPT Test",
    hidden: false,
    id: "gpt-test",
    isDefault: true,
    model: "gpt-test",
    serviceTiers: [
      {
        id: "priority",
        name: "Fast",
        description: "1.5x speed, increased usage",
      },
      {
        id: "ultrafast",
        name: "Ultrafast",
        description: "The fastest available responses for latency-sensitive work.",
      },
    ],
    supportedReasoningEfforts: [],
  });

  assert.deepStrictEqual(capabilities.optionDescriptors, [
    {
      id: "serviceTier",
      label: "Service Tier",
      type: "select",
      options: [
        { id: "default", label: "Standard", isDefault: true },
        {
          id: "priority",
          label: "Fast",
          description: "1.5x speed, increased usage",
        },
        {
          id: "ultrafast",
          label: "Ultrafast",
          description: "Even faster, more expensive",
        },
      ],
      currentValue: "default",
    },
  ]);
});

it("uses the provider's default and omits models marked hidden", () => {
  const reported = {
    additionalSpeedTiers: [],
    defaultReasoningEffort: "high",
    description: "",
    displayName: "A model",
    hidden: false,
    id: "unused-id",
    isDefault: false,
    model: "openai.gpt-6-astra",
    supportedReasoningEfforts: [
      { reasoningEffort: "medium", description: "" },
      { reasoningEffort: "high", description: "" },
    ],
  } as const;
  const models = parseCodexModelListResponse({
    data: [
      reported,
      { ...reported, model: "gateway/another", isDefault: true },
      { ...reported, model: "hidden", hidden: true },
    ],
    nextCursor: null,
  });
  assert.deepStrictEqual(
    models.map(({ slug }) => slug),
    ["openai.gpt-6-astra", "gateway/another"],
  );
  assert.strictEqual(models.find(({ isDefault }) => isDefault)?.slug, "gateway/another");
  const effort = models[0]?.capabilities?.optionDescriptors?.[0];
  assert.strictEqual(effort?.type === "select" ? effort.currentValue : undefined, "high");
});
