import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createProfileStore } from "@lotus-yunzai/account";
import { issueScopedBusinessIdentity } from "../../../lib/scoped-business-identity.ts";
import { protocolConversationKey } from "../../../lib/adapters/optional-protocol.ts";
import { createStarRailPanelOriginals } from "../panel-original.ts";
import { starRailTraceOwner } from "../panel-trace-refresh.ts";

test("opaque original receipt binds provider ID, conversation, actor and live account authority", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sr-opaque-original-"));
  const principal = "a".repeat(64), owner = `qqbot_${principal}`;
  const controller = new AbortController();
  const protocolMessage = { scope: { adapter: "qqbot", instance: "fixture", account: "bot" },
    conversation: { kind: "group" as const, id: "opaque-group" }, actor: "opaque-user", messageId: "request", parts: [], replyTo: "opaque-photo" };
  const conversationKey = protocolConversationKey(protocolMessage);
  const sourceStore = createProfileStore(dir, { scopedOwner: owner, current: () => !controller.signal.aborted });
  const scope = issueScopedBusinessIdentity({ protocolActor: "opaque-user", authRevision: "fixture-auth-v1", realmKey: "b".repeat(64), principal, conversationKey, store: sourceStore,
    dataRoot: dir, storageOwnerKey: owner, current: () => !controller.signal.aborted, signal: controller.signal });
  try {
    await writeFile(join(dir, `${owner}.yaml`), `version: 1\nuser: { qq: '${owner}' }\nprofile: { id: 1 }\naccount:\n  stuid: '12'\n  stoken: fixture\n  cookie: 'account_id=12; cookie_token=fixture'\n  game_roles: { sr: [{ uid: '100000122', region: prod_gf_cn, game_biz: hkrpg_cn }] }\n  current_uid: { sr: '100000122' }\n`);
    const source = await scope.store.requestContext(owner, 1, "sr");
    const binding = { ...starRailTraceOwner(source, source.role)!, profileId: 1 };
    expect(binding.qq).toBe(owner);
    let reads = 0;
    const originals = createStarRailPanelOriginals(scope.store, controller.signal, { root: pathToFileURL(dir + "/"),
      readPicture: async () => { reads++; return new Uint8Array([1]); } });
    const context = { profileOwner: scope, protocolMessage, message_type: "group" };
    const receipt = { ...protocolMessage, id: "opaque-photo", conversationKey };
    const photo = { root: "gallery", path: ["希儿", "原图.png"], sha256: "a".repeat(64) } as const;
    const substituted = { ...context, protocolMessage: { ...protocolMessage, actor: "other-user" } };
    await originals.delivered(substituted, { ...receipt, actor: "other-user" }, binding, photo);
    expect(await originals.reply(substituted)).toBeUndefined();
    expect(reads).toBe(0);
    await originals.delivered(context, { ...receipt, actor: "other-user" }, binding, photo);
    expect(await originals.reply(context)).toBeUndefined();
    await originals.delivered(context, receipt, binding, photo);
    expect(await originals.reply({ ...context, protocolMessage: { ...protocolMessage, actor: "other-user" } })).toBeUndefined();
    expect(await originals.reply({ ...context, protocolMessage: { ...protocolMessage, conversation: { ...protocolMessage.conversation, id: "other-group" } } })).toBeUndefined();
    expect(await originals.reply({ ...context, profileOwner: { ...scope } })).toBeUndefined();
    expect(await originals.reply(context)).toMatchObject({ type: "recallable" });
    expect(reads).toBe(1);
    controller.abort();
    expect(await originals.reply(context)).toBeUndefined();
    expect(reads).toBe(1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
