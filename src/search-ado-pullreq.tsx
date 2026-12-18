import { Action, ActionPanel, List, Icon, Color } from "@raycast/api";
import { useCachedPromise, withCache } from "@raycast/utils";
import { preparedPersonalAccessToken, baseApiUrl } from "./preferences";
import { AdoPrResponse, AdoPrThreadsResponse, PullRequest } from "./types";
import { useMemo, useRef, useState } from "react";

const fetchPullRequests = withCache(
  async (url: string, requestHeaders: HeadersInit): Promise<AdoPrResponse> => {
    const value: PullRequest[] = [];
    // Page until an empty page: a short page isn't proof of the end if the server caps $top below what we asked.
    for (;;) {
      const response = await fetch(`${url}&$top=100&$skip=${value.length}`, { headers: requestHeaders });

      if (!response.ok) {
        throw new Error(`Azure DevOps returned ${response.status}`);
      }

      const page = (await response.json()) as AdoPrResponse;
      if (page.value.length === 0) {
        return { value };
      }
      value.push(...page.value);
    }
  },
  { maxAge: 30_000 },
);

const getPullRequestIcon = (pullreq: PullRequest) => {
  if (pullreq.isDraft) {
    return { source: Icon.Pencil, tintColor: Color.Red };
  }

  // approved
  if (pullreq.reviewers.some((reviewer) => reviewer.vote === 10)) {
    return { source: Icon.Check, tintColor: Color.Green };
  }

  // approved with suggestions
  if (pullreq.reviewers.some((reviewer) => reviewer.vote === 5)) {
    return { source: Icon.Check, tintColor: Color.Orange };
  }

  // 0 = unapproved
  return { source: "pull-request-open-unread.svg", tintColor: Color.Purple };
};

const getPullRequestUrl = (pullreq: PullRequest) =>
  `${baseApiUrl()}/${pullreq.repository.project.name}/_git/${pullreq.repository.name}/pullrequest/${pullreq.pullRequestId}`;

const getPullRequestSortOrder = (pullreq: PullRequest) => {
  if (pullreq.isDraft) {
    return 2;
  }

  if (pullreq.reviewers.some((reviewer) => reviewer.vote === 10 || reviewer.vote === 5)) {
    return 1;
  }

  return 0;
};

export default () => {
  const headers = useMemo(
    () => ({ Accept: "application/json", Authorization: `Basic ${preparedPersonalAccessToken()}` }),
    [],
  );
  const { data, isLoading } = useCachedPromise(
    fetchPullRequests,
    [`${baseApiUrl()}/_apis/git/pullrequests?api-version=6.0`, headers],
    { keepPreviousData: true },
  );

  const pullRequests = useMemo(() => data?.value ?? [], [data]);

  const [query, setQuery] = useState("");
  const abortable = useRef<AbortController | null>(null);
  const { data: pullRequestsWithActiveComments = {} } = useCachedPromise(
    async (pullRequests: PullRequest[], requestHeaders: HeadersInit) => {
      const entries = await Promise.all(
        pullRequests.map(async (pullreq) => {
          try {
            const response = await fetch(
              `${baseApiUrl()}/${pullreq.repository.project.name}/_apis/git/repositories/${pullreq.repository.id}/pullRequests/${pullreq.pullRequestId}/threads?api-version=7.1`,
              { headers: requestHeaders, signal: abortable.current?.signal },
            );

            if (!response.ok) {
              return [pullreq.pullRequestId, false] as const;
            }

            const threadData = (await response.json()) as AdoPrThreadsResponse;
            return [
              pullreq.pullRequestId,
              threadData.value.some((thread) => !thread.isDeleted && thread.status === "active"),
            ] as const;
          } catch {
            return [pullreq.pullRequestId, false] as const;
          }
        }),
      );

      return Object.fromEntries(entries);
    },
    [pullRequests, headers],
    { initialData: {}, keepPreviousData: true, abortable },
  );

  // Only filter in JS for the `!type term` syntax; otherwise Raycast filters natively
  const searchMatch = query.match(/^!(id|title|repo|user)\s+(.+)/i);
  const searchType = searchMatch?.[1]?.toLowerCase();
  const searchTerm = searchMatch?.[2]?.toLowerCase() ?? "";

  const sortedPRs = useMemo(
    () => [...pullRequests].sort((left, right) => getPullRequestSortOrder(left) - getPullRequestSortOrder(right)),
    [pullRequests],
  );

  const visiblePRs = searchType
    ? sortedPRs.filter((pullreq) => {
        switch (searchType) {
          case "id":
            return pullreq.pullRequestId.toString().includes(searchTerm);
          case "title":
            return pullreq.title.toLowerCase().includes(searchTerm);
          case "repo":
            return pullreq.repository.name.toLowerCase().includes(searchTerm);
          default:
            return pullreq.createdBy.displayName.toLowerCase().includes(searchTerm);
        }
      })
    : sortedPRs;

  return (
    <List isLoading={isLoading} filtering={!searchType} onSearchTextChange={setQuery}>
      {visiblePRs.map((pullreq) => (
        <List.Item
          icon={getPullRequestIcon(pullreq)}
          key={pullreq.pullRequestId}
          title={`${pullreq.pullRequestId} - ${pullreq.title}`}
          subtitle={pullreq.repository.name}
          accessories={[
            ...(pullRequestsWithActiveComments[pullreq.pullRequestId]
              ? [{ icon: { source: Icon.SpeechBubbleActive, tintColor: Color.Orange } }]
              : []),
            {
              tag: pullreq.createdBy.displayName,
              icon: { source: Icon.Person },
            },
          ]}
          keywords={[...pullreq.createdBy.displayName.split(" "), pullreq.repository.name]}
          actions={
            <ActionPanel>
              <Action.OpenInBrowser title="Open in Browser" url={getPullRequestUrl(pullreq)} />
              <Action.CopyToClipboard
                title="Copy Pull Request URL"
                content={getPullRequestUrl(pullreq)}
                icon={Icon.CopyClipboard}
                shortcut={{ modifiers: ["cmd"], key: "." }}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
};
