/**
 * Codex's view of its manifest catalog. Codex discovers models from its app
 * server, so the manifest only describes models already present in the response.
 *
 * @module provider/codexModelCatalog
 */
import type { ProviderOptionDescriptor, ServerProviderModel } from "@upcode/contracts";
import * as ModelCatalog from "@upcode/provider-core/server/ModelCatalog";
import type { ServerProviderDraft } from "@upcode/provider-core/server/snapshotProbe";
import { codexModelFamily, createModelCapabilities } from "@upcode/shared/model";

/** Dated Codex builds match their base model's catalog entry. */
const CODEX_MATCHING: ModelCatalog.CatalogMatching = { family: codexModelFamily };

/**
 * Context-window sizes UPCode offers for Codex models. Codex's `model/list` reports
 * no window size, so the choice is ours: the value travels to the thread as
 * `model_context_window` and Codex uses it for token accounting and automatic
 * compaction. `default` omits the override and leaves Codex's own value alone,
 * which is always the safe pick for a model we do not know.
 *
 * Order is narrowest to widest. A value wider than the model's real cap only
 * makes Codex compact too late, so keep the ladder conservative.
 */
const CODEX_CONTEXT_WINDOW_CHOICES: ReadonlyArray<{ id: string; label: string }> = [
  { id: "272k", label: "272k" },
  { id: "400k", label: "400k" },
  { id: "1m", label: "1M" },
];

const CODEX_CONTEXT_WINDOW_DEFAULT_ID = "default";

function codexContextWindowDescriptor(): ProviderOptionDescriptor {
  return {
    id: "contextWindow",
    label: "Context Window",
    type: "select",
    options: [
      { id: CODEX_CONTEXT_WINDOW_DEFAULT_ID, label: "Auto", isDefault: true },
      ...CODEX_CONTEXT_WINDOW_CHOICES.map((choice) => ({ ...choice })),
    ],
  };
}

/**
 * Adds the context-window choice to every model Codex discovers. Custom models
 * are user-authored slugs with unknown windows, so they keep whatever the user
 * configured and never inherit Codex's ladder.
 */
function applyCodexContextWindowChoices(
  models: ReadonlyArray<ServerProviderModel>,
): ReadonlyArray<ServerProviderModel> {
  return models.map((model) => {
    if (model.isCustom) return model;
    const optionDescriptors = model.capabilities?.optionDescriptors ?? [];
    if (optionDescriptors.some((descriptor) => descriptor.id === "contextWindow")) return model;
    return {
      ...model,
      capabilities: createModelCapabilities({
        optionDescriptors: [...optionDescriptors, codexContextWindowDescriptor()],
      }),
    };
  });
}

/** Reclassifies a Codex snapshot draft's models against its catalog. */
export function applyCodexModelCatalog(
  draft: ServerProviderDraft,
  catalog: ModelCatalog.ProviderCatalog | undefined,
): ServerProviderDraft {
  return {
    ...draft,
    models: applyCodexContextWindowChoices(
      ModelCatalog.classifyCatalogModels(draft.models, catalog, CODEX_MATCHING),
    ),
  };
}
