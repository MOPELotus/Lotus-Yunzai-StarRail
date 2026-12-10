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
    return issueScopedBusinessIdentity({ protocolActor: "fixture-user", realmKey: "f".repeat(64), principal: char.repeat(64), conversationKey: "fixture-channel",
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

test("personal module routes reach the opaque archive without numeric QQ or network access", async () => {
  const { ProfileError } = await import("@lotus-yunzai/account");
  const directory = await mkdtemp(join(tmpdir(), "sr-scoped-entries-"));
  const active = new AbortController(), owner = `qqbot_${"c".repeat(64)}`;
  const reads: string[] = [];
  const read = async (who: string) => { reads.push(who); throw new ProfileError("missing", "synthetic missing"); };
  const store = { requestSelectedContext: read, requestContext: read, savedRole: read, loginIdentity: read } as unknown as ReturnType<typeof createProfileStore>;
  const scope = issueScopedBusinessIdentity({ protocolActor: "fixture-user", realmKey: "f".repeat(64), principal: "c".repeat(64), conversationKey: "fixture-channel",
    authRevision: "fixture-v1", store, storageOwnerKey: owner, dataRoot: directory, current: () => !active.signal.aborted, signal: active.signal });
  const module = createModule({ profileScope: scope, lockFile, signal: active.signal, hoyoTransport: async () => { throw new Error("unexpected network"); } });
  const routes = ["*角色", "*技能", "*卡片", "*混沌", "*虚构", "*末日", "*异相仲裁", "*货币战争", "*模拟宇宙", "*充值记录", "*月收入", "*在线时长", "*面板", "*希儿面板", "*更新面板", "#星铁抽卡记录", "#星铁逐抽记录", "#星铁更新抽卡记录", "#星铁抽卡链接", "*队伤 飞霄 托帕"];
  try {
    for (const message of routes) {
      const before = reads.length;
      const reply = await module.fallback(message, { profileOwner: scope, normalizedMessage: message, message_type: "private", reply() {} });
      expect(reply, message).toBeDefined();
      expect(reads.length, message).toBeGreaterThan(before);
      expect(reads.at(-1), message).toBe(owner);
    }
  } finally { active.abort(); await module.dispose(); await rm(directory, { recursive: true, force: true }); }
});
