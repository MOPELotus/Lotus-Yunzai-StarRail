import { readTheme } from "../panel-card.ts";
import { resolveStarRailCharacter } from "../rank-statistics.ts";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfileStore } from "@lotus-yunzai/account";
import { issueScopedBusinessIdentity } from "../../../lib/scoped-business-identity.ts";
import { lockFile } from "../../../lib/file-lock.ts";
import { createModule } from "../index.ts";

test("private module entry routes opaque actors and rejects a different or revoked capability before dispatch", async () => {
  const directory = await mkdtemp(join(tmpdir(), "sr-scoped-routing-"));
  const active = new AbortController();
  const issue = (char: string) => {
    const owner = `qqbot_${char.repeat(64)}`;
    const store = createProfileStore(join(directory, char), { scopedOwner: owner, current: () => !active.signal.aborted });
    return issueScopedBusinessIdentity({ realmKey: "f".repeat(64), principal: char.repeat(64), conversationKey: "fixture-channel",
      authRevision: "fixture-v1", permissions: char === "a" ? ["game-settings"] : [], store, storageOwnerKey: owner, dataRoot: join(directory, char, "data"),
      current: () => !active.signal.aborted, signal: active.signal });
  };
  try {
    const scope = issue("a"), other = issue("b");
    const module = createModule({ profileScope: scope, lockFile, signal: active.signal });
    const context = { profileOwner: scope, normalizedMessage: "#星铁抽卡帮助", message_type: "group", reply: () => true };
    expect(await module.fallback("#星铁抽卡帮助", context)).toContain("https://www.lotusshared.cn/yunzai/");
    expect(await module.fallback("#星铁抽卡帮助", { ...context, profileOwner: other })).toBeUndefined();
    const aliasMessage = "*别名设置 希儿 ScopeOnlySeele";
    expect(await module.fallback(aliasMessage, { ...context, normalizedMessage: aliasMessage })).toContain("已添加");
    const aliasRoot = join(scope.dataRoot, "starrail", "configuration");
    expect((await readTheme(undefined, { aliasRoot })).customAliases.get("scopeonlyseele")).toBe("希儿");
    expect((await resolveStarRailCharacter("ScopeOnlySeele", aliasRoot))?.id).toBe(1102);
    expect(await resolveStarRailCharacter("ScopeOnlySeele", join(other.dataRoot, "starrail", "configuration"))).toBeUndefined();
    expect(await module.fallbackFeatures({ ...context, profileOwner: other })).toEqual([]);
    expect(await module.fallback("#星铁抽卡帮助", { ...context, profileOwner: undefined, user_id: 42 })).toBeUndefined();
    scope.abort();
    expect(await module.fallback("#星铁抽卡帮助", context)).toBeUndefined();
    await module.dispose();
  } finally { active.abort(); await rm(directory, { recursive: true, force: true }); }
});
