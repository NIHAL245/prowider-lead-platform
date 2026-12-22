import {NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {createLead,deliverNotifications} from "@/lib/business";
export async function POST(req:Request){
 if(!process.env.TEST_TOOLS_KEY||req.headers.get("x-test-key")!==process.env.TEST_TOOLS_KEY)return NextResponse.json({error:"Testing access denied."},{status:403});
 const pending=await prisma.lead.findMany({where:{status:"PENDING"},take:50,orderBy:{createdAt:"asc"},include:{service:true}});
 const allocations=[];for(const lead of pending){try{const result=await createLead({customerName:lead.customerName,mobile:lead.mobile,city:lead.city,description:lead.description,service:lead.service.code},lead.id);allocations.push({leadId:lead.id,status:result.status,reason:result.status==="PENDING"?result.reason:undefined});}catch(e){allocations.push({leadId:lead.id,status:"ERROR",reason:String(e)});}}
 const failed=await prisma.leadAssignment.findMany({where:{notificationStatus:"FAILED"},select:{leadId:true},distinct:["leadId"]});let notifications={sent:0,failed:0};for(const entry of failed){const result=await prisma.leadAssignment.updateMany({where:{leadId:entry.leadId,notificationStatus:"FAILED"},data:{notificationStatus:"PENDING",notificationError:null}});const delivered=await deliverNotifications(entry.leadId);notifications.sent+=delivered.sent;notifications.failed+=delivered.failed;}
 return NextResponse.json({allocations,notifications});
}
