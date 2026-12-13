import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { CourseCards } from "../pybotclass/layout/PyBotClassHome.jsx";
import { fetchPreviewActivities, fetchPreviewActivity, fetchPreviewCourses, fetchPreviewUsers } from "../../platform/adminUserCoursesApi.js";
import { fetchAdminAcademicDetail } from "../../platform/adminApi.js";
import { selectAdminActivityPreview } from "../../platform/adminAcademicPreview.js";
import { normalizeCourseRole } from "../../platform/courseRole.js";

const SnapshotViewer=lazy(()=>import("../content-editor/AssignedContentSnapshotViewer.jsx"));
const LessonViewer=lazy(()=>import("../content-editor/AssignedLessonViewer.jsx"));

function usePreviewPages(load, initial) {
  const [request,setRequest]=useState({cursor:initial});
  const [state,setState]=useState({rows:[],next:null,error:null,loading:true});
  useEffect(()=>{
    let live=true;
    load(request.cursor).then((r)=>{
      if (live) setState((prev)=>({
        ...(r.error ? prev : { rows: request.cursor === initial ? r.rows : [...prev.rows,...r.rows], next:r.next }),
        error:r.error,
        loading:false,
      }));
    },()=>{ if(live) setState((prev)=>({...prev,error:"No se pudo cargar esta vista.",loading:false})); });
    return ()=>{live=false;};
  },[load,initial,request]);
  const queue=(cursor)=>{
    setState((prev)=>({...prev,error:null,loading:true}));
    setRequest({cursor});
  };
  return {...state, more:()=>queue(state.next), retry:()=>queue(request.cursor)};
}

function Paging({ state }) {
  if(state.loading) return <p role="status">Cargando…</p>;
  if(state.error) return <p role="alert" className="pbc-alert pbc-alert--error">
    {state.error} <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={state.retry}>Reintentar</button>
  </p>;
  return state.next!==null ? <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={state.more}>Cargar más</button> : null;
}

export function AccountPicker({ query, choose }) {
  const load=useMemo(()=>after=>fetchPreviewUsers({query,after}),[query]);
  const state=usePreviewPages(load,null);
  return (
    <>
      {!state.loading && !state.error && !state.rows.length ? <p>No encontré cuentas.</p> : null}
      <ul>{state.rows.map((u)=><li key={u.id}>
        <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={()=>choose(u)}>
          {u.display_name || u.email || "Cuenta sin nombre"}{u.display_name && u.email ? ` · ${u.email}` : ""}
        </button>
      </li>)}</ul>
      <Paging state={state} />
    </>
  );
}

function ArchivedLesson({ id }) {
  const [res,setRes]=useState(null);
  useEffect(()=>{
    let live=true;
    fetchAdminAcademicDetail("lesson",id).then(
      (value)=>{ if(live)setRes(value); },
      ()=>{ if(live)setRes({error:"No se pudo cargar la lección."}); }
    );
    return ()=>{live=false;};
  },[id]);
  if(!res)return <p role="status">Cargando lección…</p>;
  if(res.error)return <p role="alert">{res.error}</p>;
  return <Suspense fallback={<p role="status">Abriendo lección…</p>}>
    <LessonViewer key={id} lessonId={id} initialContent={res.row.document_json} />
  </Suspense>;
}

function ActivityDetail({ subject, course, id }) {
  const [response,setResponse]=useState(null);
  useEffect(()=>{
    let live=true;
    fetchPreviewActivity(subject,course,id).then(
      (r)=>{if(live)setResponse(r);},
      ()=>{if(live)setResponse({error:"No se pudo abrir la actividad."});}
    );
    return ()=>{live=false;};
  },[subject,course,id]);
  if(!response)return <p role="status">Cargando actividad…</p>;
  if(response.error)return <p role="alert">{response.error}</p>;
  const row=response.row;
  const data=selectAdminActivityPreview(row);
  return <>
    {row.description ? <p>{row.description}</p> : null}
    {data.kind==="snapshot" ? <Suspense fallback={<p role="status">Abriendo material…</p>}>
      <SnapshotViewer snapshot={data.snapshot} interactive={false} />
    </Suspense> : data.kind==="lesson" ? <ArchivedLesson id={data.id} /> : null}
    {row.starter_code ? <details><summary>Código inicial</summary><pre style={{whiteSpace:"pre-wrap"}}>{row.starter_code}</pre></details> : null}
  </>;
}

function ActivityPreview({ row, subject, course }) {
  const [open,setOpen]=useState(false);
  return <li style={{marginBlock:"0.6rem"}}>
    <details onToggle={(e)=>setOpen(e.currentTarget.open)}>
      <summary>{row.title}{row.due_at ? ` · ${new Date(row.due_at).toLocaleDateString()}` : ""}</summary>
      {open ? <ActivityDetail subject={subject} course={course} id={row.activity_id} /> : null}
    </details>
  </li>;
}

function UserCourse({ user, course, back }) {
  const load=useMemo(()=>offset=>fetchPreviewActivities(user.id,course.course_id,offset),[user.id,course.course_id]);
  const state=usePreviewPages(load,0);
  const role=normalizeCourseRole(course.my_course_role);
  return (
    <section aria-label="Vista del curso">
      <button type="button" className="pbc-btn pbc-btn--ghost" onClick={back}>Volver a Mis cursos</button>
      <h3>{course.course_title}</h3>
      <p>{role==="teacher" ? "Como docente" : role==="student" ? "Como alumno" : "Vista de lectura"} · Actividades visibles para esta cuenta</p>
      <ul>{state.rows.map((row)=><ActivityPreview key={row.activity_id} row={row} subject={user.id} course={course.course_id} />)}</ul>
      {!state.loading && !state.error && !state.rows.length ? <p>No hay actividades visibles.</p> : null}
      <Paging state={state} />
    </section>
  );
}

function UserCourses({ user, close }) {
  const load=useMemo(()=>offset=>fetchPreviewCourses(user.id,offset),[user.id]);
  const state=usePreviewPages(load,0);
  const [course,setCourse]=useState(null);
  const [filter,setFilter]=useState("");
  const [role,setRole]=useState("");
  const [org,setOrg]=useState("");
  const orgs=useMemo(()=>[...new Map(state.rows.filter((c)=>c.org_id).map((c)=>[c.org_id,c.org_name||"Institución"]))],[state.rows]);
  const q=filter.toLowerCase().trim();
  const visible=state.rows.filter((c)=>
    (!q || c.course_title?.toLowerCase().includes(q) || c.org_name?.toLowerCase().includes(q)) &&
    (!role || normalizeCourseRole(c.my_course_role)===role) && (!org || c.org_id===org)
  );
  return (
    <>
      <p><strong>Viendo la cuenta de {user.display_name || user.email || "este usuario"}</strong> · Solo lectura</p>
      <button type="button" className="pbc-btn pbc-btn--ghost" onClick={close}>Cambiar usuario</button>
      {course ? <UserCourse key={course.course_id} user={user} course={course} back={()=>setCourse(null)} /> : <>
        <h3>Mis cursos</h3>
        <div className="pbc-filter-tabs" aria-label="Filtros de cursos">
          <label>Buscar curso <input className="pbc-input" value={filter} onChange={(e)=>setFilter(e.target.value)} /></label>
          <label>Rol <select className="pbc-input" value={role} onChange={(e)=>setRole(e.target.value)}>
            <option value="">Todos</option><option value="teacher">Docente</option><option value="student">Alumno</option>
          </select></label>
          <label>Institución <select className="pbc-input" value={org} onChange={(e)=>setOrg(e.target.value)}>
            <option value="">Todas</option>{orgs.map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select></label>
        </div>
        {state.rows.length || (!state.loading&&!state.error) ? (
          <CourseCards filtered={visible} readOnly onPreviewCourse={setCourse} />
        ) : null}
        <Paging state={state} />
      </>}
    </>
  );
}

export default function AdminUserCoursesPanel() {
  const [text,setText]=useState("");
  const [query,setQuery]=useState("");
  const [user,setUser]=useState(null);
  return (
    <section aria-label="Cursos por usuario">
      <h2>Cursos por usuario</h2>
      <p>Consulta desde tu cuenta de SuperAdmin, sin cambiar de sesión, registrar progreso ni editar datos.</p>
      {user ? <UserCourses key={user.id} user={user} close={()=>setUser(null)} /> : <>
        <form onSubmit={(e)=>{e.preventDefault();setQuery(text.trim());}} style={{marginBlock:"0.75rem"}}>
          <label>Nombre o correo <input className="pbc-input" value={text} onChange={(e)=>setText(e.target.value)} maxLength={120} /></label>{" "}
          <button type="submit" className="pbc-btn pbc-btn--primary">Buscar usuario</button>
        </form>
        <AccountPicker key={query} query={query} choose={setUser} />
      </>}
    </section>
  );
}
