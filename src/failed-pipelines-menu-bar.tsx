import { Color, Icon, MenuBarExtra, open } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { baseApiUrl, preparedPersonalAccessToken } from "./preferences";
import { AdoBuildsResponse, AdoProjectResponse, Build } from "./types";

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: "application/json", Authorization: `Basic ${preparedPersonalAccessToken()}` },
  });
  if (!response.ok) {
    throw new Error(`Azure DevOps returned ${response.status}`);
  }
  return (await response.json()) as T;
}

// Latest completed run per pipeline+branch in the window; keep it only if that run failed ("still broken").
export function stillBroken(builds: Build[]): Build[] {
  const latest = new Map<string, Build>();
  for (const build of builds) {
    const key = `${build.definition.id}|${build.sourceBranch}`;
    const seen = latest.get(key);
    if (!seen || build.finishTime > seen.finishTime) {
      latest.set(key, build);
    }
  }
  return [...latest.values()].filter((build) => build.result === "failed");
}

async function fetchFailedBuilds(): Promise<Build[]> {
  const minTime = new Date(Date.now() - WINDOW_MS).toISOString();
  const projects = await getJson<AdoProjectResponse>(`${baseApiUrl()}/_apis/projects?api-version=7.1`);
  const perProject = await Promise.all(
    projects.value.map((project) =>
      getJson<AdoBuildsResponse>(
        `${baseApiUrl()}/${encodeURIComponent(project.name)}/_apis/build/builds?statusFilter=completed&minTime=${minTime}&api-version=7.1`,
      ).then((response) => response.value),
    ),
  );
  return stillBroken(perProject.flat()).sort((left, right) => right.finishTime.localeCompare(left.finishTime));
}

const buildUrl = (build: Build) =>
  `${baseApiUrl()}/${encodeURIComponent(build.project.name)}/_build/results?buildId=${build.id}&view=results`;

export default function Command() {
  const { data = [], isLoading, error } = useCachedPromise(fetchFailedBuilds, [], { keepPreviousData: true });

  const byProject = new Map<string, Build[]>();
  for (const build of data) {
    byProject.set(build.project.name, [...(byProject.get(build.project.name) ?? []), build]);
  }

  return (
    <MenuBarExtra
      isLoading={isLoading}
      icon={
        data.length
          ? { source: Icon.XMarkCircleFilled, tintColor: Color.Red }
          : { source: "Azure-DevOps-black.png", tintColor: Color.PrimaryText }
      }
      title={data.length ? String(data.length) : undefined}
      tooltip="Failed Azure DevOps pipelines"
    >
      {/* Hide cached entries while refreshing so a stale (already fixed) pipeline can't be clicked; icon count stays. */}
      {isLoading && <MenuBarExtra.Item title="Refreshing…" />}
      {!isLoading && error && <MenuBarExtra.Item title={`Error: ${error.message}`} />}
      {!isLoading && !error && data.length === 0 && <MenuBarExtra.Item title="No failed pipelines" />}
      {!isLoading &&
        [...byProject].map(([projectName, builds]) => (
          <MenuBarExtra.Section key={projectName} title={projectName}>
            {builds.map((build) => (
              <MenuBarExtra.Item
                key={build.id}
                icon={{ source: Icon.XMarkCircle, tintColor: Color.Red }}
                title={`${build.definition.name} · ${build.sourceBranch.replace(/^refs\/heads\//, "")}`}
                subtitle={`#${build.buildNumber}`}
                tooltip={build.requestedFor?.displayName}
                onAction={() => open(buildUrl(build))}
              />
            ))}
          </MenuBarExtra.Section>
        ))}
    </MenuBarExtra>
  );
}
