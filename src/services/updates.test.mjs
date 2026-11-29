import test from "node:test";
import assert from "node:assert/strict";
import { fetchLatestRelease, isNewerVersion } from "./updates.ts";

test("update comparison handles releases and prereleases", () => {
  assert.equal(isNewerVersion("v0.2.0", "0.1.2"), true);
  assert.equal(isNewerVersion("0.1.3", "0.1.2"), true);
  assert.equal(isNewerVersion("0.1.2", "0.1.2"), false);
  assert.equal(isNewerVersion("0.1.2-beta.2", "0.1.2-beta.1"), true);
  assert.equal(isNewerVersion("0.1.2", "0.1.2-beta.1"), true);
  assert.equal(isNewerVersion("0.1.2-beta.1", "0.1.2"), false);
  assert.equal(isNewerVersion("invalid", "0.1.2"), false);
});

test("latest release parser accepts the repository release URL", async () => {
  const release = await fetchLatestRelease(async () => new Response(JSON.stringify({
    tag_name: "v0.2.0",
    name: "EventOps 0.2.0",
    html_url: "https://github.com/Duck-dev-05/Eventops/releases/tag/v0.2.0",
  }), { status: 200 }));
  assert.deepEqual(release, {
    version: "0.2.0",
    name: "EventOps 0.2.0",
    url: "https://github.com/Duck-dev-05/Eventops/releases/tag/v0.2.0",
  });
});

test("latest release parser safely handles no release and invalid payloads", async () => {
  assert.equal(await fetchLatestRelease(async () => new Response(null, { status: 404 })), null);
  await assert.rejects(
    fetchLatestRelease(async () => new Response(JSON.stringify({ tag_name: "latest" }), { status: 200 })),
    /invalid version tag/,
  );
});
