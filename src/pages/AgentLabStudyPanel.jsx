import { useEffect, useRef, useState } from "react";
import { parsePyClassContent } from "../lib/agentLabStudy.js";

export default function AgentLabStudyPanel({onScope, busy, assessment, type, query, suggestedUrl}) {
  const [mode,setMode]=useState("link"),[url,setUrl]=useState(""),[text,setText]=useState(""),[filename,setFilename]=useState(""),[loading,setLoading]=useState(false);
  const [result,setResult]=useState(null),[selected,setSelected]=useState([]),[strict,setStrict]=useState(true),[problem,setProblem]=useState("");
  const [units,setUnits]=useState([]),[pick,setPick]=useState(""),[pending,setPending]=useState(null);
  const [pageStart,setPageStart]=useState(""),[pageEnd,setPageEnd]=useState("");
  const serial=useRef(0);
  function invalidate(active=true){serial.current++;setResult(null);setUnits([]);setPick("");setPending(null);setProblem("");setLoading(false);onScope({active,ready:false,topics:[],strict});}
  const lastAssessment=useRef(assessment);
  useEffect(()=>{
    if(lastAssessment.current===assessment)return;
    lastAssessment.current=assessment;
    invalidate(mode==="link"?!!url.trim():!!text.trim());
  },[assessment]);
  async function readFile(e){
    const file=e.target.files?.[0];if(!file)return;
    invalidate();
    if(!/\.(txt|md|markdown)$/i.test(file.name)||file.size>100_000){setText("");setFilename("");setProblem("Elegí un TXT o Markdown de hasta 100 KB.");return;}
    const id=serial.current;
    try{const s=await file.text();if(id!==serial.current)return;setText(s);setFilename(file.name);}catch{setProblem("No pude leer el archivo.");}
  }
  function publish(r,ids,limit){onScope({active:true,ready:true,topics:r.topics.filter((_,i)=>ids.includes(i)),strict:assessment&&limit,title:r.title,url:r.url,partial:r.partial});}
  async function analyze(useUnit=false){
    if(loading||busy)return;
    const id=++serial.current;
    setLoading(true);setProblem("");setResult(null);onScope({active:true,ready:false,topics:[],strict});
    try{
      let body={operation:"analyze-study",reference:!assessment,type,query,pageStart,pageEnd};
      if(mode==="link"){
        const path=parsePyClassContent(url.trim(),location.hostname);
        if(path){
          const {studyPyClassMaterial}=await import("../lib/agentLabPyClassStudy.js");
          const material=await studyPyClassMaterial(useUnit?{...pending,unitId:pick}:path);
          if(id!==serial.current)return;
          if(material.units){setPending(path);setUnits(material.units);if(!material.units.length)setProblem("Esta colección no tiene unidades legibles.");return;}
          body={...body,text:material.text,title:material.title,partial:material.partial};
        }else{body.url=url.trim();}
      }else{body={...body,text:text.slice(0,55000),title:filename||"Apunte pegado",partial:text.length>55000};}
      const response=await fetch("/api/agent-lab/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const r=await response.json();
      if(id!==serial.current)return;
      if(!response.ok)throw new Error(r.error||"No pude leer el material.");
      setResult(r);const ids=r.topics.map((_,i)=>i);setSelected(ids);publish(r,ids,strict);
    }catch(e){if(id===serial.current)setProblem(e.message==="Invalid URL"?"Pegá un enlace válido, o usá la opción de archivo o texto.":e.message);}
    finally{if(id===serial.current)setLoading(false);}
  }
  function remove(){setUrl("");setText("");setFilename("");invalidate(false);}
  return <fieldset className="al-source al-study">
    <legend>{assessment?"Material visto en clase":"Material para consultar"}</legend>
    <p className="al-note">Pegá el enlace público de un manual PDF o una página web, o elegí material propio de PyClass. También podés pegar texto o adjuntar un TXT o Markdown.</p>
    <label>Cómo agregar el material<select value={mode} onChange={e=>{const next=e.target.value;setMode(next);invalidate(next==="link"?!!url.trim():!!text.trim());}}>
      <option value="link">Pegar enlace</option><option value="text">Pegar texto o adjuntar archivo</option></select></label>
    {mode==="link"?<><label>Enlace del material<input type="text" inputMode="url" maxLength={1500} value={url} placeholder="https://…" onChange={e=>{setUrl(e.target.value);invalidate(!!e.target.value.trim());}}/></label>
      {suggestedUrl&&!url&&<button type="button" className="al-tertiary" onClick={()=>{setUrl(suggestedUrl);invalidate();}}>Usar el enlace de la consigna</button>}
      <details><summary>Elegir páginas del PDF (opcional)</summary><div className="al-grid">
        <label>Desde la página<input type="number" min="1" value={pageStart} onChange={e=>{setPageStart(e.target.value);invalidate(!!url.trim());}}/></label>
        <label>Hasta la página<input type="number" min="1" value={pageEnd} onChange={e=>{setPageEnd(e.target.value);invalidate(!!url.trim());}}/></label>
      </div></details>
      </>:
      <><label>Archivo de estudio (TXT o Markdown)<input key={filename?"attached":"empty"} type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" onChange={readFile}/></label>
      {filename&&<p className="al-note">Archivo cargado: {filename}</p>}
      <label>Texto de estudio<textarea value={text} rows={4} onChange={e=>{setText(e.target.value);invalidate(!!e.target.value.trim());}}/></label></>}
    {assessment&&<label className="al-study-check"><input type="checkbox" checked={strict} onChange={e=>{const value=e.target.checked;setStrict(value);if(result)publish(result,selected,value);}}/> Evaluar solo lo que figura en el material</label>}
    <button type="button" disabled={busy||loading||(mode==="link"?!url.trim():!text.trim())} onClick={()=>analyze(false)}>{loading?"Leyendo el material…":assessment?"Usar material y revisar temas":"Usar material"}</button>
    {(url||text)&&<button type="button" className="al-tertiary" onClick={remove}> Quitar material</button>}
    {units.length>0&&<><label>Unidad para usar<select value={pick} onChange={e=>setPick(e.target.value)}><option value="">Elegí una unidad</option>{units.map(u=><option key={u.id} value={u.id}>{u.title}</option>)}</select></label>
      <button type="button" disabled={!pick||loading||busy} onClick={()=>analyze(true)}>Leer unidad seleccionada</button></>}
    {problem&&<p role="alert" className="al-warning">{problem}</p>}
    {result&&<section className="al-block"><h3>{assessment?"Temas encontrados":"Material leído"}</h3><p className="al-note">{result.title}{result.totalPages?" · "+result.totalPages+" páginas":""}{assessment?" · Desmarcá lo que no querés evaluar.":""}</p>
      {result.partial&&<p className="al-warning">PyClass seleccionó fragmentos para tu pedido. Podés ajustar las páginas si querés revisar una sección distinta.</p>}
      <details open={assessment||undefined}><summary>{assessment?"Revisar temas":"Ver fragmentos y páginas"}</summary>{result.topics.map((t,i)=><div key={i} className="al-original"><label className="al-study-check"><input type="checkbox" checked={selected.includes(i)} onChange={e=>{
        const ids=e.target.checked?[...selected,i]:selected.filter(k=>k!==i);setSelected(ids);publish(result,ids,strict);
      }}/> {t.label}{assessment&&t.page?" · pág. PDF "+t.page:""}</label><p className="al-note">{t.evidence}</p></div>)}</details>
    </section>}
    <p className="al-note">Al analizar, solo el texto de estudio se envía a Groq. No incluyas datos de alumnos. No se cambian permisos ni se guarda el material.</p>
  </fieldset>;
}
