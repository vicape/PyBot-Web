import {useCallback,useEffect,useMemo,useState} from "react";
import {TYPES} from "../lib/agentLabDraft.js";
import {getLabProfileClient} from "../lib/agentLabProfileClient.js";
export default function AgentLabProfileEditor({onTry}){
 const db=useMemo(()=>getLabProfileClient(),[]);
 const [session,setSession]=useState(null),[email,setEmail]=useState(""),[password,setPassword]=useState("");
 const [scope,setScope]=useState("common"),[instructions,setInstructions]=useState(""),[rows,setRows]=useState([]),[active,setActive]=useState(null);
 const [editor,setEditor]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[note,setNote]=useState("");
 const refresh=useCallback(async()=>{
  const a=await Promise.all([db.from("agent_lab_profile_versions").select("id,scope,instructions,created_at").eq("scope",scope).order("created_at",{ascending:false}).limit(50),
    db.from("agent_lab_profile_active").select("revision_id").eq("scope",scope).maybeSingle(),
    db.from("agent_lab_profile_editors").select("user_id").limit(1),
    db.rpc("is_super_admin")]);
  if(a[0].error||a[1].error)throw new Error("No pude cargar los perfiles de prueba.");
  setRows(a[0].data||[]);setActive(a[1].data?.revision_id||null);setEditor(!!a[2].data?.length||a[3].data===true);
 },[db,scope]);
 useEffect(()=>{
  let alive=true;db.auth.getSession().then(({data})=>{if(alive)setSession(data?.session||null);});
  const {data}=db.auth.onAuthStateChange((_event,s)=>{if(alive)setSession(s);});
  return ()=>{alive=false;data.subscription.unsubscribe();};
 },[db]);
 useEffect(()=>{
  if(session)refresh().catch(e=>setError(e.message));
  else{setRows([]);setEditor(false);setActive(null);}
 },[session,refresh]);
 async function act(fn){setBusy(true);setNote("");setError("");try{await fn();}catch(e){setError(e.message||"No pude guardar el cambio.");}finally{setBusy(false);}}
 async function save(){
  const {error:e}=await db.from("agent_lab_profile_versions").insert({scope,instructions:instructions.trim()});
  if(e)throw new Error("No pude guardar el borrador. Revisá tus permisos y la longitud del texto.");
  await refresh();setInstructions("");setNote("Versión guardada. Todavía no está activa.");
 }
 async function activate(id){
  const values={revision_id:id,published_by:session.user.id,published_at:new Date().toISOString()};
  const r=active?await db.from("agent_lab_profile_active").update(values).eq("scope",scope).eq("revision_id",active).select("revision_id"):
    await db.from("agent_lab_profile_active").insert({scope,revision_id:id}).select("revision_id");
  if(r.error||r.data?.length!==1){await refresh();throw new Error("No se activó. Quizás cambió la versión vigente; revisá la lista e intentá otra vez.");}
  onTry(null);await refresh();setNote("Versión activa en Agent Lab de pruebas.");
 }
 return <section className="al-panel" aria-labelledby="lab-profile-admin-title">
   <h2 id="lab-profile-admin-title">Perfiles pedagógicos de prueba</h2>
   <p className="al-note">Los borradores no se usan al generar hasta activarlos. Podés probar un borrador o volver a una versión anterior. No incluyas datos de alumnos.</p>
   {!session?<form onSubmit={e=>{e.preventDefault();act(async()=>{const {error:e}=await db.auth.signInWithPassword({email:email.trim(),password});setPassword("");if(e)throw new Error("No pude abrir la sesión de pruebas. Usá la cuenta que creaste para el entorno de pruebas.");});}}>
     <label>Correo de la cuenta de pruebas<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required autoComplete="username"/></label>
     <label>Contraseña de pruebas<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required autoComplete="current-password"/></label>
     <button type="submit" disabled={busy}>Entrar al entorno de pruebas</button>
   </form>:<>
     <button type="button" onClick={()=>act(async()=>{await db.auth.signOut();onTry(null);setInstructions("");})}>Cerrar sesión de pruebas</button>
     {!editor?<p className="al-note">Esta cuenta puede usar los perfiles activos pero no modificarlos.</p>:<>
       <label>Perfil<select value={scope} onChange={e=>{setScope(e.target.value);setInstructions("");setRows([]);setActive(null);}}><option value="common">Reglas comunes</option>{Object.entries(TYPES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
       <label>Instrucciones pedagógicas<textarea rows={4} value={instructions} maxLength={1300} onChange={e=>setInstructions(e.target.value)}/></label>
       <button type="button" disabled={busy||instructions.trim().length<10} onClick={()=>act(save)}>Guardar nueva versión</button>
       {rows.map(row=><div className="al-original" key={row.id}>
         <p className="al-note">{row.id===active?"Activa":"Versión guardada"} · {new Date(row.created_at).toLocaleString("es-AR")}</p>
         <p className="al-text">{row.instructions}</p>
         <button type="button" className="al-tertiary" onClick={()=>setInstructions(row.instructions)}>Usar como base</button>
         <button type="button" className="al-tertiary" disabled={busy} onClick={()=>{onTry({id:row.id,scope});setNote("Versión seleccionada para la próxima generación, sin activarla.");}}>Probar esta versión</button>
         {row.id!==active&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm("¿Activar esta versión para Agent Lab de pruebas?"))act(()=>activate(row.id));}}>Activar esta versión</button>}
       </div>)}
     </>}
   </>}
   {error&&<p role="alert" className="al-warning">{error}</p>}{note&&<p role="status">{note}</p>}
 </section>;
}
