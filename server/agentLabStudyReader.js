import { selectStudyPassages } from "./agentLabRetrieval.js";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
const TEXT_BYTES=300_000, PDF_BYTES=6_000_000;
export const TEXT_LIMIT=8500;
const googleDoc=/^\/document\/d\/([\w-]+)(?:\/|$)/;
function urlOf(raw) {
  const u=new URL(raw);
  if(u.protocol!=="https:"||u.username||u.password||(u.port&&u.port!=="443")||!u.hostname.includes(".")||u.hostname.endsWith(".")||isIP(u.hostname)) throw new Error("Usá un enlace público HTTPS.");
  if(/(?:^|\.)(?:localhost|local|internal|test|invalid|lan|home|onion)$/i.test(u.hostname)) throw new Error("Usá un enlace público HTTPS.");
  u.hash="";return u;
}
export function publicV4(ip) {
  if(isIP(ip)!==4)return false;
  const [a,b,c]=ip.split(".").map(Number);
  return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===192&&b===0&&(c===0||c===2))||(a===192&&b===88&&c===99)||(a===198&&(b===18||b===19||(b===51&&c===100)))||(a===203&&b===0&&c===113));
}
export function normalizeStudyURL(raw) {
  const u=urlOf(raw);
  const doc=u.hostname==="docs.google.com"&&u.pathname.match(googleDoc);
  if(doc) {
    u.pathname="/document/d/"+doc[1]+"/export";u.search="?format=txt";
  }
  const github=u.hostname==="github.com"&&u.pathname.match(/^\/([\w.-]+)\/([\w.-]+)\/blob\/([\w./%-]+)$/);
  if(github) return new URL("https://raw.githubusercontent.com/"+github.slice(1).join("/"));
  return u;
}
function decode(s) {
  const named={amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" "};
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos|nbsp);/gi,(all,x)=>{
    const key=x.toLowerCase();if(Object.hasOwn(named,key))return named[key];
    const cp=key.startsWith("#x")?parseInt(key.slice(2),16):Number(key.slice(1));
    return cp>0&&cp<=0x10ffff&&!(cp>=0xd800&&cp<=0xdfff)?String.fromCodePoint(cp):all;
  });
}
export function extractStudyText(body, contentType, options={}) {
  if(!/^text\/(?:plain|markdown|html)(?:;|$)/i.test(contentType))throw new Error("Ese formato no se puede leer por enlace. Adjuntá un TXT o Markdown, o pegá el fragmento.");
  let raw=body;
  if(/^text\/html/i.test(contentType)){
    raw=raw.replace(/<!--[\s\S]*?-->/g,"").replace(/<(script|style|noscript|template|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,"");
    raw=raw.match(/<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)\s*>/i)?.[1]||raw.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1]||raw;
    raw=decode(raw.replace(/<\/?(?:br|p|div|li|h[1-6]|pre|tr)\b[^>]*>/gi,"\n").replace(/<[^>]+>/g,""));
  }
  const text=raw.replace(/\r\n?/g,"\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g," ").replace(/\n[ \t]*\n(?:[ \t\n]*)/g,"\n\n").trim();
  if(text.length<70)throw new Error("El enlace no devolvió suficiente texto legible. Pegá el fragmento o adjuntá el archivo.");
  return selectStudyText(text,options);
}
export function selectStudyText(text, options={}){
 if(text.length<=TEXT_LIMIT||!options.query)return {text:text.slice(0,TEXT_LIMIT),partial:text.length>TEXT_LIMIT};
 const chunks=(text.slice(0,150000).match(/[\s\S]{1,1650}/g)||[]).map((part,i)=>({number:i+1,text:part}));
 const evidence=selectStudyPassages(chunks,{...options,limit:TEXT_LIMIT});
 return {text:evidence.map(x=>x.text).join("\n\n").slice(0,TEXT_LIMIT),partial:true};
}
async function get(u, signal) {
  const candidates=await lookup(u.hostname,{all:true,verbatim:true});
  if(!candidates.length||candidates.some(x=>x.family===4&&!publicV4(x.address)))throw new Error("El destino no es público.");
  const chosen=candidates.find(x=>x.family===4&&publicV4(x.address));
  if(!chosen)throw new Error("El enlace no se puede abrir desde la vista previa.");
  return new Promise((resolve,reject)=>{
    const req=request(u,{family:4,autoSelectFamily:false,agent:false,signal,servername:u.hostname,lookup:(_host,opts,cb)=>{
      if(opts?.all)cb(null,[chosen]);else cb(null,chosen.address,4);
    },headers:{Accept:"application/pdf,text/plain,text/markdown,text/html", "Accept-Encoding":"identity","User-Agent":"PyClass Agent Lab study reader"}},res=>{
      const status=res.statusCode||0;
      if([301,302,303,307,308].includes(status)){res.resume();resolve({redirect:res.headers.location});return;}
      if(status!==200){res.resume();reject(new Error("El enlace no está accesible sin iniciar sesión o no devolvió material."));return;}
      const type=res.headers["content-type"]||"";
      const mayBePdf=/^(?:application\/(?:pdf|octet-stream))(?:;|$)/i.test(type)||/\.pdf$/i.test(u.pathname);
      const limit=mayBePdf?PDF_BYTES:TEXT_BYTES;
      const chunks=[];let len=0;
      res.on("data",c=>{len+=c.length;if(len>limit){req.destroy(new Error("El documento es demasiado grande para el piloto. Pegá la sección que querés usar."));return;}chunks.push(c);});
      res.on("error",reject);res.on("end",()=>resolve({body:Buffer.concat(chunks),type}));
    });req.on("error",reject);req.end();
  });
}
export async function fetchStudyPage(raw,options={}) {
  let u=normalizeStudyURL(raw);
  const signal=AbortSignal.timeout(8500);
  for(let hop=0;hop<4;hop++){
    if(u.hostname==="accounts.google.com")throw new Error("Ese documento de Google pide iniciar sesión. No cambies los permisos; podés pegar el fragmento o adjuntar un TXT.");
    const r=await get(u,signal);
    if(!r.redirect){
      const file=r.body;
      if(file.subarray(0,5).toString()==="%PDF-"){
        const {readStudyPdf}=await import("./agentLabPdf.js");
        try {
          const pdf=await readStudyPdf(file,{...options,limit:TEXT_LIMIT});
          let title=u.hostname;
          try { const name=decodeURIComponent(u.pathname.split("/").at(-1)||""); if(/\.pdf$/i.test(name))title=name.slice(0,160); } catch {}
          return {...pdf,title,url:u.href};
        } catch(e){throw new Error(/^El PDF/.test(e.message)?e.message:"El PDF no se pudo leer. Verificá que no tenga contraseña o pegá el fragmento.");}
      }
      return {...extractStudyText(file.toString("utf8"),r.type||"",options),title:u.hostname,url:u.href};
    }
    u=urlOf(new URL(r.redirect,u).href);
  }
  throw new Error("El enlace hizo demasiadas redirecciones. Pegá el fragmento o adjuntá el archivo.");
}
