import {qqBotProfilePrincipal} from "../../../lib/adapters/qqbot-profiles.ts";
import {pathToFileURL} from "node:url";
import {expect,test} from "bun:test";
import {createExecuteCrossFixture} from "../../../test/helpers/qqbot-execute-cross.ts";
import {createQqBotDelegatedOriginalRegistry} from "../../../lib/adapters/qqbot-delegated-original.ts";
import type {MessageEvent} from "../../../lib/messages.ts";
import {createStarRailPanelOriginals} from "../panel-original.ts";
import {starRailTraceOwner} from "../panel-trace-refresh.ts";

test("real destination receipt exposes delegated StarRail original only to current destination aliases",async()=>{
 const stop=new AbortController(),registry=createQqBotDelegatedOriginalRegistry({signal:stop.signal});
 let reads=0,sourceActor="",callbackCount=0;
 const f=await createExecuteCrossFixture({game:"sr",queryCommand:"#星铁希儿面板",protocolOriginals:registry.registrar,query:async context=>{
  sourceActor=context.protocolMessage!.actor;
  const scope=context.profileOwner!,source=await scope.store.requestContext(scope.owner,1,"sr");
  const binding={...starRailTraceOwner(source,source.role)!,profileId:1};
  const originals=createStarRailPanelOriginals(scope.store,scope.signal,{root:pathToFileURL(scope.dataRoot+"/"),readPicture:async()=>{reads++;return Uint8Array.of(31,41);}});
  const photo={root:"gallery",path:["希儿","原图.png"],sha256:"a".repeat(64)} as const;
  return {type:"protocol-delivery",message:{type:"image",file:Uint8Array.of(1)},onDelivered:async receipt=>{
    callbackCount++;await originals.delivered({...context,normalizedMessage:"#星铁希儿面板"},{...receipt,id:"forged-receipt"},binding,photo);await originals.delivered({...context,normalizedMessage:"#星铁希儿面板"},receipt,binding,photo);
  }};
 }});
 try{
  await f.consent();await f.deliver(f.sourceA,f.command,"b");
  expect(sourceActor).toBe("a");expect(callbackCount).toBeGreaterThan(0);expect(reads).toBe(0);
  const receiptId="dest-receipt-1";
  const request=async(base:typeof f.destinationA,actor=base.actor,reference=receiptId)=>{
   const message={...base,actor,messageId:`original-${actor}-${reads}`,replyTo:reference,parts:[{type:"text" as const,text:"#原图"}]};
   const cap=await f.profiles.resolveProfileScope(message,f.signal);
   const images:unknown[]=[];
   const event={msg:"#原图",raw_message:"#原图",message:"#原图",post_type:"message",message_type:message.conversation.kind==="private"?"private":"group",isGroup:message.conversation.kind!=="private",isPrivate:message.conversation.kind==="private",isMaster:false,protocolMessage:message,profileOwner:cap,reply:async(value:unknown)=>{images.push(value);return true;}} as MessageEvent;
   return {handled:await registry.handle(event,cap),images};
  };
  expect((await request(f.sourceA)).handled).toBe(false);
  expect((await request(f.destinationA,f.destinationA.actor,"forged-receipt")).handled).toBe(false);
  expect((await request(f.destinationA,"intruder")).handled).toBe(false);
  const a=await request(f.destinationA);expect(a.handled).toBe(true);expect(a.images).toHaveLength(1);expect(reads).toBe(1);
  const b=await request(f.destinationB);expect(b.handled).toBe(true);expect(b.images).toHaveLength(1);expect(reads).toBe(2);
  await f.profiles(f.privateB,`#解除关联 ${qqBotProfilePrincipal(f.destinationB)}`,f.signal,async()=>({status:"accepted"}));
  expect((await request(f.destinationB)).images).toHaveLength(0);expect(reads).toBe(2);
 }finally{registry.close();stop.abort();await f.close();}
},20_000);
