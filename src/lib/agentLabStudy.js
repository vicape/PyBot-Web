export function parsePyClassContent(raw, host) {
  const u=new URL(raw, "https://"+host);
  if(u.protocol!=="https:"||u.username||u.password||u.port||![host,"pybot-web.vercel.app"].includes(u.hostname))return null;
  const m=u.pathname.match(/^\/dashboard\/content\/([\da-f-]{36})(?:\/lessons\/([\da-f-]{36}))?\/?$/i);
  if(!m)return null;
  const unit=u.searchParams.get("unit");
  return {contentId:m[1],lessonId:m[2]||null,unitId:unit&&/^[\da-f-]{36}$/i.test(unit)?unit:null};
}
export function lessonDocText(doc) {
  const parts=[];
  function visit(node,depth=0) {
    if(depth>12||!node||parts.length>350)return;
    if(Array.isArray(node))return node.slice(0,350).forEach(n=>visit(n,depth+1));
    if(typeof node==="string"){parts.push(node);return;}
    if(typeof node!=="object"||["image","file","audio","video","embed"].includes(node.type))return;
    if(typeof node.text==="string"){parts.push(node.text);return;}
    visit(node.content,depth+1);visit(node.children,depth+1);
    if(node.type==="tableContent")visit(node.rows,depth+1);
    if(node.cells)visit(node.cells,depth+1);
  }
  visit(doc);
  return parts.join("\n");
}
export function checkedStudyTopics(raw,text) {
  let value;
  try {value=JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,""));}catch{return [];}
  const used=new Set();
  return (Array.isArray(value?.topics)?value.topics.slice(0,12):[]).flatMap(entry=>{
    const label=typeof entry?.label==="string"?entry.label.trim().slice(0,90):"";
    const evidence=typeof entry?.evidence==="string"?entry.evidence.trim():"";
    if(!label||evidence.length<8||evidence.length>260||!text.includes(evidence)||used.has(label.toLowerCase()))return [];
    used.add(label.toLowerCase());
    return [{label,evidence}];
  });
}
