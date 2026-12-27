import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createExecuteHereFixture } from "../../../test/helpers/qqbot-execute-here.ts";
import { createQqBotDelegatedOriginalRegistry } from "../../../lib/adapters/qqbot-delegated-original.ts";
import { qqBotProfilePrincipal } from "../../../lib/adapters/qqbot-profiles.ts";
import { matchesQqBotDelegatedOriginalBinding } from "../../../lib/adapters/qqbot-execute.ts";
import type { ProtocolDeliveredReceipt } from "../../../lib/messages.ts";
import { createStarRailPanelOriginals } from "../panel-original.ts";
import { starRailTraceOwner } from "../panel-trace-refresh.ts";

const picture = Uint8Array.of(31, 41);
const photo = { root: "gallery", path: ["希儿", "原图.png"], sha256: "a".repeat(64) } as const;

async function fixture() {
  const stop = new AbortController();
  let now = 1_000, reads = 0, callbacks = 0, privateRoot = "", bindingApproved = false;
  let duringRead: (() => Promise<void>) | undefined;
  const originals = createQqBotDelegatedOriginalRegistry({ signal: stop.signal, clock: () => now });
  const f = await createExecuteHereFixture({ originals, game: "sr", queryCommand: "#星铁希儿面板", clock: () => now,
    async query(context) {
      const scope = context.profileOwner!;
      privateRoot = scope.dataRoot;
      const source = await scope.store.requestContext(scope.owner, 1, "sr");
      const binding = { ...starRailTraceOwner(source, source.role)!, profileId: 1 };
      const reader = createStarRailPanelOriginals(scope.store, scope.signal, {
        root: pathToFileURL(scope.dataRoot + "/"),
        async readPicture(selected) { expect(selected).toEqual(photo); reads++; await duringRead?.(); return picture; },
      });
      return { type: "protocol-delivery", message: { type: "image", file: Uint8Array.of(1) }, async onDelivered(receipt: ProtocolDeliveredReceipt) {
        callbacks++;
        const current = { ...context, normalizedMessage: "#星铁希儿面板" };
        bindingApproved = matchesQqBotDelegatedOriginalBinding(current, { game: "sr", owner: binding.qq,
          profileId: binding.profileId, uid: binding.uid, region: binding.region, gameBiz: binding.gameBiz });
        await reader.delivered(current, { ...receipt, id: "forged-receipt" }, binding, photo);
        await reader.delivered(current, receipt, { ...binding, uid: "700000099" }, photo);
        await reader.delivered(current, receipt, binding, { ...photo, sha256: "invalid" });
        await reader.delivered(current, receipt, binding, photo);
      } };
    },
  });
  return { ...f, originals, get reads() { return reads; }, get callbacks() { return callbacks; },
    get bindingApproved() { return bindingApproved; },
    get networkRequests() { return f.networkRequests; },
    async configure(settings: Record<string, unknown>) {
      await mkdir(join(privateRoot, "config"), { recursive: true });
      await writeFile(join(privateRoot, "config/global.yaml"), Bun.YAML.stringify({ starrail: settings }));
    },
    duringRead(action: () => Promise<void>) { duringRead = action; },
    advance(milliseconds: number) { now += milliseconds; },
    async revoke() { await f.profiles(f.privateB, `#解除关联 ${qqBotProfilePrincipal(f.sourceB)}`, f.signal, async () => ({ status: "accepted" })); },
    async close() { originals.close(); stop.abort(); await f.close(); },
  };
}

test("same-conversation delegated StarRail originals require the real receipt and original actor", async () => {
  const f = await fixture();
  try {
    await f.consent(); await f.deliver(f.sourceA, f.command, "b");
    expect(f.bindingApproved).toBe(true);
    expect(f.callbacks).toBe(1); expect(f.reads).toBe(0); expect(f.imageSends()).toHaveLength(1);
    expect(await f.requestOriginal(f.sourceA, "forged-receipt")).toBe(false);
    expect(await f.requestOriginal(f.sourceB)).toBe(false);
    expect(await f.requestOriginal({ ...f.sourceA, actor: "outsider" })).toBe(false);
    expect(await f.requestOriginal({ ...f.sourceA, conversation: { ...f.sourceA.conversation, id: "other-group" } })).toBe(false);
    expect(await f.requestOriginal({ ...f.sourceA, scope: { ...f.sourceA.scope, instance: "other-instance" } })).toBe(false);
    expect(f.reads).toBe(0); expect(f.imageSends()).toHaveLength(1);
    expect(await f.requestOriginal()).toBe(true);
    expect(f.reads).toBe(1); expect(f.imageSends()).toHaveLength(2);
    expect(f.imageSends().at(-1)?.parts).toContainEqual({ type: "image", bytes: picture, name: "image.bin" });
    expect(f.networkRequests).toBe(0);
  } finally { await f.close(); }
}, 30_000);

test("delegated StarRail original keeps the game switch and byte limit without adding account requests", async () => {
  const f = await fixture();
  try {
    await f.consent(); await f.deliver(f.sourceA, f.command, "b");
    await f.configure({ original_pic: false, back_call_original_pic: false });
    expect(await f.requestOriginal()).toBe(true); expect(f.reads).toBe(0); expect(f.imageSends()).toHaveLength(1);
    expect(f.sends.at(-1)?.parts).toContainEqual({ type: "text", text: expect.stringContaining("功能已关闭") });
    await f.configure({ original_pic: true, back_call_original_pic: false });
    f.setInlineImageByteLimit(1);
    expect(await f.requestOriginal()).toBe(true); expect(f.reads).toBe(1); expect(f.imageSends()).toHaveLength(1);
    expect(f.sends.at(-1)?.parts).toContainEqual({ type: "text", text: expect.stringContaining("超过") });
    f.setInlineImageByteLimit(undefined);
    expect(await f.requestOriginal()).toBe(true); expect(f.reads).toBe(2); expect(f.imageSends()).toHaveLength(2);
    expect(f.networkRequests).toBe(0);
  } finally { await f.close(); }
}, 30_000);

test("delegated StarRail original stops when target authority is revoked before or during the image read", async () => {
  const before = await fixture();
  try {
    await before.consent(); await before.deliver(before.sourceA, before.command, "b"); await before.revoke();
    expect(await before.requestOriginal()).toBe(false); expect(before.reads).toBe(0); expect(before.imageSends()).toHaveLength(1);
    expect(before.networkRequests).toBe(0);
  } finally { await before.close(); }
  const during = await fixture();
  try {
    await during.consent(); await during.deliver(during.sourceA, during.command, "b");
    during.duringRead(during.revoke);
    expect(await during.requestOriginal()).toBe(true); expect(during.reads).toBe(1); expect(during.imageSends()).toHaveLength(1);
    expect(during.networkRequests).toBe(0);
  } finally { await during.close(); }
}, 30_000);

test("StarRail original continuation never extends the approved five-minute delegation lifetime", async () => {
  const f = await fixture();
  try {
    await f.consent(); await f.deliver(f.sourceA, f.command, "b"); f.advance(300_001);
    expect(await f.requestOriginal()).toBe(false); expect(f.reads).toBe(0); expect(f.imageSends()).toHaveLength(1);
    expect(f.networkRequests).toBe(0);
  } finally { await f.close(); }
}, 30_000);

test("delegated StarRail originals preserve the configured provider recall callback", async () => {
  const f = await fixture();
  try {
    await f.consent(); await f.deliver(f.sourceA, f.command, "b");
    await f.configure({ original_pic: true, back_call_original_pic: true, back_call_original_pic_time: 1 });
    expect(await f.requestOriginal()).toBe(true); expect(f.imageSends()).toHaveLength(2);
    const receipt = f.imageSends().at(-1)?.receipt;
    if (receipt?.status !== "accepted") throw Error("expected accepted original-image receipt");
    const id = receipt.messageId;
    expect(id).toBeDefined();
    await Bun.sleep(1_100);
    expect(f.recallCalls).toEqual([id!]); expect(f.networkRequests).toBe(0);
  } finally { await f.close(); }
}, 30_000);

test("StarRail revocation after the original read suppresses the actual provider send", async () => {
  const f = await fixture();
  try {
    await f.consent(); await f.deliver(f.sourceA, f.command, "b");
    await f.configure({ original_pic: true, back_call_original_pic: false });
    f.setBeforeReply(async body => {
      if (typeof body === "object" && !Array.isArray(body) && "type" in body && body.type === "image") await f.revoke();
    });
    expect(await f.requestOriginal()).toBe(true); expect(f.reads).toBe(1); expect(f.imageSends()).toHaveLength(1);
    expect(f.networkRequests).toBe(0);
  } finally { await f.close(); }
}, 30_000);
