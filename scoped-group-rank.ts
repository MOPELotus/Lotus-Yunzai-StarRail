import type { QqBotGroupProfile } from "../../lib/adapters/qqbot-group-profiles.ts";
import type { ScopedStarRailOfficialResult } from "./scoped-group-official.ts";
import type { ScopedBusinessIdentity } from "../../lib/scoped-business-identity.ts";
import { isScopedBusinessIdentity } from "../../lib/scoped-business-identity.ts";
import type { QqBotGroupProfileProvider } from "../../lib/adapters/qqbot-group-profiles.ts";
import { renderRankPages } from "../../lib/rank-pages.ts";
import { fetchStarRailShowcase, showcaseTarget } from "./panel-showcase.ts";
import { readShowcaseSettings } from "./panel-showcase-config.ts";
import { readTheme, readPanelDamageMetadata, scorePanelAvatarRelics, readPanelRankAvatar } from "./panel-card.ts";
import { hasPersonalDamage, readStarRailPersonalDamage } from "./panel-damage.ts";
import { starRailRelicAffixScores } from "./relic-score.ts";
import { renderStarRailRelicRank, relicRankCoverageText, relicRankLabels, type RelicRankRow } from "./group-relic-rank-card.ts";
import type { resolveStarRailRelicRank } from "./group-relic-rank.ts";
import type { PanelAvatar, PanelSnapshot } from "./panel-model.ts";

class ScopedGroupRankDisabled extends Error {}

type Command = NonNullable<Awaited<ReturnType<typeof resolveStarRailRelicRank>>>;
export function createScopedStarRailGroupRank(scope: ScopedBusinessIdentity, provider: QqBotGroupProfileProvider, signal: AbortSignal, options: {
  readOfficial?: (entry: QqBotGroupProfile, signal: AbortSignal) => Promise<ScopedStarRailOfficialResult>;
  readEnabled?: () => Promise<boolean>;
  fetchShowcase?: typeof fetchStarRailShowcase; readServer?: () => Promise<string | import("./panel-showcase.ts").ShowcaseSettings>;
  readRankTheme?: typeof readTheme; render?: (...args: Parameters<typeof renderStarRailRelicRank>) => Promise<{readonly png:Uint8Array}|undefined>;
  scoreDamage?: (avatar: PanelAvatar, theme: Awaited<ReturnType<typeof readTheme>>) => Promise<number | undefined>;
  renderStrongest?: (snapshot: PanelSnapshot, avatar: PanelAvatar, theme: Awaited<ReturnType<typeof readTheme>>, signal: AbortSignal, limit?: number, builtIn?: boolean) => Promise<{png:Uint8Array}|undefined>;
} = {}) {
  const active = AbortSignal.any([signal, scope.signal]);
  const verify = async () => {
    active.throwIfAborted();
    if (!isScopedBusinessIdentity(scope) || provider.conversationKey !== scope.conversationKey) throw new TypeError("scoped-group-rank-identity-invalid");
    await scope.verify(); await provider.verify(); active.throwIfAborted();
    if (options.readEnabled && !await options.readEnabled()) throw new ScopedGroupRankDisabled("scoped-group-rank-disabled");
  };
  return async (command: Command, inlineImageByteLimit?: number) => {
    try { await verify(); } catch (error) {
      if (error instanceof ScopedGroupRankDisabled) return "当前会话的星铁群排行已关闭。";
      throw error;
    }
    const requestedMetric = command.character && command.metric === "damage" && !hasPersonalDamage(String(command.character.id)) ? "mark" : command.metric;
    const profiles = await provider.list("sr", { signal: active });
    await verify();
    if (!profiles) return "当前协议未能取得实时群成员。";
    const unique = new Map<string, typeof profiles[number]>();
    for (const entry of profiles) {
      if (!entry.current() || !/^[a-f0-9]{64}$/u.test(entry.principal) || !/^[1-9]\d{8,9}$/u.test(entry.role.uid) ||
          !["hkrpg_cn", "hkrpg_global"].includes(entry.role.gameBiz)) continue;
      const key = `${entry.role.gameBiz}:${entry.role.region}:${entry.role.uid}`;
      if (!unique.has(key)) unique.set(key, entry);
    }
    if (!unique.size) return "本群暂无已绑定的星铁角色。";
    if (unique.size > 10000) throw new RangeError("scoped-group-rank-limit");
    const [theme, server] = await Promise.all([(options.readRankTheme ?? readTheme)(), (options.readServer ?? readShowcaseSettings)()]);
    const coverage: {source:"public-showcase"|"official-public"|"mixed";officialRead?:number;showcaseRead?:number;registered:number;scored:number;notListed:number;failed:number} = {source: "public-showcase", registered: unique.size, scored: 0, notListed: 0, failed: 0};
    type Scored = { row: RelicRankRow; snapshot: PanelSnapshot; avatar: PanelAvatar; entry: typeof profiles[number] };
    const values: Scored[] = [];
    const canonical = (id: string) => Number(id) >= 8002 && Number(id) <= 8018 && Number(id) % 2 === 0 ? String(Number(id)-1) : id;
    const deadline = Date.now() + 45_000;
    let unqueried = 0, officialRead = 0, showcaseRead = 0;
    const pending = unique.values();
    async function worker() {
    for (const entry of pending) {
      if (Date.now() >= deadline) { coverage.failed++; unqueried++; continue; }
      await verify(); await entry.verify();
      try {
        const requestSignal = AbortSignal.any([active, AbortSignal.timeout(Math.max(1, Math.min(10_000, deadline - Date.now())))]);
        const official = await options.readOfficial?.(entry, requestSignal);
        let snapshot: PanelSnapshot;
        if (official?.kind === "not-listed") { coverage.notListed++; continue; }
        if (official?.kind === "failed" && !official.fallback) { coverage.failed++; continue; }
        if (official?.kind === "snapshot") { snapshot = official.snapshot; officialRead++; }
        else {
          const target = showcaseTarget(entry.role, server);
          snapshot = await (options.fetchShowcase ?? fetchStarRailShowcase)(target, requestSignal);
          if (snapshot.source !== target.provider) throw new Error("showcase-source-changed");
          showcaseRead++;
        }
        await verify(); await entry.verify();
        if (snapshot.uid !== entry.role.uid) throw new Error("showcase-role-changed");
        const avatars = snapshot.avatars.filter(avatar => !command.character || canonical(avatar.id) === canonical(String(command.character.id)));
        const counts = new Map<string,number>();
        for (const avatar of avatars) counts.set(canonical(avatar.id), (counts.get(canonical(avatar.id)) ?? 0)+1);
        let scored = false;
        for (const avatar of avatars) {
          if (counts.get(canonical(avatar.id)) !== 1) continue;
          const metric = requestedMetric === "damage" && !hasPersonalDamage(canonical(avatar.id)) ? "mark" : requestedMetric;
          const relics = await scorePanelAvatarRelics(avatar, theme);
          const mark = relics.score?.incomplete === 0 ? Number(relics.score.mark) : NaN;
          let score: number|undefined;
          if (metric === "damage") {
            if (options.scoreDamage) score = await options.scoreDamage(avatar, theme);
            else {
              const metadata = await readPanelDamageMetadata(avatar, theme);
              const damage = metadata && readStarRailPersonalDamage(avatar, metadata).damage;
              score = damage?.rows[damage.selected]?.average;
            }
          } else if (Number.isFinite(mark) && mark > 0 && mark <= 420 && relics.score) score = metric === "mark" ? mark : starRailRelicAffixScores(relics.score)[metric];
          if (score === undefined || !Number.isFinite(score) || score <= 0) continue;
          const presentation = await readPanelRankAvatar(avatar, theme).catch(() => undefined);
          values.push({row:{uid:snapshot.uid,characterId:avatar.id,characterName:avatar.name,score,grade:relics.score?.markClass ?? "",metric,presentation},snapshot,avatar,entry});
          scored = true;
        }
        if (scored) coverage.scored++; else coverage.notListed++;
      } catch { active.throwIfAborted(); coverage.failed++; }
    }
    }
    await Promise.all(Array.from({length:Math.min(3,unique.size)},worker));
    await verify();
    for (const entry of unique.values()) await entry.verify();
    if(options.readOfficial) { coverage.source = officialRead && showcaseRead ? "mixed" : showcaseRead ? "public-showcase" : "official-public"; coverage.officialRead=officialRead; coverage.showcaseRead=showcaseRead; }
    const summary = [provider.membership?.kind === "guild" ? "成员范围为频道服务器，未核实各成员的当前频道访问权限。" : "", !provider.complete ? "成员范围不完整，仅统计当前接口可见成员。" : "", unqueried ? `本轮达到读取时限，${unqueried} 个角色未查询，计入未完成。` : ""].filter(Boolean).join(" ") || undefined;
    let selected = values;
    if (!command.character) {
      const winners = new Map<string,Scored>();
      for (const value of values) if ((winners.get(canonical(value.avatar.id))?.row.score ?? -Infinity) < value.row.score) winners.set(canonical(value.avatar.id),value);
      selected = [...winners.values()];
    }
    selected.sort((a,b)=>command.character ? b.row.score-a.row.score || b.row.uid.localeCompare(a.row.uid) : a.row.uid.localeCompare(b.row.uid) || Number(a.row.characterId)-Number(b.row.characterId));
    if (!selected.length) return `暂无可评分的公开展示角色。${relicRankCoverageText(coverage)}${summary ?? ""}`;
    if (command.character && command.strongest && options.renderStrongest) {
      const lead = selected[0]!;
      const image = await options.renderStrongest(lead.snapshot,lead.avatar,theme,active,inlineImageByteLimit,true);
      await verify(); await lead.entry.verify();
      if (image) return summary ? { type: "forward" as const, nodes: [relicRankCoverageText(coverage) + " " + summary, {type:"image" as const,file:image.png}] } : {type:"image" as const,file:image.png};
    }
    const pages = await renderRankPages(selected.map(value=>value.row),(rows,pagination)=>(options.render ?? renderStarRailRelicRank)(command.character,rows,undefined,inlineImageByteLimit,coverage,requestedMetric,summary ? {title:`${command.character?.name ?? "全群"}${relicRankLabels[requestedMetric]}排行`,summary: relicRankCoverageText(coverage) + " · " + summary} : undefined,undefined,active,pagination),active);
    await verify(); for (const entry of unique.values()) await entry.verify();
    return pages ?? selected.map((value,index)=>`${index+1}. ${value.avatar.name} · UID ${value.row.uid} · ${value.row.score.toFixed(1)}`).join("\n");
  };
}
