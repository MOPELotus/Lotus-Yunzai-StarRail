import { expect, test } from "bun:test";
import { createModule } from "../index.ts";
import { matchStarRailLedger } from "../ledger-command.ts";
import { matchStarRailPayLog } from "../pay-log-command.ts";
import catalog from "../i18n/zh-CN.json";

test("pay-log module dispatch keeps the existing currency ledger and routes new help without account access", async () => {
  const controller = new AbortController();
  const module = createModule({ signal: controller.signal, lockFile: async () => ({ close() {} }),
    hoyoTransport: async () => { throw new Error("unexpected-network"); } });
  const context = (normalizedMessage: string) => ({ user_id: 42, self_id: 99, message_type: "private",
    privateCredentialSignal: controller.signal, normalizedMessage, reply() {} });
  try {
    for (const message of ["#星铁充值记录", "*充值记录6", "#星铁充值记录 档案2"]) {
      expect(matchStarRailPayLog(message)).toBeUndefined();
      expect(matchStarRailLedger(message)?.kind).toBe("dreams");
    }
    expect(await module.fallbackFeatures(context("#星铁充值记录"))).toEqual([catalog.messages["index.text_c0370c0de7"]]);
    expect(await module.fallbackFeatures(context("#星铁消费记录"))).toEqual([catalog.messages["index.pay-log"]]);
    const help = "#星铁消费记录帮助";
    expect(await module.fallback(help, context(help))).toBe("https://www.lotusshared.cn/yunzai/");
    const update = "#星铁更新消费记录";
    expect(await module.fallback(update, { ...context(update), isDelegated: true })).toBeTruthy();
  } finally {
    controller.abort();
    await module.dispose();
  }
});
