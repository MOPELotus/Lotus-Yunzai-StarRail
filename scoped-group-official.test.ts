import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createProfileStore, ProfileError } from "../../packages/account/index.ts";
import { HoyoRequestError, GameRecordRequestError } from "../../packages/hoyo-client/index.ts";
import { issueScopedBusinessIdentity } from "../../lib/scoped-business-identity.ts";
import { createScopedStarRailOfficialReader, classifyScopedStarRailOfficialFailure } from "./scoped-group-official.ts";

test("official group target failure classification never bypasses privacy, risk or account policy",()=>{
  expect(classifyScopedStarRailOfficialFailure(new HoyoRequestError("api","private",200,10102))).toEqual({kind:"not-listed"});
  for(const error of [new GameRecordRequestError("fixture","risk","api",200,1034),new HoyoRequestError("api","business",200,-1),new HoyoRequestError("response","uid-mismatch"),new HoyoRequestError("http","denied",403)])
    expect(classifyScopedStarRailOfficialFailure(error)).toEqual({kind:"failed",fallback:false});
  for(const error of [new HoyoRequestError("transport","network"),new HoyoRequestError("http","server",503)])
    expect(classifyScopedStarRailOfficialFailure(error)).toEqual({kind:"failed",fallback:true});
});

async function fixture(prepareError?:ProfileError,extraOwned=false){
  const root=await mkdtemp(join(tmpdir(),"sr-scoped-official-")),principal="a".repeat(64),owner=`qqbot_${principal}`;
  const baseStore=createProfileStore(join(root,"profiles"),{scopedOwner:owner});
  const store=prepareError ? {...baseStore,requestSelectedContext:async()=>{throw prepareError;}} : baseStore;
  const scope=issueScopedBusinessIdentity({protocolActor:"fixture-user",authRevision:"fixture",principal,realmKey:"b".repeat(64),conversationKey:"group:fixture",dataRoot:root,storageOwnerKey:owner,
    store,current:()=>true,signal:new AbortController().signal});
  const slot=await scope.store.openLoginSlot(owner);
  await scope.store.saveLogin(slot,{stuid:"1234567",stoken:"fixture",mid:"fixture",credentials:{cookie:"ltuid=1234567;cookie_token=fixture;ltoken=fixture",stokenCookie:"stuid=1234567;stoken=fixture",ltoken:"fixture"},
    roles:{gs:[],zzz:[],sr:[{uid:"100000101",region:"prod_gf_cn",gameBiz:"hkrpg_cn",nickname:"fixture",chosen:true},...(extraOwned?[{uid:"100000303",region:"prod_gf_cn",gameBiz:"hkrpg_cn",nickname:"other-owned",chosen:false}]:[])]}});
  let valid=true;
  const entry={owner:`qqbot_${"c".repeat(64)}`,principal:"c".repeat(64),profileId:1,roleOwned:false,revision:"member",observedAt:1,
    role:{uid:"100000202",region:"prod_gf_cn",gameBiz:"hkrpg_cn"},current:()=>valid,verify:async()=>{if(!valid)throw new Error("member-rebound");}};
  return {root,scope,entry,revoke:()=>{valid=false;}};
}

test("official public reader uses caller credentials, fixed target and ephemeral normalized snapshot",async()=>{
  const f=await fixture();let requests=0;
  try{
    const reader=createScopedStarRailOfficialReader(f.scope,{fetchPublicStarRailPanel:async(source,target)=>{
      requests++;expect(source.qq).toBe(f.scope.owner);expect(source.role.uid).toBe("100000101");expect(target.uid).toBe("100000202");
      return {revision:source.revision,avatars:[{id:1302,name:"fixture",level:80,rank:1,rarity:5,skills:[],relics:[]}]};
    }});
    expect(await reader(f.entry,f.scope.signal)).toMatchObject({kind:"snapshot",source:"official-public",snapshot:{uid:"100000202",source:"miyoushe",avatars:[{id:"1302"}]}});
    expect(requests).toBe(1);
    expect(await reader({...f.entry,role:{...f.entry.role,gameBiz:"hkrpg_global",region:"prod_official_usa"}},f.scope.signal)).toEqual({kind:"failed",fallback:true});
    expect(requests).toBe(1);
  }finally{await rm(f.root,{recursive:true,force:true});}
});

test("public reader rejects member revocation and caller selection changes during request",async()=>{
  const f=await fixture();let profile=1;
  try{
    const reader=createScopedStarRailOfficialReader(f.scope,{fetchPublicStarRailPanel:async source=>{profile=2;return {revision:source.revision,avatars:[]};}},{resolveCallerProfile:async()=>profile});
    await expect(reader(f.entry,f.scope.signal)).rejects.toThrow("group-caller-profile-changed");
    profile=1;
    const revoked=createScopedStarRailOfficialReader(f.scope,{fetchPublicStarRailPanel:async source=>{f.revoke();return {revision:source.revision,avatars:[]};}});
    await expect(revoked(f.entry,f.scope.signal)).rejects.toThrow("member-rebound");
  }finally{await rm(f.root,{recursive:true,force:true});}
});

test("official reader accepts only explicit same-account Cookie renewal revisions",async()=>{
 const f=await fixture();
 try{
  const reader=createScopedStarRailOfficialReader(f.scope,{fetchPublicStarRailPanel:async source=>{
    await f.scope.store.saveRefreshedCredentials(f.scope.owner,1,source.revision,{cookie:"ltuid=1234567;cookie_token=renewed;ltoken=renewed",ltoken:"renewed"});
    const latest=await f.scope.store.requestSelectedContext(f.scope.owner,1,"sr");
    return {revision:latest.revision,refreshedCookie:true,avatars:[]};
  }});
  expect(await reader(f.entry,f.scope.signal)).toMatchObject({kind:"snapshot",snapshot:{uid:f.entry.role.uid}});
  const bad=createScopedStarRailOfficialReader(f.scope,{fetchPublicStarRailPanel:async()=>({revision:"unannounced-revision",avatars:[]})});
  expect(await bad(f.entry,f.scope.signal)).toEqual({kind:"failed",fallback:false});
 }finally{await rm(f.root,{recursive:true,force:true});}
});


test("missing local caller credentials allow public showcase without making any official request",async()=>{
 for(const code of ["missing","login-required","role-missing","invalid","changed"] as const){
  const f=await fixture(new ProfileError(code,"synthetic-local-state"));let called=0;
  try{
   const reader=createScopedStarRailOfficialReader(f.scope,{fetchPublicStarRailPanel:async()=>{called++;throw new Error("must-not-request");}});
   expect(await reader(f.entry,f.scope.signal)).toEqual({kind:"failed",fallback:["missing","login-required","role-missing"].includes(code)});
   expect(called).toBe(0);
  }finally{await rm(f.root,{recursive:true,force:true});}
 }
});

test("actual official authentication failures never use the local-missing fallback",async()=>{
 const f=await fixture();let called=0;
 try{
  for(const failure of [new GameRecordRequestError("fixture","expired","api",200,10001),new GameRecordRequestError("fixture","account","api",200,10041),new HoyoRequestError("api","not-public",200,10102)]){
   const reader=createScopedStarRailOfficialReader(f.scope,{fetchPublicStarRailPanel:async()=>{called++;throw failure;}});
   expect(await reader(f.entry,f.scope.signal)).toEqual(failure.retcode===10102 ? {kind:"not-listed"} : {kind:"failed",fallback:false});
  }
  expect(called).toBe(3);
 }finally{await rm(f.root,{recursive:true,force:true});}
});

test("same-realm overseas public panels retain HoYoLAB and never send overseas credentials to domestic targets", async () => {
  const f = await fixture();
  try {
    const base = await f.scope.store.requestSelectedContext(f.scope.owner, 1, "sr");
    const overseas = { ...base, role: { ...base.role, uid: "600000101", region: "prod_official_asia", gameBiz: "hkrpg_global" },
      international: { cookie: "ltuid_v2=81;ltoken_v2=fixture", passportCookie: "", language: "zh-cn", deviceId: "fixture-device", accountId: "81", realm: "SG", game: "sr" } } as typeof base;
    const scope = issueScopedBusinessIdentity({ protocolActor: "fixture-user", authRevision: "fixture-os", principal: f.scope.principal,
      realmKey: f.scope.realmKey, conversationKey: f.scope.conversationKey, dataRoot: f.root, storageOwnerKey: f.scope.owner,
      store: { ...f.scope.store, requestSelectedContext: async () => overseas }, current: () => f.scope.current(), signal: f.scope.signal });
    let requests = 0;
    const reader = createScopedStarRailOfficialReader(scope, { fetchPublicStarRailPanel: async (caller, target) => {
      requests++; expect(caller.international?.accountId).toBe("81"); expect(caller.role.uid).toBe("600000101");
      expect(target.uid).toBe("700000202");
      return { revision: caller.revision, avatars: [] };
    } });
    expect(await reader({ ...f.entry, role: { uid: "700000202", region: "prod_official_eur", gameBiz: "hkrpg_global" } }, scope.signal))
      .toMatchObject({ kind: "snapshot", source: "official-public", snapshot: { uid: "700000202", source: "hoyolab" } });
    expect(await reader(f.entry, scope.signal)).toEqual({ kind: "failed", fallback: true });
    expect(requests).toBe(1);
  } finally { f.scope.abort(); await rm(f.root, { recursive: true, force: true }); }
});

test("legacy overseas role metadata without usable overseas credentials stays on anonymous public showcase", async () => {
  const f = await fixture(); let requests = 0;
  try {
    const base = await f.scope.store.requestSelectedContext(f.scope.owner, 1, "sr");
    const imported = { ...base, role: { ...base.role, uid: "600000101", region: "prod_official_asia", gameBiz: "hkrpg_global" } };
    const scope = issueScopedBusinessIdentity({ protocolActor: "fixture-user", authRevision: "imported-role", principal: f.scope.principal,
      realmKey: f.scope.realmKey, conversationKey: f.scope.conversationKey, dataRoot: f.root, storageOwnerKey: f.scope.owner,
      store: { ...f.scope.store, requestSelectedContext: async () => imported }, current: f.scope.current, signal: f.scope.signal });
    const reader = createScopedStarRailOfficialReader(scope, { fetchPublicStarRailPanel: async () => { requests++; throw new Error("no suitable caller credentials"); } });
    expect(await reader({ ...f.entry, role: { uid: "700000202", region: "prod_official_eur", gameBiz: "hkrpg_global" } }, scope.signal)).toEqual({ kind: "failed", fallback: true });
    expect(requests).toBe(0);
  } finally { f.scope.abort(); await rm(f.root, { recursive: true, force: true }); }
});


test("caller selected and other account-owned UIDs never query Cookie-authenticated public panel",async()=>{
 const f=await fixture(undefined,true);let calls=0;
 try{
  const reader=createScopedStarRailOfficialReader(f.scope,{fetchPublicStarRailPanel:async source=>{calls++;return {revision:source.revision,avatars:[{id:1302,name:"PRIVATE-NEVER-PUBLISH",level:80}]};}});
  for(const uid of ["100000101","100000303"]){
   expect(await reader({...f.entry,role:{...f.entry.role,uid}},f.scope.signal)).toEqual({kind:"failed",fallback:true});
  }
  expect(calls).toBe(0);
  expect(await reader(f.entry,f.scope.signal)).toMatchObject({kind:"snapshot"});
  expect(calls).toBe(1);
 }finally{await rm(f.root,{recursive:true,force:true});}
});

test("group render receives only anonymous showcase for caller-owned role, never its private roster",async()=>{
 const f=await fixture(undefined,true);let cookieCalls=0,rendered=false;
 try{
  const {createScopedStarRailGroupRank}=await import("./scoped-group-rank.ts");
  const {parseStarRailRelicRank}=await import("./group-relic-rank.ts");
  const {readTheme}=await import("./panel-card.ts");
  const {normalizePanel}=await import("./panel-model.ts");
  const self={...f.entry,role:{...f.entry.role,uid:"100000303"}};
  const provider={conversationKey:f.scope.conversationKey,stateKey:"fixture",membership:{kind:"group" as const,id:"fixture"},complete:true,
   current:()=>true,verify:async()=>{},list:async()=>[self],isVisible:async()=>true,setVisibility:async()=>false,groupEnabled:async()=>true,setGroupEnabled:async()=>false};
  const readOfficial=createScopedStarRailOfficialReader(f.scope,{fetchPublicStarRailPanel:async source=>{cookieCalls++;return {revision:source.revision,avatars:[{id:1302,name:"PRIVATE",level:80}]};}});
  const query=createScopedStarRailGroupRank(f.scope,provider,f.scope.signal,{readOfficial,readServer:async()=>"0",readRankTheme:()=>readTheme(join(f.root,"theme")),
   fetchShowcase:async()=>({...normalizePanel(self.role.uid,[{id:1302,name:"public",level:1}]),source:"mihomo"}),scoreDamage:async avatar=>avatar.level,
   render:async(_character,rows)=>{rendered=true;expect(rows).toHaveLength(1);expect(rows[0]?.score).toBe(1);return {png:new Uint8Array([1])};}});
  expect(await query(parseStarRailRelicRank("*银枝排行")!)).toMatchObject({type:"image"});
  expect(cookieCalls).toBe(0);expect(rendered).toBe(true);
 }finally{await rm(f.root,{recursive:true,force:true});}
});
