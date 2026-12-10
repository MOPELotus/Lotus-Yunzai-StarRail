import type { GameRole, ProfileRequestContext } from "@lotus-yunzai/account";
import { MAX_PROFILE_ID, ProfileError } from "@lotus-yunzai/account";
import { GameRecordRequestError, HoyoRequestError } from "@lotus-yunzai/hoyo-client";
import type { ScopedBusinessIdentity } from "../../lib/scoped-business-identity.ts";
import { isScopedBusinessIdentity } from "../../lib/scoped-business-identity.ts";
import type { QqBotGroupProfile } from "../../lib/adapters/qqbot-group-profiles.ts";
import { normalizePanel, type PanelSnapshot } from "./panel-model.ts";

export type ScopedStarRailOfficialResult =
  | {readonly kind:"snapshot"; readonly snapshot:PanelSnapshot; readonly source:"official-public"}
  | {readonly kind:"not-listed"}
  | {readonly kind:"failed"; readonly fallback:boolean};
export interface ScopedStarRailPublicClient {
  fetchPublicStarRailPanel(source:ProfileRequestContext, target:Pick<GameRole,"uid"|"region"|"gameBiz">,
    options:{readonly signal?:AbortSignal}):Promise<{readonly revision:string;readonly refreshedCookie?:boolean;readonly avatars:readonly Record<string,unknown>[]} >;
}
/** Only transient transport/server failure permits a separate unauthenticated showcase request. */
export function classifyScopedStarRailOfficialFailure(error:unknown):Exclude<ScopedStarRailOfficialResult,{kind:"snapshot"}> {
  if (error instanceof HoyoRequestError && error.retcode===10102) return {kind:"not-listed"};
  if (error instanceof GameRecordRequestError) return {kind:"failed",fallback:false};
  return {kind:"failed",fallback:error instanceof HoyoRequestError &&
    (error.code==="transport" || error.code==="http" && (error.status??0)>=500)};
}
export function createScopedStarRailOfficialReader(scope:ScopedBusinessIdentity, client:ScopedStarRailPublicClient,
  {resolveCallerProfile=async()=>1}:{readonly resolveCallerProfile?:()=>Promise<number>}={}) {
  return async(entry:QqBotGroupProfile,signal:AbortSignal):Promise<ScopedStarRailOfficialResult>=>{
    const verifyAuthority=async()=>{
      signal.throwIfAborted();
      if(!isScopedBusinessIdentity(scope))throw new TypeError("scoped-group-official-authority");
      await scope.verify();await entry.verify();signal.throwIfAborted();
    };
    await verifyAuthority();
    const profileId=await resolveCallerProfile();
    await verifyAuthority();
    if(!Number.isSafeInteger(profileId)||profileId<1||profileId>MAX_PROFILE_ID)throw new TypeError("scoped-group-official-profile");
    let caller:ProfileRequestContext;
    try{caller=await scope.store.requestSelectedContext(scope.owner,profileId,"sr");}
    catch(error){
      await verifyAuthority();
      // No official request was made: a missing local caller archive does not restrict public showcase queries.
      return {kind:"failed",fallback:error instanceof ProfileError && ["missing","login-required","role-missing"].includes(error.code)};
    }
    await verifyAuthority();
    if(caller.game!=="sr" || !["hkrpg_cn","hkrpg_global"].includes(caller.role.gameBiz) || !["hkrpg_cn","hkrpg_global"].includes(entry.role.gameBiz)) return {kind:"failed",fallback:false};
    // No applicable official caller: an independent anonymous showcase may still be public.
    if(caller.role.gameBiz!==entry.role.gameBiz || (caller.role.gameBiz === "hkrpg_global") !== Boolean(caller.international)) return {kind:"failed",fallback:true};
    // Cookie-authenticated self reads can expose private full rosters, even through a public-target endpoint.
    // All roles proven to belong to the caller account use the independent anonymous showcase instead.
    const sameRole=(role:Pick<GameRole,"uid"|"region"|"gameBiz">)=>role.uid===entry.role.uid && role.gameBiz===entry.role.gameBiz;
    const ownedTarget=async(revision:string)=>{
      if(sameRole(caller.role))return true;
      const catalog=await scope.store.roleCatalog(scope.owner,profileId,{ownedOnly:true});
      await verifyAuthority();
      if(catalog.revision!==revision)throw new HoyoRequestError("profile-changed","group-caller-catalog-changed");
      return catalog.catalog.sr.some(sameRole);
    };
    if(await ownedTarget(caller.revision))return {kind:"failed",fallback:true};
    let expectedRevision=caller.revision;
    const accountIdentity=(source:ProfileRequestContext)=>JSON.stringify([source.qq,source.profileId,source.account.stuid,source.account.ltuid,source.account.mid,source.international?.accountId,source.international?.realm]);
    const initialIdentity=accountIdentity(caller);
    const verify=async()=>{
      await verifyAuthority();
      if(await resolveCallerProfile()!==profileId)throw new HoyoRequestError("profile-changed","group-caller-profile-changed");
      const current=await scope.store.requestSelectedContext(scope.owner,profileId,"sr");
      if(current.revision!==expectedRevision || accountIdentity(current)!==initialIdentity || current.role.uid!==caller.role.uid || current.role.region!==caller.role.region || current.role.gameBiz!==caller.role.gameBiz)
        throw new HoyoRequestError("profile-changed","group-caller-role-changed");
      if(await ownedTarget(expectedRevision))throw new HoyoRequestError("profile-changed","group-target-became-owned");
      await verifyAuthority();
    };
    await verify();
    try{
      const result=await client.fetchPublicStarRailPanel(caller,entry.role,{signal});
      if(result.revision!==caller.revision && result.refreshedCookie!==true)throw new HoyoRequestError("profile-changed","group-caller-revision-changed");
      expectedRevision=result.revision;
      await verify();
      // Public target snapshot is ephemeral: no owner archive/cache writes occur here.
      const snapshot={...normalizePanel(entry.role.uid,result.avatars),source:caller.role.gameBiz==="hkrpg_global" ? "hoyolab" as const : "miyoushe" as const};
      await verify();
      return {kind:"snapshot",snapshot,source:"official-public"};
    }catch(error){await verify();return classifyScopedStarRailOfficialFailure(error);}
  };
}
