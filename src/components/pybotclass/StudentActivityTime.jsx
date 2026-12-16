import {useId,useState,useRef,useEffect} from "react";
import {t} from "../../i18n.js";
import {fetchStudentActivityTime} from "../../platform/studentActivityTime.js";

function format(ms){
  if(ms===0)return "0 s";
  if(ms<1000)return "< 1 s";
  const seconds=Math.floor(ms/1000);
  const h=Math.floor(seconds/3600),m=Math.floor(seconds/60)%60,s=seconds%60;
  return [h?h+" h":"",m?m+" min":"",s?s+" s":""].filter(Boolean).join(" ");
}

export default function StudentActivityTime({workspace,load=fetchStudentActivityTime}) {
  const opts=workspace.timeActivities;
  const label=useId();
  const [selected,setSelected]=useState("");
  const [status,setStatus]=useState(null);
  const inFlight=useRef(0);
  const activityId=opts.some(a=>a.id===selected)?selected:opts[0]?.id;
  useEffect(()=>()=>{inFlight.current++;},[workspace]);
  if(!activityId)return null;
  const consult=async()=>{
    const request=++inFlight.current;
    setStatus({activityId,state:"loading"});
    let data;
    try {data=await load({activityId,workspace,...workspace.scope});}
    catch {data={state:"unavailable"};}
    if(request===inFlight.current)setStatus({...data,activityId});
  };
  const current=status?.activityId===activityId?status:null;
  return <details className="pbc-panel-card">
    <summary>{t("pcOwnActivityTimeTitle")}</summary>
    <p className="pbc-muted">{t("pcOwnActivityTimeScope")}</p>
    <div className="pbc-stack">
      <label htmlFor={label}>{t("pcOwnActivityTimeChoose")}</label>
      <select id={label} value={activityId} onChange={e=>{inFlight.current++;setSelected(e.target.value);setStatus(null);}} style={{width:"100%",maxWidth:"28rem"}}>
        {opts.map(a=><option key={a.id} value={a.id}>{a.title}</option>)}
      </select>
      <button className="pbc-btn pbc-btn--ghost pbc-btn--sm" type="button"
        onClick={()=>void consult()} disabled={current?.state==="loading"}>{t("pcOwnActivityTimeCheck")}</button>
      {current && <p role="status">{current.state==="recorded"?format(current.ms):current.state==="loading"?t("pcLoadingGeneric"):
        current.state==="untracked"?t("pcOwnActivityTimeUntracked"):t("pcOwnActivityTimeUnavailable")}</p>}
    </div>
  </details>;
}
