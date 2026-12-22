"use client";
import {useState} from "react";
type ProviderOption={id:string;name:string};
export function TestPanel({providers}:{providers:ProviderOption[]}){
 const [provider,setProvider]=useState(providers[0]?.id||"");const [key,setKey]=useState("");const [payment,setPayment]=useState("");const [out,setOut]=useState("");
 async function run(path:string,body:unknown){const r=await fetch(path,{method:"POST",headers:{"content-type":"application/json","x-test-key":key},body:JSON.stringify(body)});const d=await r.json();setOut(`${r.status}: ${JSON.stringify(d,null,2)}`);return d;}
 async function generate(count:number){await run("/api/test-tools/leads",{count});}
 async function webhook(status:"succeeded"|"failed",invalid=false,eventId?:string){await run("/api/test-tools/webhook",{paymentId:payment,status,invalid,eventId});}
 async function quotas(){const r=await fetch("/api/dashboard");const d=await r.json();setOut(JSON.stringify(d.providers.map((p:{name:string;used:number;remaining:number})=>({provider:p.name,used:p.used,remaining:p.remaining})),null,2));}
 async function pending(){const r=await fetch("/api/dashboard");const d=await r.json();setOut(`Pending allocations: ${d.pending}`);}
 return <section className="panel">
  <label>Provider<select value={provider} onChange={e=>setProvider(e.target.value)}>{providers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  <label>Testing key<input type="password" value={key} onChange={e=>setKey(e.target.value)} autoComplete="off"/></label>
  <div className="actions">
   <button onClick={()=>generate(1)}>Generate test lead</button><button onClick={()=>generate(10)}>Generate 10 simultaneously</button><button onClick={()=>generate(20)}>Generate 20 simultaneously</button>
   <button onClick={async()=>{const d=await run("/api/subscribe",{providerId:provider});if(d.paymentId)setPayment(d.paymentId);}}>Create pending subscription</button>
   <button disabled={!payment} onClick={()=>webhook("succeeded")}>Simulate successful payment</button><button disabled={!payment} onClick={()=>webhook("failed")}>Simulate failed payment</button>
   <button disabled={!payment} onClick={()=>webhook("succeeded",false,"duplicate-test-event")}>Trigger duplicate webhook</button><button disabled={!payment} onClick={()=>webhook("succeeded",true)}>Invalid signature</button>
   <button onClick={quotas}>View provider quotas</button><button onClick={pending}>View pending allocations</button><button onClick={()=>run("/api/test-tools/retry",{})}>Retry pending allocations and notifications</button>
   <button onClick={()=>run("/api/test-tools/notifications",{action:"simulate-failure"})}>Simulate notification failure</button><button onClick={()=>run("/api/test-tools/notifications",{action:"retry"})}>Retry failed notifications</button>
  </div><p>Current payment: {payment||"none"}</p><pre>{out}</pre>
 </section>;
}
