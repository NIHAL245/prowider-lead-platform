import { PrismaClient, ServiceCode } from "@prisma/client";
const prisma=new PrismaClient();
async function main(){const services=await Promise.all((["SERVICE_1","SERVICE_2","SERVICE_3"] as ServiceCode[]).map((code,i)=>prisma.service.upsert({where:{code},create:{code,name:`Service ${i+1}`},update:{name:`Service ${i+1}`}})));for(let n=1;n<=8;n++){const offered=n<=4?[services[0],services[2]]:[services[1],services[2]];await prisma.provider.upsert({where:{name:`Provider ${n}`},create:{name:`Provider ${n}`,quota:10,services:{create:offered.map(s=>({serviceId:s.id}))}},update:{}});}for(const service of services)await prisma.rotationState.upsert({where:{serviceCode:service.code},create:{serviceCode:service.code,cursor:0},update:{}});}
main().finally(()=>prisma.$disconnect());
