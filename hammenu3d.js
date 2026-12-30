
(()=>{
"use strict";
const ID="hamli-ai-slot-panel";
if(document.getElementById(ID)){document.getElementById(ID).remove();return;}
const started=Date.now(),logs=[],doc=document;
const $=(s,r=doc)=>r.querySelector(s);
const norm=s=>(s||"").replace(/\s+/g," ").trim();
const visible=e=>{if(!e||!e.getBoundingClientRect)return false;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.display!=="none"&&c.visibility!=="hidden";};
const addLog=s=>{logs.unshift(new Date().toLocaleTimeString()+" — "+s);if(logs.length>80)logs.pop();};
const meta=n=>{const e=$('meta[name="'+n+'"],meta[property="'+n+'"]');return e?.content||"";};
const host=location.hostname.replace(/^www\./,"");
const title=norm(doc.title);
const body=()=>norm(doc.body?.innerText||"").slice(0,150000);
let data={provider:"Belum terdeteksi",site:host||"Belum terdeteksi",game:"Belum terdeteksi",balance:"Belum terdeteksi",bet:"Belum terdeteksi",win:"Belum terdeteksi",rtp:"Belum terdeteksi",confidence:{provider:"Rendah",game:"Rendah"},elements:0,buttons:0};
let observer=null,scanTimer=null,alerted=false,minimized=false;

const overlay=doc.createElement("div");
overlay.id=ID;
overlay.style.cssText="position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.88);display:flex;align-items:center;justify-content:center;font:14px Arial;color:#00ff88";
overlay.innerHTML='<div style="width:min(340px,85vw);padding:25px;background:#06100c;border:1px solid #00ff88;border-radius:14px;box-shadow:0 0 30px #00ff8844;text-align:center"><div style="font-size:20px;font-weight:bold;letter-spacing:2px">HAMLI ASISTEN AI SLOT GAMING</div><div style="margin:18px 0;color:#9dffbd">Memeriksa halaman aktif...</div><div style="height:7px;background:#173323;border-radius:8px;overflow:hidden"><div id="hamli-progress" style="height:100%;width:0%;background:#00ff88;transition:width .2s"></div></div><div id="hamli-percent" style="margin-top:10px">0%</div><div id="hamli-stage" style="margin-top:8px;color:#70b98c;font-size:12px">Menyiapkan inspeksi</div></div>';
(doc.body||doc.documentElement).appendChild(overlay);
const progress=(n,s)=>{const p=$("#hamli-progress",overlay),t=$("#hamli-percent",overlay),st=$("#hamli-stage",overlay);if(p)p.style.width=n+"%";if(t)t.textContent=n+"%";if(st)st.textContent=s;};

function inspect(){
 const text=body();
 const all=[...doc.querySelectorAll("body *")].filter(visible);
 data.elements=all.length;
 data.buttons=all.filter(e=>/^(BUTTON|INPUT|SELECT)$/i.test(e.tagName)||e.getAttribute("role")==="button").length;
 const scripts=[...doc.scripts].map(s=>s.src).join(" ");
 const sources=[location.href,title,meta("description"),meta("application-name"),scripts,text.slice(0,12000)].join(" ").toLowerCase();

 const providers=[
 ["PG Soft",/pgsoft|pg\s*soft|pocket\s*games\s*soft/],
 ["Pragmatic Play",/pragmaticplay|pragmatic\s*play/],
 ["Habanero",/habanero/],
 ["JILI",/\bjili\b/],
 ["CQ9",/\bcq9\b/],
 ["JDB",/\bjdb\b|jdbgaming/],
 ["Play'n GO",/play.?n.?go/],
 ["Microgaming",/microgaming/],
 ["Hacksaw Gaming",/hacksaw/],
 ["Spadegaming",/spadegaming/],
 ["Live22",/live22/],
 ["NoLimit City",/nolimit\s*city|nolimitcity/],
 ["NetEnt",/netent/],
 ["Red Tiger",/red\s*tiger|redtiger/],
 ["Yggdrasil",/yggdrasil/]
 ];
 const p=providers.find(x=>x[1].test(sources));
 data.provider=p?p[0]:"Belum terdeteksi";
 data.confidence.provider=p?"Sedang":"Rendah";

 const gameMeta=meta("game-name")||meta("og:title")||meta("twitter:title");
 const candidates=[gameMeta,title];
 const gamePatterns=[
 /(?:game|playing)\s*[:\-]\s*([^|,\n]{3,55})/i,
 /(?:nama permainan|permainan)\s*[:\-]\s*([^|,\n]{3,55})/i
 ];
 for(const re of gamePatterns){const m=text.match(re);if(m)candidates.push(m[1]);}
 let game=candidates.map(norm).find(x=>x&&x.length>2&&!/^(home|login|register|casino|slot|loading)$/i.test(x));
 if(game){
   game=game.replace(/\s*[-|]\s*(casino|slot|official).*$/i,"").trim();
   data.game=game.slice(0,65);
   data.confidence.game=gameMeta?"Tinggi":game===title?"Sedang":"Rendah";
 }else{
   data.game="Belum terdeteksi";
   data.confidence.game="Rendah";
 }

 const patterns={
 balance:[/\b(balance|saldo|wallet|credit)\b/i],
 bet:[/\b(bet| taruhan|stake)\b/i],
 win:[/\b(win|kemenangan|payout)\b/i],
 rtp:[/\b(rtp|return to player)\b/i]
 };
 function findValue(type){
   const re=patterns[type];
   for(const e of all){
     const t=norm(e.innerText||e.getAttribute("aria-label")||e.getAttribute("title"));
     if(!t||t.length>100||!re.some(x=>x.test(t)))continue;
     const nearby=norm(t+" "+norm(e.parentElement?.innerText||"").slice(0,120));
     const m=nearby.match(/(?:Rp|IDR|USD|\$)?\s*[\d.,]+(?:\s*(?:K|M|B))?/i);
     if(m)return m[0].trim();
   }
   const label={balance:"saldo",bet:"bet",win:"win",rtp:"rtp"}[type];
   const re2=new RegExp("(?:\\b"+label+"\\b)[^\\d]{0,20}([\\d.,]+\\s*%?)","i");
   const m=text.match(re2);
   return m?m[1]:"Belum terdeteksi";
 }
 for(const k of ["balance","bet","win","rtp"])data[k]=findValue(k);
 data.site=host||"Belum terdeteksi";
 const appName=meta("application-name");
 if(appName)data.site=appName+" ("+host+")";
 addLog("Inspeksi selesai: "+all.length+" elemen terlihat.");
 addLog("Identitas: "+data.provider+" / "+data.site+" / "+data.game);
}

function makePanel(){
 overlay.remove();
 const panel=doc.createElement("div");
 panel.id=ID;
 panel.style.cssText="position:fixed;z-index:2147483647;top:12px;right:12px;width:310px;max-width:calc(100vw - 24px);max-height:85vh;overflow:auto;background:rgba(2,12,8,.91);backdrop-filter:blur(14px);border:1px solid #00ff88;border-radius:13px;color:#caffdc;font:12px Arial;box-shadow:0 0 24px #00ff8844";
 panel.innerHTML=`
 <div id="hamli-head" style="padding:12px;background:linear-gradient(110deg,#06351e,#020a06);border-bottom:1px solid #087c43;cursor:move;display:flex;justify-content:space-between;align-items:center">
 <b style="color:#00ff88;letter-spacing:1px">HAMLI ASISTEN MENU</b>
 <span><button id="hamli-min">−</button> <button id="hamli-close">×</button></span></div>
 <div id="hamli-content" style="padding:12px">
 <div style="color:#00ff88;font-weight:bold;margin-bottom:8px">IDENTITAS HASIL INSPEKSI</div>
 <div id="hamli-identity"></div>
 <hr style="border-color:#145b35">
 <div style="color:#00ff88;font-weight:bold;margin-bottom:8px">MONITOR REALTIME</div>
 <div id="hamli-stats"></div>
 <hr style="border-color:#145b35">
 <div style="color:#00ff88;font-weight:bold;margin-bottom:8px">PENGATURAN PERINGATAN</div>
 <label>Batas saldo minimum</label>
 <input id="hamli-limit" type="text" placeholder="Contoh: 100000" style="width:100%;box-sizing:border-box;margin:5px 0 9px;padding:7px;background:#06180e;border:1px solid #267c49;color:#fff">
 <button id="hamli-alert" style="width:100%;padding:8px;background:#07552d;border:1px solid #00ff88;color:#fff;border-radius:6px">Aktifkan peringatan saldo</button>
 <hr style="border-color:#145b35">
 <div style="display:flex;justify-content:space-between;align-items:center">
 <b style="color:#00ff88">LOG INSPEKSI</b>
 <button id="hamli-rescan">Pindai ulang</button>
 </div>
 <div id="hamli-logs" style="max-height:110px;overflow:auto;margin-top:7px;color:#8ab99c;font-size:10px"></div>
 <div style="margin-top:10px;color:#639779;font-size:10px">Pemantauan dokumen aktif • Tidak menjalankan spin/taruhan otomatis</div>
 </div>`;
 doc.body.appendChild(panel);
 panel.querySelectorAll("button").forEach(b=>b.style.cssText="background:#092b19;color:#00ff88;border:1px solid #16834a;border-radius:4px;padding:4px 8px;cursor:pointer");
 const input=$("#hamli-limit",panel);
 input.addEventListener("change",()=>{alerted=false;});
 $("#hamli-min",panel).onclick=()=>{minimized=!minimized;$("#hamli-content",panel).style.display=minimized?"none":"block";};
 $("#hamli-close",panel).onclick=()=>{observer?.disconnect();clearTimeout(scanTimer);panel.remove();};
 $("#hamli-rescan",panel).onclick=()=>{inspect();render();};
 $("#hamli-alert",panel).onclick=()=>{alerted=false;addLog("Peringatan saldo diaktifkan.");render();};
 let drag=false,dx=0,dy=0;
 $("#hamli-head",panel).addEventListener("pointerdown",e=>{if(e.target.tagName==="BUTTON")return;drag=true;dx=e.clientX-panel.offsetLeft;dy=e.clientY-panel.offsetTop;panel.setPointerCapture(e.pointerId);});
 $("#hamli-head",panel).addEventListener("pointermove",e=>{if(!drag)return;panel.style.left=Math.max(0,e.clientX-dx)+"px";panel.style.top=Math.max(0,e.clientY-dy)+"px";panel.style.right="auto";});
 $("#hamli-head",panel).addEventListener("pointerup",()=>drag=false);
 render();
}

function render(){
 const panel=$("#"+ID);if(!panel||!$("#hamli-identity",panel))return;
 const field=(label,value,confidence)=>`<div style="display:flex;justify-content:space-between;gap:8px;margin:6px 0"><span style="color:#80b998">${label}</span><span style="text-align:right;color:#fff;max-width:65%;overflow-wrap:anywhere">${value||"Belum terdeteksi"}${confidence?' <small style="color:#70c995">('+confidence+')</small>':''}</span></div>`;
 $("#hamli-identity",panel).innerHTML=field("Provider",data.provider,data.confidence.provider)+field("Situs",data.site)+field("Permainan",data.game,data.confidence.game);
 $("#hamli-stats",panel).innerHTML=field("Saldo",data.balance)+field("Bet",data.bet)+field("Win",data.win)+field("RTP",data.rtp)+field("Elemen terdeteksi",data.elements)+field("Tombol/kontrol",data.buttons);
 $("#hamli-logs",panel).textContent=logs.slice(0,12).join("\n");
 const limit=parseFloat(($("#hamli-limit",panel)?.value||"").replace(/[^\d.]/g,""));
 const balance=parseFloat(String(data.balance).replace(/[^\d.]/g,""));
 if(Number.isFinite(limit)&&limit>0&&Number.isFinite(balance)&&balance<=limit&&!alerted){
   alerted=true;addLog("PERINGATAN: saldo mencapai batas yang ditentukan.");
   try{doc.defaultView.alert("Hamli Asisten: saldo mencapai batas minimum.");}catch(e){}
   $("#hamli-logs",panel).textContent=logs.slice(0,12).join("\n");
 }
}

function scheduleScan(){
 clearTimeout(scanTimer);
 scanTimer=setTimeout(()=>{inspect();render();},900);
}

async function start(){
 const stages=[[15,"Memeriksa identitas situs"],[35,"Membaca metadata dan judul"],[55,"Memeriksa teks dan elemen halaman"],[75,"Mencari informasi permainan"],[90,"Menyusun hasil inspeksi"],[100,"Selesai"]];
 for(const [n,s] of stages){
   if(n===35||n===55||n===75)inspect();
   progress(n,s);
   await new Promise(r=>setTimeout(r,550));
 }
 await new Promise(r=>setTimeout(r,Math.max(0,3000-(Date.now()-started))));
 makePanel();
 observer=new MutationObserver(scheduleScan);
 if(doc.body)observer.observe(doc.body,{subtree:true,childList:true,characterData:true});
}
start().catch(e=>{addLog("Kesalahan inspeksi: "+e.message);overlay.remove();makePanel();});
})();
