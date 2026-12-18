import { Action, ActionPanel, List, Icon } from "@raycast/api";
import { useCachedPromise, withCache } from "@raycast/utils";
import { preparedPersonalAccessToken, baseApiUrl } from "./preferences";
import { AdoGitrepostitoriesResponse } from "./types";
import { useMemo } from "react";

const fetchRepositories = withCache(
  async (url: string, headers: HeadersInit) => {
    const response = await fetch(url, { headers });

    if (!response.ok) {
      throw new Error(`Azure DevOps returned ${response.status}`);
    }

    return (await response.json()) as AdoGitrepostitoriesResponse;
  },
  { maxAge: 60_000 },
);

export default () => {
  const headers = useMemo(
    () => ({ Accept: "application/json", Authorization: `Basic ${preparedPersonalAccessToken()}` }),
    [],
  );
  const { data, isLoading } = useCachedPromise(
    fetchRepositories,
    [`${baseApiUrl()}/_apis/git/repositories?api-version=1.0`, headers],
    { keepPreviousData: true },
  );

  return (
    <List isLoading={isLoading}>
      {data?.value
        .filter((repository) => !repository.isDisabled)
        .map((repository) => (
          <List.Item
            key={repository.id}
            title={repository.name}
            subtitle={repository.project.name}
            accessories={[{ text: repository.defaultBranch?.replace("refs/heads/", ""), icon: Icon.Code }]}
            actions={
              <ActionPanel>
                <Action.OpenInBrowser title="Open in Browser" url={repository.webUrl} />
                <Action.CopyToClipboard
                  title="Copy Repository URL"
                  content={repository.webUrl}
                  icon={Icon.CopyClipboard}
                  shortcut={{ modifiers: ["cmd"], key: "." }}
                />
                <Action.CopyToClipboard
                  title="Copy Git SSH URL"
                  content={repository.sshUrl}
                  icon={Icon.CodeBlock}
                  shortcut={{ modifiers: ["cmd"], key: "s" }}
                />
                <Action.CopyToClipboard
                  title="Copy Git Remote URL"
                  content={repository.remoteUrl}
                  icon={Icon.CopyClipboard}
                  shortcut={{ modifiers: ["cmd"], key: "g" }}
                />
              </ActionPanel>
            }
          />
        ))}
    </List>
  );
};
