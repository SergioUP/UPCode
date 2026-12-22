import {
  pullRequestHostOf,
  type PullRequestRef,
  type RepositoryIdentity,
  SourceControlProviderKind,
  type ThreadPullRequestKey,
} from "@upcode/contracts";
import {
  canonicalRepositoryKey,
  sourceControlRepositorySelector,
} from "@upcode/shared/sourceControl";
import { normalizeThreadPullRequestKey } from "@upcode/shared/threadPullRequests";

function isAzureProjectHost(host: string, identity: RepositoryIdentity): boolean {
  const candidate = host.toLowerCase();
  if (candidate === pullRequestHostOf(identity, SourceControlProviderKind.make("azure-devops"))) {
    return true;
  }
  // The legacy hostname embeds the organization that the modern URL puts in its first segment.
  const [authority, organization] = canonicalRepositoryKey(
    identity.canonicalKey.toLowerCase(),
  ).split("/");
  return (
    authority === "dev.azure.com" &&
    !!organization &&
    (candidate === authority || candidate === `${organization}.visualstudio.com`)
  );
}

/** Convert checkout-scoped references to the host-level identity used by linked threads. */
export function pullRequestSyncKey(
  reference: PullRequestRef,
  identity?: RepositoryIdentity | null,
): ThreadPullRequestKey | null {
  if (identity?.provider === "azure-devops" && !reference.repository.includes("/")) {
    if (
      reference.repository.toLowerCase() !==
        sourceControlRepositorySelector(identity)?.toLowerCase() ||
      (reference.host !== undefined && !isAzureProjectHost(reference.host, identity))
    )
      return null;
    const [host, ...repository] = identity.canonicalKey.split("/");
    if (!host || repository.length === 0) return null;
    return normalizeThreadPullRequestKey({
      host,
      repository: repository.join("/"),
      number: reference.number,
    });
  }
  const host =
    reference.host ??
    (identity
      ? pullRequestHostOf(identity, identity.provider as SourceControlProviderKind)
      : undefined);
  return host === undefined
    ? null
    : normalizeThreadPullRequestKey({
        host,
        repository: reference.repository,
        number: reference.number,
      });
}
