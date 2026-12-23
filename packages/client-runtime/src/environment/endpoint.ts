import { syncBasePath } from "@upcode/shared/remote";
export * from "@upcode/shared/advertisedEndpoint";

export const environmentEndpointUrl = (httpBaseUrl: string, pathname: string): string => {
  const url = new URL(httpBaseUrl);
  url.pathname = syncBasePath(url) + pathname.replace(/^\//, "");
  url.search = "";
  url.hash = "";
  return url.toString();
};
