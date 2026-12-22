import { createHmac, timingSafeEqual } from "node:crypto";
import { AllocationStatus, Prisma, ServiceCode } from "@prisma/client";
import { prisma } from "./db";

const pools: Record<ServiceCode,{mandatory:number[];optional:number[]}> = {
  SERVICE_1:{mandatory:[1],optional:[2,3,4]},
  SERVICE_2:{mandatory:[5],optional:[6,7,8]},
  SERVICE_3:{mandatory:[1,4],optional:[2,3,5,6,7,8]},
};
const monthStart=()=>{const d=new Date();return new Date(d.getFullYear(),d.getMonth(),1)};
type LeadInput={customerName:string;mobile:string;city:string;description:string;service:ServiceCode};

export async function createLead(input:LeadInput, existingLeadId?:string) {
  const result=await prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('prowider-allocation'))`;
    const service=await tx.service.findUniqueOrThrow({where:{code:input.service}});
    const lead=existingLeadId
      ? await tx.lead.findUniqueOrThrow({where:{id:existingLeadId}})
      : await tx.lead.create({data:{customerName:input.customerName,mobile:input.mobile,city:input.city,description:input.description,serviceId:service.id}});
    if(existingLeadId && (lead.status!==AllocationStatus.PENDING || lead.serviceId!==service.id)) return {lead,status:"PENDING" as const,reason:"Lead is not pending allocation."};
    const rule=pools[input.service],numbers=[...rule.mandatory,...rule.optional];
    const providers=await tx.provider.findMany({where:{name:{in:numbers.map(n=>`Provider ${n}`)},active:true},include:{services:true},orderBy:{name:"asc"}});
    const byNumber=new Map(providers.map(p=>[Number(p.name.slice(9)),p]));
    const used=(p:{id:string;quotaResetAt:Date})=>tx.leadAssignment.count({where:{providerId:p.id,receivedAt:{gte:p.quotaResetAt>monthStart()?p.quotaResetAt:monthStart()}}});
    const mandatory=[] as typeof providers;
    for(const number of rule.mandatory){const p=byNumber.get(number);if(!p||!p.services.some(s=>s.serviceId===service.id)||await used(p)>=p.quota){const reason=`Mandatory Provider ${number} is inactive, unavailable, or at quota.`;await tx.lead.update({where:{id:lead.id},data:{status:AllocationStatus.PENDING,pendingReason:reason}});return{lead,status:"PENDING" as const,reason};}mandatory.push(p);}
    const eligible=[] as typeof providers;
    for(const number of rule.optional){const p=byNumber.get(number);if(p&&p.services.some(s=>s.serviceId===service.id)&&await used(p)<p.quota)eligible.push(p);}
    const need=3-mandatory.length;
    if(eligible.length<need){const reason=`Only ${eligible.length} eligible optional providers remain; ${need} required.`;await tx.lead.update({where:{id:lead.id},data:{pendingReason:reason}});return{lead,status:"PENDING" as const,reason};}
    const state=await tx.rotationState.upsert({where:{serviceCode:input.service},create:{serviceCode:input.service,cursor:0},update:{}});
    const selected=Array.from({length:need},(_,i)=>eligible[(state.cursor+i)%eligible.length]);
    await tx.rotationState.update({where:{serviceCode:input.service},data:{cursor:state.cursor+need}});
    await tx.leadAssignment.createMany({data:[...mandatory,...selected].map(p=>({leadId:lead.id,providerId:p.id,notificationStatus:process.env.NOTIFICATION_WEBHOOK_URL?"PENDING":"NOT_CONFIGURED"}))});
    await tx.lead.update({where:{id:lead.id},data:{status:AllocationStatus.ALLOCATED,pendingReason:null}});
    return{lead,status:"ALLOCATED" as const,providers:[...mandatory,...selected].map(p=>p.name)};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  if(result.status==="ALLOCATED" && process.env.NOTIFICATION_WEBHOOK_URL) await deliverNotifications(result.lead.id);
  return result;
}

export async function deliverNotifications(leadId:string, assignmentIds?:string[]) {
  const url=process.env.NOTIFICATION_WEBHOOK_URL;
  if(!url){const pending=await prisma.leadAssignment.updateMany({where:{leadId,notificationStatus:"PENDING",...(assignmentIds?{id:{in:assignmentIds}}:{})},data:{notificationStatus:"FAILED",notificationError:"NOTIFICATION_WEBHOOK_URL is not configured."}});return {sent:0,failed:pending.count,reason:"NOTIFICATION_WEBHOOK_URL is not configured."};}
  const assignments=await prisma.leadAssignment.findMany({where:{leadId,notificationStatus:"PENDING",...(assignmentIds?{id:{in:assignmentIds}}:{})},include:{provider:true,lead:{include:{service:true}}}});
  let sent=0,failed=0;
  for(const a of assignments){
    try{const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({assignmentId:a.id,provider:{id:a.providerId,name:a.provider.name},lead:{id:a.leadId,customerName:a.lead.customerName,mobile:a.lead.mobile,city:a.lead.city,service:a.lead.service.name,description:a.lead.description,receivedAt:a.receivedAt}}),signal:AbortSignal.timeout(10000)});if(!response.ok)throw new Error(`Notification endpoint returned HTTP ${response.status}`);await prisma.leadAssignment.update({where:{id:a.id},data:{notificationStatus:"SENT",notificationError:null}});sent++;}
    catch(e){await prisma.leadAssignment.update({where:{id:a.id},data:{notificationStatus:"FAILED",notificationError:e instanceof Error?e.message:"Notification delivery failed"}});failed++;}
  }
  return {sent,failed};
}
export function validSignature(body:string,signature:string){const secret=process.env.WEBHOOK_SECRET??"";if(!secret||!signature)return false;const expected=createHmac("sha256",secret).update(body).digest("hex");try{return timingSafeEqual(Buffer.from(expected),Buffer.from(signature));}catch{return false;}}


