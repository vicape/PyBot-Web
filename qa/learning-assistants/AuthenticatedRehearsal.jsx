import React,{useState} from "react";
import "../../src/pages/agent-lab.css";

export default function AuthenticatedRehearsal({transport}){
  const [token,setToken]=useState(null), [profile,setProfile]=useState(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState(""), [hint,setHint]=useState(null);
  async function act(work){
    if(busy)return;
    setError("");setBusy(true);
    try{await work();}
    catch(e){
      if(e.status===401){setToken(null);setProfile(null);setHint(null);}
      setError(e.message);
    }
    finally{setBusy(false);}
  }
  function signIn(event){
    event.preventDefault();
    const form=event.currentTarget;
    const credentials=new FormData(form);
    act(async()=>{
      const session=await transport("/session",{email:credentials.get("email"),password:credentials.get("password")});
      const next=await transport("/progress",{},session.token);
      setToken(session.token);setProfile(next);
      form.reset();
    });
  }
  function ask(resource,step=0){
    act(async()=>{
      setHint(null);
      const next=await transport("/hint",{resource,step},token);
      setHint({...next,resource});
    });
  }
  const teacher=["course-wide-assigned-lesson","targeted-assigned-lesson"].includes(profile?.scope);
  return <main className="agent-lab-scroll" aria-label="Prueba autenticada de PyClass">
    <div className="al-shell">
      <header className="al-header"><div><p className="al-eyebrow">PyClass · Solo prueba local</p><h1>{!profile?"Entrá a la prueba de PyClass":teacher?"Asistente docente":"Tutor del alumno"}</h1>
        <p>Curso ficticio de Ecosistemas. No se accede a información real.</p></div>
        {profile&&<button type="button" className="al-secondary" disabled={busy} onClick={()=>{setToken(null);setProfile(null);setHint(null);setError("");}}>Cerrar sesión</button>}
      </header>
      {!profile&&<form className="al-panel al-create" onSubmit={signIn}>
        <label>Correo de prueba<input autoComplete="username" name="email" type="email" required/></label>
        <label>Contraseña de prueba<input autoComplete="current-password" name="password" type="password" required/></label>
        <button type="submit" className="al-primary" disabled={busy}>Entrar</button>
      </form>}
      {profile&&<section className="al-panel" aria-labelledby="rehearsal-progress">
        <h2 id="rehearsal-progress">{teacher?"Avance de esta lección":"Tu avance en esta lección"}</h2>
        {teacher?<p><strong>{profile.completedAll} de {profile.learners}</strong> estudiantes completaron todos los elementos habilitados.</p>
          :<><p><strong>{profile.done}/{profile.enabled}{profile.percent!=null?" · "+profile.percent+"%":""}</strong> completados.</p>
          {profile.percent!=null&&<progress aria-label="Avance de esta lección" value={profile.percent} max="100"/>}
          <div className="al-grid">
            <button type="button" className="al-primary" disabled={busy} onClick={()=>ask("lesson")}>Pedir una pista</button>
            <button type="button" className="al-secondary" disabled={busy} onClick={()=>ask("evaluation")}>Abrir evaluación de prueba</button>
          </div></>}
        <p className="al-note">Fuente: registros de esta lección en la base de prueba.</p>
      </section>}
      {busy&&<p role="status">Consultando…</p>}
      {error&&<p role="alert" className="al-warning">{error}</p>}
      {hint&&<section className="al-panel" aria-live="polite"><h2>{hint.restricted?"Ayuda restringida":"Pista "+(hint.step+1)}</h2><p>{hint.hint}</p>
        {!hint.restricted&&hint.step<2&&<button type="button" className="al-secondary" disabled={busy} onClick={()=>ask(hint.resource,hint.step+1)}>Otra pista</button>}</section>}
    </div>
  </main>;
}
