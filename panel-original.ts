import { getQqBotDelegatedOriginal, registerQqBotDelegatedOriginal, type QqBotOriginalContext } from "../../lib/adapters/qqbot-delegated-original.ts";
import { matchesScopedBusinessIdentity, type ScopedBusinessIdentity } from "../../lib/scoped-business-identity.ts";
import { protocolConversationKey } from "../../lib/adapters/optional-protocol.ts";
import type { ProtocolDeliveredReceipt, MessageEvent } from "../../lib/messages.ts";
import { delegatedPanelOriginalGrant, type DelegatedPanelOriginalContext } from '../../lib/delegated-panel-original.ts';
import { createTranslator as createTextTranslator } from "../../packages/i18n/index.ts";
import messageCatalog from "./i18n/zh-CN.json";
const $t = createTextTranslator("starrail", messageCatalog.messages);
import { MAX_PROFILE_ID, type createProfileStore } from "@lotus-yunzai/account";
import type { CommandReply, MessageFallbackContext } from "../../lib/commands.ts";
import { readStarRailOriginalSettings } from "./panel-original-config.ts";
import { isStarRailPanelPhoto, readStarRailPanelPhoto, type StarRailPanelPhoto } from "./panel-card.ts";
import { matchesStarRailTraceOwner, starRailTraceOwner, type StarRailTraceOwner } from "./panel-trace-refresh.ts";

const lifetime = 3600;
const capacity = 1024;
const configRoot = new URL("../../", import.meta.url);
type Context = QqBotOriginalContext & DelegatedPanelOriginalContext & Partial<Pick<MessageFallbackContext, "self_id" | "user_id" | "group_id" | "isDelegated" |
  "reply_id" | "message" | "lookupReply" | "privateCredentialSignal" | "groupOriginalSignal" | "inlineImageByteLimit" | "isBotMaster">> & {
    readonly profileOwner?: ScopedBusinessIdentity;
    readonly protocolMessage?: MessageEvent["protocolMessage"];
    readonly adapter?: string;
    readonly message_type?: string;
  };
type Binding = StarRailTraceOwner & { readonly profileId: number };
type Receipt = { readonly delegatedActor?: number; readonly binding: Binding; readonly photo: StarRailPanelPhoto; readonly expiresAt: number };
type Storage = { get(key: string): Promise<unknown>; set(key: string, value: string, seconds: number): Promise<unknown> };

export function starRailOriginalCommand(message: string) {
  if (/^(?:\*|#星铁)原图$/u.test(message)) return "explicit";
  if (/^#?原图$/u.test(message)) return "shared";
}

function positive(value: number | undefined): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function opaqueSession(context: Context) {
  const scope = context.profileOwner, message = context.protocolMessage;
  if (!message || !matchesScopedBusinessIdentity(scope, message) || context.isDelegated) return;
  return { scope, message };
}
function key(context: Context, id: string | number | undefined) {
  if (context.profileOwner !== undefined) {
    const session = opaqueSession(context);
    if (!session || typeof id !== "string" || !id.length || id.length > 4096) return;
    return JSON.stringify(["starrail-panel-original", session.scope.realmKey, session.scope.owner, session.scope.conversationKey, session.message.actor, id]);
  }
  const grant = delegatedPanelOriginalGrant(context);
  const { adapter = "onebot", self_id: bot, message_type: chat, group_id: group } = context;
  const user = grant?.actor ?? context.user_id;
  if ((context.isDelegated && !grant) || !positive(bot) || !positive(user) || (adapter !== "onebot" && adapter !== "milky") ||
      (chat !== "group" && chat !== "private")) return;
  const peer = chat === "group" ? group : user;
  const number = typeof id === "string" && /^-?(?:0|[1-9]\d{0,15})$/u.test(id) ? Number(id) : id;
  if (!positive(peer) || typeof number !== "number" || !Number.isSafeInteger(number) ||
      (adapter === "onebot" ? number === 0 || number < -2_147_483_648 || number > 2_147_483_647 : number < 0)) return;
  return `lotus-yunzai:starrail-panel-original:${adapter}:${bot}:${chat}:${peer}:${user}:${number}`;
}

function validReceipt(receipt: Partial<Receipt> | undefined, now: number) {
  return (receipt?.delegatedActor === undefined || positive(receipt.delegatedActor)) && receipt?.binding && positive(receipt.binding.profileId) && receipt.binding.profileId <= MAX_PROFILE_ID &&
    typeof receipt.expiresAt === "number" && receipt.expiresAt > now && receipt.expiresAt <= now + lifetime * 1000 &&
    isStarRailPanelPhoto(receipt.photo);
}

export function createStarRailPanelOriginals(profiles: Pick<ReturnType<typeof createProfileStore>, "requestContext" | "savedRole">,
  lifecycle: AbortSignal, { root = configRoot, now = Date.now, readPicture = readStarRailPanelPhoto, storage }: {
    readonly root?: URL;
    readonly now?: () => number;
    readonly readPicture?: (photo: StarRailPanelPhoto, signal: AbortSignal) => Promise<Uint8Array | undefined>;
    readonly storage?: Storage;
  } = {}) {
  const recent = new Map<string, Receipt>();

  function remember(location: string, receipt: Receipt) {
    recent.delete(location);
    recent.set(location, receipt);
    if (recent.size > capacity) recent.delete(recent.keys().next().value!);
  }

  async function receive(location: string) {
    const cached = recent.get(location);
    if (cached && validReceipt(cached, now())) return cached;
    recent.delete(location);
    try {
      const raw = await storage?.get(location);
      if (typeof raw !== "string" || Buffer.byteLength(raw) > 2048) return;
      const receipt = JSON.parse(raw) as Receipt | undefined;
      if (receipt && validReceipt(receipt, now())) {
        remember(location, receipt);
        return receipt;
      }
    } catch {}
  }

  return {
    async delivered(context: Context, confirmed: number | ProtocolDeliveredReceipt, binding: Binding, photo: StarRailPanelPhoto) {
      if(context.profileOwner && context.isDelegated && typeof confirmed === "object" && context.profileOwner.store === profiles && isStarRailPanelPhoto(photo)) {
        await registerQqBotDelegatedOriginal(context, confirmed, {game:"sr",owner:binding.qq,profileId:binding.profileId,uid:binding.uid,region:binding.region,gameBiz:binding.gameBiz},async purposeContext=>{
          const purpose=getQqBotDelegatedOriginal(purposeContext,profiles);
          if(!purpose || purpose.game!=="sr" || purpose.owner!==binding.qq || purpose.profileId!==binding.profileId || purpose.uid!==binding.uid || purpose.region!==binding.region || purpose.gameBiz!==binding.gameBiz)return;
          const active=AbortSignal.any([lifecycle,purpose.signal]);
          const verify=async()=>{
            active.throwIfAborted();await purpose.verify();
            const role=await profiles.savedRole(binding.qq,binding.profileId,"sr");
            const account=await profiles.requestContext(binding.qq,binding.profileId,"sr");
            if(!matchesStarRailTraceOwner(binding,starRailTraceOwner(account,role)))throw new DOMException("original-owner-changed","AbortError");
            await purpose.verify();active.throwIfAborted();
          };
          try{
            await verify();const config=await readStarRailOriginalSettings(root);
            if(!config.starrailOriginalEnabled)return $t("panel-original.text_b4da83e66b");
            const file=await readPicture(photo,active);await verify();if(!file)return;
            if(purposeContext.inlineImageByteLimit!==undefined && file.byteLength>purposeContext.inlineImageByteLimit)return $t("panel-original.text_3ee1886cbe");
            const message={type:"image",file} as const;
            return config.starrailOriginalRecall ? {type:"recallable",message,seconds:config.starrailOriginalRecallSeconds} : message;
          }catch{return;}
        },{lifetimeMs:lifetime*1000});
        return;
      }
      const session = context.profileOwner !== undefined ? opaqueSession(context) : undefined;
      if (context.profileOwner !== undefined && (!session || typeof confirmed !== "object" ||
          confirmed.conversationKey !== session.scope.conversationKey || protocolConversationKey(confirmed) !== session.scope.conversationKey ||
          confirmed.actor !== session.message.actor || session.scope.store !== profiles)) return;
      const location = key(context, typeof confirmed === "object" ? confirmed.id : confirmed);
      const owner = session?.scope.owner ?? String(context.user_id);
      if (!location || lifecycle.aborted || owner !== binding.qq || !isStarRailPanelPhoto(photo)) return;
      const grant = delegatedPanelOriginalGrant(context);
      const receipt = { ...(grant && { delegatedActor: grant.actor }), binding, photo, expiresAt: now() + lifetime * 1000 };
      remember(location, receipt);
      await storage?.set(location, JSON.stringify(receipt), lifetime).catch(() => undefined);
    },
    async reply(context: Context): Promise<CommandReply | undefined> {
      const opaque = context.profileOwner !== undefined ? opaqueSession(context) : undefined;
      if (context.profileOwner !== undefined && (!opaque || opaque.scope.store !== profiles)) return;
      const session = opaque?.scope.signal ?? (context.message_type === "group" ? context.groupOriginalSignal : context.privateCredentialSignal);
      if (context.isDelegated || !session || session.aborted || lifecycle.aborted || (!opaque && !context.lookupReply)) return;
      const active = AbortSignal.any([lifecycle, session]);
      const location = key(context, opaque?.message.replyTo ?? context.reply_id);
      const references = Array.isArray(context.message) ? context.message.filter(part => part.type === "reply") : [];
      if (!location || (!opaque && (references.length !== 1 || String(references[0]?.id) !== String(context.reply_id)))) return;
      try {
        const receipt = await receive(location);
        if (!receipt || active.aborted || String(receipt.delegatedActor ?? receipt.binding.qq) !== (opaque?.scope.owner ?? String(context.user_id))) return;
        const quote = !opaque ? await context.lookupReply!() : undefined;
        if (!opaque && (!quote || quote.user_id !== context.self_id || quote.message.filter(part => part.type === "image").length !== 1)) return;
        const config = await readStarRailOriginalSettings(root);
        if (!config.starrailOriginalEnabled && (opaque ? !opaque.scope.allows("game-settings") : context.isBotMaster?.(context.user_id!) !== true)) return $t("panel-original.text_b4da83e66b");
        const { binding } = receipt;
        async function stillOwned() {
          active.throwIfAborted();
          if (opaque) await opaque.scope.verify();
          const role = await profiles.savedRole(binding.qq, binding.profileId, "sr");
          const account = await profiles.requestContext(binding.qq, binding.profileId, "sr");
          const owner = starRailTraceOwner(account, role);
          return !active.aborted && (!opaque || opaque.scope.current()) && owner && matchesStarRailTraceOwner(owner, binding);
        }
        if (!await stillOwned()) return;
        const file = await readPicture(receipt.photo, active);
        if (!file || !await stillOwned()) return;
        if (context.inlineImageByteLimit !== undefined && file.byteLength > context.inlineImageByteLimit) return $t("panel-original.text_3ee1886cbe");
        const message = { type: "image", file } as const;
        const seconds = config.starrailOriginalRecall ? config.starrailOriginalRecallSeconds : 0;
        return seconds ? { type: "recallable", message, seconds } : message;
      } catch { return; }
    },
  };
}
