import { safeLink } from "./agentLabDraft.js";
const licenses = new Set(["cc0","pdm","by","by-sa"]);
export async function labImages(query, fetcher=fetch) {
  try {
    const url = new URL("https://api.openverse.org/v1/images/");
    url.search = new URLSearchParams({q:query,license:"cc0,pdm,by,by-sa",mature:"false",page_size:"8"});
    const response=await fetcher(url,{signal:AbortSignal.timeout(2600),headers:{Accept:"application/json"},redirect:"error"});
    if(!response.ok) return {images:[], imageStatus:"unavailable"};
    const result=await response.json();
    const images=[];
    for(const item of (Array.isArray(result.results)?result.results:[])) {
      if(item.mature || !licenses.has(item.license) || !/^[0-9a-f-]{36}$/i.test(item.id??"")) continue;
      const original=safeLink(item.foreign_landing_url), licenseUrl=safeLink(item.license_url), creatorUrl=safeLink(item.creator_url);
      if(!original || !licenseUrl || new URL(licenseUrl).hostname!=="creativecommons.org") continue;
      if((item.license==="by"||item.license==="by-sa")&&!item.creator) continue;
      const title=String(item.title||"Imagen de catálogo").slice(0,180);
      images.push({id:item.id,title,alt:title,creator:String(item.creator||"Autor sin identificar").slice(0,180),creatorUrl,
        license:item.license.toUpperCase(),original,licenseUrl,src:"https://api.openverse.org/v1/images/"+item.id+"/thumb/"});
      if(images.length===2) break;
    }
    return {images,imageStatus:images.length?"ok":"empty"};
  }catch{return {images:[],imageStatus:"unavailable"};}
}
