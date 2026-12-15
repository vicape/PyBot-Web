const PAGE_LIMIT=110;
const fold=s=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
export async function readStudyPdf(bytes,{query="",pageStart=1,pageEnd=0,limit=8500}={}){
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task=getDocument({data:new Uint8Array(bytes),isEvalSupported:false,disableFontFace:true,useSystemFonts:false,useWasm:false,stopAtErrors:true,verbosity:0});
  try {
    const doc=await task.promise;
    if(pageStart>doc.numPages)throw new Error("El PDF no tiene esa página.");
    const end=Math.min(doc.numPages,pageEnd||doc.numPages,pageStart+PAGE_LIMIT-1);
    const pages=[];
    const deadline=Date.now()+5500;
    let readThrough=pageStart-1;
    for(let n=pageStart;n<=end && Date.now()<deadline;n++){
      const page=await doc.getPage(n);
      const {items}=await page.getTextContent();
      const text=items.map(i=>i.str||"").join(" ").replace(/\s+/g," ").trim();
      if(text.length>=40)pages.push({number:n,text});
      page.cleanup(); readThrough=n;
    }
    if(!pages.length)throw new Error("El PDF no tiene texto legible en esas páginas. Si es un escaneo, pegá el texto de la sección que quieras usar.");
    const terms=[...new Set((fold(query).match(/[\p{L}\p{N}]{4,}/gu)||[]).filter(s=>!["para","sobre","clase","guia","quiero","prepara","usando","escribi","manual","with","from","create","instrumento"].includes(s)))].slice(0,24);
    const df=Object.fromEntries(terms.map(t=>[t,pages.filter(p=>fold(p.text).includes(t)).length]));
    const score=p=>terms.reduce((sum,t)=>sum+(fold(p.text).includes(t)?Math.log1p(pages.length/(1+df[t])):0),0);
    const ranked=pages.map(p=>({...p,score:score(p)})).sort((a,b)=>b.score-a.score||a.number-b.number);
    const selected=[]; let size=0;
    for(const {number,text} of ranked){
      if(limit-size<180)break;
      const excerpt=text.slice(0,Math.min(2400,limit-size-32)).trim();
      selected.push({number,text:excerpt});size+=excerpt.length+32;
    }
    selected.sort((a,b)=>a.number-b.number);
    return {text:selected.map(p=>"[Página PDF "+p.number+"]\n"+p.text).join("\n\n"),
      pages:selected,totalPages:doc.numPages,
      partial:pageStart>1||readThrough<doc.numPages||selected.length<pages.length||selected.some(p=>p.text.length<pages.find(x=>x.number===p.number).text.length)};
  } finally {await task.destroy();}
}
