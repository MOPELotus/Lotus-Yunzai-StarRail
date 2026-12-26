import { expect, test } from "bun:test";
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import example from "../team-engine/native/enemy/fixtures/example.json";
import { readStarRailEnemyAbility } from "../team-enemy-ability.ts";

async function fixture(run: (root: string, directory: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "lotus-sr-enemy-ability-"));
  const directory = join(root, "enemy-abilities");
  await mkdir(directory);
  try { await run(root, directory); }
  finally { await rm(root, { recursive: true, force: true }); }
}

test("local model selection reads a bounded deployer JSON bundle and rejects unsupported tasks", () => fixture(async (_root, directory) => {
  await writeFile(join(directory, "model-3.json"), JSON.stringify(example));
  expect(await readStarRailEnemyAbility("model-3", { directory })).toEqual(example);
  await expect(readStarRailEnemyAbility("missing", { directory })).rejects.toMatchObject({ code: "missing", id: "missing" });
  const unsupported = structuredClone(example);
  unsupported.sources.abilities.TrainingStrike.OnStart.push({ $type: "RPG.GameCore.UnknownMechanism" } as never);
  await writeFile(join(directory, "unsupported.json"), JSON.stringify(unsupported));
  await expect(readStarRailEnemyAbility("unsupported", { directory })).rejects.toMatchObject({ code: "unsupported" });
  await expect(readStarRailEnemyAbility("model-3", { directory, signal: AbortSignal.abort("fixture-cancelled") }))
    .rejects.toBe("fixture-cancelled");
}));

test("model readers reject paths, URLs, symlinks, hardlinks and non-file entries without fallback", () => fixture(async (root, directory) => {
  for (const id of ["", "../outside", "my.model", "models/one", "a\\b", "https://fixture.invalid/one", "MODEL", "a".repeat(65)]) {
    await expect(readStarRailEnemyAbility(id, { directory })).rejects.toMatchObject({ code: "invalid" });
  }
  const outside = join(root, "outside.json");
  await writeFile(outside, JSON.stringify(example));
  await symlink(outside, join(directory, "symlink.json"));
  await link(outside, join(directory, "hardlink.json"));
  await mkdir(join(directory, "folder.json"));
  for (const id of ["symlink", "hardlink", "folder"]) {
    await expect(readStarRailEnemyAbility(id, { directory })).rejects.toMatchObject({ code: "unreadable" });
  }
  const redirected = join(root, "redirected");
  await symlink(directory, redirected);
  await expect(readStarRailEnemyAbility("symlink", { directory: redirected })).rejects.toMatchObject({ code: "unreadable" });
}));

test("model input remains JSON data with strict shape, UTF-8 and size bounds", () => fixture(async (_root, directory) => {
  for (const [id, bytes] of [
    ["large", " ".repeat(512 * 1024 + 1)], ["empty", ""], ["syntax", "{"],
    ["null", "null"], ["array", "[]"], ["object", "{}"], ["script", "export default {}"],
    ["utf8", Buffer.from([0xff, 0xfe, 0x7b, 0x7d])],
  ] as const) {
    await writeFile(join(directory, `${id}.json`), bytes);
    await expect(readStarRailEnemyAbility(id, { directory })).rejects.toMatchObject({ code: "unreadable" });
  }
}));
