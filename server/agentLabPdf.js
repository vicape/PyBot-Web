import { selectStudyPassages } from "./agentLabRetrieval.js";
const PAGE_LIMIT=110;
export async function readStudyPdf(bytes,{query="",type="",pageStart=1,pageEnd=0,limit=8500}={}){
  const {getDocument}=await import("unpdf/pdfjs");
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
    const selected=selectStudyPassages(pages,{query,type,limit});
    return {text:selected.map(p=>"[Página PDF "+p.number+"]\n"+p.text).join("\n\n"),
      pages:selected,totalPages:doc.numPages,
      partial:pageStart>1||readThrough<doc.numPages||selected.length<pages.length||selected.some(p=>p.text.length<pages.find(x=>x.number===p.number).text.length)};
  } finally {await task.destroy();}
}
