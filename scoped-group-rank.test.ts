import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfileStore } from "../../packages/account/index.ts";
import { issueScopedBusinessIdentity } from "../../lib/scoped-business-identity.ts";
import { createScopedStarRailGroupRank } from "./scoped-group-rank.ts";
import { parseStarRailRelicRank } from "./group-relic-rank.ts";

test("opaque group ranking uses only current host-linked public roles and rejects revoked authority", async () => {
  const root = await mkdtemp(join(tmpdir(), "scoped-sr-group-rank-"));
  const principal="a".repeat(64), owner=`qqbot_${principal}`;
  const scope=issueScopedBusinessIdentity({ protocolActor: "fixture-user",principal,realmKey:"b".repeat(64),conversationKey:"group:fixture",authRevision:"fixture",dataRoot:root,
    storageOwnerKey:owner,store:createProfileStore(join(root,"profiles"),{scopedOwner:owner}),current:()=>true,signal:new AbortController().signal});
  let calls=0, linked=true;
  const provider={conversationKey:"group:fixture",stateKey:"fixture",membership:{kind:"group" as const,id:"fixture"},complete:true,isVisible:async()=>true,setVisibility:async()=>false,groupEnabled:async()=>true,setGroupEnabled:async()=>false,current:()=>true,verify:async()=>{},list:async()=>{calls++;return linked ? [] : undefined;}};
  const query=createScopedStarRailGroupRank(scope,provider,new AbortController().signal);
  const command=parseStarRailRelicRank("*群排名")!;
  try {
    expect(await query(command)).toContain("暂无已绑定");
    linked=false;expect(await query(command)).toContain("实时群成员");
    expect(calls).toBe(2);
    const disabled = createScopedStarRailGroupRank(scope, provider, scope.signal, { readEnabled: async () => false });
    expect(await disabled(command)).toContain("已关闭");
    expect(calls).toBe(2);
    scope.abort();await expect(query(command)).rejects.toThrow();expect(calls).toBe(2);
    const forged=createScopedStarRailGroupRank({...scope},provider,new AbortController().signal);
    await expect(forged(command)).rejects.toThrow();
  } finally {await rm(root,{recursive:true,force:true});}
});

import { readTheme } from "./panel-card.ts";
import { fetchStarRailShowcase } from "./panel-showcase.ts";
import type { RelicRankRow } from "./group-relic-rank-card.ts";

async function rankingFixture(extra: Partial<NonNullable<Parameters<typeof createScopedStarRailGroupRank>[3]>> = {}) {
  const root = await mkdtemp(join(tmpdir(), "scoped-sr-rank-results-"));
  const principal="a".repeat(64),owner=`qqbot_${principal}`;
  const scope=issueScopedBusinessIdentity({ protocolActor: "fixture-user",principal,realmKey:"b".repeat(64),conversationKey:"group:fixture",authRevision:"fixture",dataRoot:root,
    storageOwnerKey:owner,store:createProfileStore(join(root,"profiles"),{scopedOwner:owner}),current:()=>true,signal:new AbortController().signal});
  let valid=true,fetching=0,maxFetching=0;
  const entries=Array.from({length:5},(_,index)=>({owner:`qqbot_${index.toString(16).repeat(64)}`,principal:index.toString(16).repeat(64),profileId:1,roleOwned:false,
    role:{uid:String(100000101+index),region:"prod_gf_cn",gameBiz:"hkrpg_cn"},revision:"fixture",observedAt:1,
    current:()=>valid,verify:async()=>{if(!valid)throw new Error("member-rebound");}}));
  const provider={conversationKey:"group:fixture",stateKey:"fixture",membership:{kind:"group" as const,id:"fixture"},complete:true,isVisible:async()=>true,setVisibility:async()=>false,groupEnabled:async()=>true,setGroupEnabled:async()=>false,current:()=>valid,verify:async()=>{if(!valid)throw new Error("group-changed");},list:async()=>[...entries,entries[0]!]};
  const asked:string[]=[],rows:RelicRankRow[][]=[],coverage:unknown[]=[];
  let duringFetch:((uid:string)=>void)|undefined,duringRender:(()=>void)|undefined,failUid="";
  const query=createScopedStarRailGroupRank(scope,provider,scope.signal,{
    readServer:async()=>"0",readRankTheme:()=>readTheme(join(root,"theme")),
    scoreDamage:async avatar=>avatar.level,
    fetchShowcase:async(target,signal)=>{
      fetching++;maxFetching=Math.max(maxFetching,fetching);
      try{return await fetchStarRailShowcase(target,signal,async url=>{
        const uid=url.pathname.split("/").at(-1)!;asked.push(uid);await new Promise(resolve=>setTimeout(resolve,5));duringFetch?.(uid);
        if(uid===failUid)throw new Error("synthetic-network");
        return Response.json({detailInfo:{uid,avatarDetailList:[{avatarId:1302,level:Number(uid)%100,promotion:6,rank:2,relicList:[]}]}});
      });}finally{fetching--;}
    },
    render:async(_character,page,_one,_two,stats)=>{rows.push([...page]);coverage.push(stats);duringRender?.();return {png:new Uint8Array([1,2,3])};},
    ...extra,
  });
  return {root,scope,entries,query,asked,rows,coverage,getMax:()=>maxFetching,setFail:(uid:string)=>{failUid=uid;},
    onFetch:(callback:(uid:string)=>void)=>{duringFetch=callback;},onRender:(callback:()=>void)=>{duringRender=callback;},revoke:()=>{valid=false;}};
}

test("opaque named rank refreshes unique linked public UIDs, orders actual scores and bounds concurrency",async()=>{
  const f=await rankingFixture();
  try{
    const result=await f.query(parseStarRailRelicRank("*银枝排行")!);
    expect(result).toMatchObject({type:"image"});
    expect(f.asked).toHaveLength(5);expect(new Set(f.asked).size).toBe(5);
    expect(f.getMax()).toBe(3);
    expect(f.rows.flat().map(row=>row.uid)).toEqual(["100000105","100000104","100000103","100000102","100000101"]);
    expect(f.rows.flat().map(row=>row.score)).toEqual([5,4,3,2,1]);
    expect(f.rows.flat().every(row=>row.qq===undefined)).toBe(true);
    expect(f.coverage[0]).toEqual({source:"public-showcase",registered:5,scored:5,notListed:0,failed:0});
  }finally{await rm(f.root,{recursive:true,force:true});}
});

test("opaque aggregate picks one champion per character and reports partial fetch failures",async()=>{
  const f=await rankingFixture();
  try{
    f.setFail("100000103");await f.query(parseStarRailRelicRank("*群排行")!);
    expect(f.rows.flat()).toHaveLength(1);expect(f.rows.flat()[0]).toMatchObject({uid:"100000105",score:5});
    expect(f.coverage[0]).toEqual({source:"public-showcase",registered:5,scored:4,notListed:0,failed:1});
  }finally{await rm(f.root,{recursive:true,force:true});}
});

test("member unbinding during refresh prevents rank publication",async()=>{
  const f=await rankingFixture();
  try{f.onFetch(()=>f.revoke());await expect(f.query(parseStarRailRelicRank("*银枝排行")!)).rejects.toThrow();expect(f.rows).toHaveLength(0);}
  finally{await rm(f.root,{recursive:true,force:true});}
});

test("member authority changes during rendering discard the produced image",async()=>{
  const f=await rankingFixture();
  try{f.onRender(()=>f.revoke());await expect(f.query(parseStarRailRelicRank("*银枝排行")!)).rejects.toThrow();expect(f.rows).toHaveLength(1);}
  finally{await rm(f.root,{recursive:true,force:true});}
});

import { normalizePanel } from "./panel-model.ts";
test("official public target privacy never falls back; transient failures use clearly mixed public sources",async()=>{
 const f=await rankingFixture({readOfficial:async entry=>entry.role.uid==="100000101" ? {kind:"snapshot",source:"official-public",snapshot:normalizePanel(entry.role.uid,[{id:1302,name:"fixture",level:79,rank:1,rarity:5,skills:[],relics:[]}])} : entry.role.uid==="100000102" ? {kind:"not-listed"} : {kind:"failed",fallback:true}});
 try {await f.query(parseStarRailRelicRank("*银枝排行")!);expect(f.asked.sort()).toEqual(["100000103","100000104","100000105"]);expect(f.rows.flat()[0]).toMatchObject({uid:"100000101",score:79});expect(f.coverage[0]).toEqual({source:"mixed",officialRead:1,showcaseRead:3,registered:5,scored:4,notListed:1,failed:0});}
 finally{await rm(f.root,{recursive:true,force:true});}
});
