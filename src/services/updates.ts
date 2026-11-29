export const GITHUB_RELEASES_URL = "https://github.com/Duck-dev-05/Eventops/releases";
const LATEST_RELEASE_API = "https://api.github.com/repos/Duck-dev-05/Eventops/releases/latest";

export interface LatestRelease {
  version: string;
  name: string;
  url: string;
}

function parseVersion(version: string): { numbers: number[]; prerelease: string[] } | null {
  const match = version.trim().replace(/^v/i, "").match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return { numbers: match.slice(1, 4).map(Number), prerelease: match[4] ? match[4].split(".") : [] };
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const installed = parseVersion(current);
  if (!next || !installed) return false;

  for (let index = 0; index < 3; index += 1) {
    if (next.numbers[index] !== installed.numbers[index]) return next.numbers[index] > installed.numbers[index];
  }
  if (!next.prerelease.length || !installed.prerelease.length) return !next.prerelease.length && installed.prerelease.length > 0;
  for (let index = 0; index < Math.max(next.prerelease.length, installed.prerelease.length); index += 1) {
    const left = next.prerelease[index];
    const right = installed.prerelease[index];
    if (left === undefined || right === undefined) return right === undefined;
    if (left === right) continue;
    const leftNumber = /^\d+$/.test(left) ? Number(left) : null;
    const rightNumber = /^\d+$/.test(right) ? Number(right) : null;
    if (leftNumber !== null && rightNumber !== null) return leftNumber > rightNumber;
    if (leftNumber !== null) return false;
    if (rightNumber !== null) return true;
    return left > right;
  }
  return false;
}

export async function fetchLatestRelease(fetcher: typeof fetch = fetch): Promise<LatestRelease | null> {
  const response = await fetcher(LATEST_RELEASE_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub update check failed (HTTP ${response.status}).`);

  const payload: unknown = await response.json();
  if (!payload || typeof payload !== "object") throw new Error("GitHub returned an invalid release response.");
  const release = payload as Record<string, unknown>;
  if (typeof release.tag_name !== "string" || !parseVersion(release.tag_name)) {
    throw new Error("The latest GitHub release has an invalid version tag.");
  }

  let url = GITHUB_RELEASES_URL;
  if (typeof release.html_url === "string") {
    try {
      const candidate = new URL(release.html_url);
      if (candidate.protocol === "https:" && candidate.hostname === "github.com" && candidate.pathname.startsWith("/Duck-dev-05/Eventops/releases/")) {
        url = candidate.href;
      }
    } catch {
      // Fall back to the repository's releases page for malformed release URLs.
    }
  }

  return {
    version: release.tag_name.replace(/^v/i, ""),
    name: typeof release.name === "string" && release.name.trim() ? release.name : `EventOps ${release.tag_name}`,
    url,
  };
}
