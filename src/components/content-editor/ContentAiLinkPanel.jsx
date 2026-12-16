import {signedMaterialAgentLabClient} from "../../platform/materialAgentLabClient.js";
import {showMaterialAgentLab} from "../../platform/materialAgentLabVisibility.js";
import MaterialAgentLab from "./MaterialAgentLab.jsx";
import { materialAiText as t } from "./materialAiText.js";
import { useCallback, useEffect, useId, useRef, useState } from "react";

const labels = {material:"Material",example:"Example",exercise:"Exercise",assignment:"Assignment"};
const messages = {
  PT401:"Auth",
  PT404:"NotFound",
  PT429:"Limit",
  duplicate_item:"DuplicateItem",
  lesson_changed:"ChangedLesson",
  duplicate_unit:"DuplicateUnit",
  requires_private_draft:"DraftOnly",
  discarded:"AlreadyDiscarded",
};
function message(error) {
  return t(messages[error?.message] || messages[error?.code] || "GenericError");
}

export default function ContentAiLinkPanel({ client, contentId, title, canApply, onApplied, agentLabGateway }) {
  const labelId = useId();
  const panel = useRef(null);
  const inFlight = useRef(false);
  const listRequest = useRef(0);
  const [active, setActive] = useState(null);
  const [rows, setRows] = useState([]);
  const [listStatus, setListStatus] = useState("loading");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [confirmApply, setConfirmApply] = useState(false);
  const [readyAgentLab, setReadyAgentLab] = useState(null);
  const labFlag = import.meta.env.VITE_PYCLASS_MATERIAL_AGENT_LAB;
  useEffect(() => {
    if (agentLabGateway || labFlag !== "true" || !canApply || !client?.auth) return;
    let current = true;
    const gateway = signedMaterialAgentLabClient(client);
    gateway.available(contentId).then(result => {
      if (current && showMaterialAgentLab({flag:labFlag,ready:result.status==="ready",owns:true,privateDraft:canApply})) {
        setReadyAgentLab({contentId,gateway});
      }
    }).catch(() => {});
    return () => { current = false; };
  }, [agentLabGateway,canApply,client,contentId,labFlag]);
  const labGateway = agentLabGateway || (labFlag==="true" && readyAgentLab?.contentId===contentId ? readyAgentLab.gateway : null);
  const refresh = useCallback(async () => {
    const request = ++listRequest.current;
    setListStatus("loading");
    try {
      const {data,error:err} = await client.rpc("pyclass_ai_content_link_list",{p_content_id:contentId});
      if (err) throw err;
      if (request === listRequest.current) {
        setRows(data ?? []);
        setListStatus("ready");
      }
    } catch {
      if (request === listRequest.current) setListStatus("error");
    }
  },[client,contentId]);
  useEffect(() => {
    void refresh();
    const refreshOnFocus = () => {
      if (panel.current?.open && !inFlight.current) void refresh();
    };
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      listRequest.current++;
      window.removeEventListener("focus", refreshOnFocus);
    };
  },[refresh]);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setActive(null), Math.max(0, new Date(active.until).getTime()-Date.now()));
    return () => clearTimeout(timer);
  }, [active]);

  const run = async (task) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);setError("");setNotice("");
    try { await task(); }
    catch (err) { setError(message(err)); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const generate = () => run(async () => {
    const { data, error: err } = await client.rpc("pyclass_ai_content_link_create_context",{p_content_id:contentId});
    if (err || !/^pcl_[a-f0-9]{64}$/.test(data?.code ?? "")) throw err ?? new Error();
    const url = new URL("/api/pyclass/v1/link", window.location.origin);
    url.hash = data.code;
    setActive({url:url.href,until:data.expires_at});
    setNotice(t("Generated"));
  });

  const revoke = () => run(async () => {
    const {error:err} = await client.rpc("pyclass_ai_content_link_revoke",{p_content_id:contentId});
    if (err) throw err;
    setActive(null);
    setNotice(t("Revoked"));
  });
  const open = (id) => run(async () => {
    setConfirmApply(false);
    const {data,error:err} = await client.rpc("pyclass_ai_content_link_read",{p_content_id:contentId,p_proposal_id:id});
    if (err || !data) throw err ?? new Error();
    setSelected(id);setPreview(data);
  });
  const apply = () => run(async () => {
    const {data,error:err} = await client.rpc("pyclass_ai_content_link_apply",{p_content_id:contentId,p_proposal_id:selected});
    if (err || data?.applied !== true) throw err ?? new Error();
    setSelected(null);setPreview(null);setConfirmApply(false);
    await refresh();
    setNotice(t("Added"));
    onApplied?.();
  });
  const discard = () => run(async () => {
    const {data,error:err} = await client.rpc("pyclass_ai_content_link_discard",{p_content_id:contentId,p_proposal_id:selected});
    if (err || data !== true) throw err ?? new Error();
    setSelected(null);setPreview(null);setConfirmApply(false);
    await refresh();
    setNotice(t("Discarded"));
  });
  const copy = async () => {
    if (!active || Date.parse(active.until) <= Date.now()) return;
    try { await navigator.clipboard.writeText(active.url); setNotice(t("Copied")); }
    catch { setNotice(t("CopyFallback")); }
  };

  return (
    <details ref={panel} className="pbc-panel-card" id="propuestas-ia"
      onToggle={(e) => { if (e.target === e.currentTarget && e.currentTarget.open && !inFlight.current) void refresh(); }}
      style={{marginBlock:"0.2rem",padding:"0.85rem",flex:"1 0 100%",order:1,boxSizing:"border-box",minWidth:0}}>
      <summary style={{cursor:"pointer"}}>{t("Panel")}{listStatus === "ready" && rows.length ? ` (${rows.length})` : ""}</summary>
      <p>{t("Help")}</p>
      <div>
        {!active && <button type="button" className="pbc-btn pbc-btn--ghost" onClick={generate} disabled={busy}>
          {t("Generate")}
        </button>}
        {active && <div>
          <label htmlFor={labelId}>{t("Temporary")} {title}</label>
          <input id={labelId} type="text" readOnly value={active.url}
            spellCheck={false} autoComplete="off" onFocus={(e) => e.target.select()} style={{width:"100%"}} />
          <button type="button" className="pbc-btn pbc-btn--ghost" onClick={copy} disabled={busy}>{t("Copy")}</button>
          <p>{t("Sharing")}</p>
        </div>}
        {" "}
        <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={revoke} disabled={busy}>{t("Revoke")}</button>
      </div>
      {canApply && labGateway ? <MaterialAgentLab key={contentId} gateway={labGateway} contentId={contentId} title={title} onSaved={refresh} /> : null}
      <h2>{t("Proposals")}</h2>
      <p>{t("ApplyHelp")}</p>
      <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm"
        onClick={() => void refresh()} disabled={busy || listStatus === "loading"}>{t("Refresh")}</button>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {listStatus === "loading" ? <p role="status">{t("Loading")}</p> : null}
      {listStatus === "error" ? <p role="alert">{t("LoadError")}</p> : null}
      {listStatus === "ready" && (rows.length ? (
        <ul>{rows.map((row) => <li key={row.id}>
          <button type="button" className="pbc-btn pbc-btn--ghost" disabled={busy}
            onClick={() => open(row.id)}>{t("Review")} {row.title}</button>
        </li>)}</ul>
      ) : <p>{t("Empty")}</p>)}
      {preview ? (
        <section aria-label={t("Preview")}>
          <h2>{preview.title}</h2>
          {(preview.units ?? []).map((unit, ui) => <div key={ui}>
            <h3>{unit.title}</h3>
            {unit.lessons.map((lesson,li) => <details key={li}>
              <summary>{lesson.title}</summary>
              {lesson.items.map((item,mi) => <div key={mi}>
                <h4>{item.title} · {labels[item.kind] ? t(labels[item.kind]) : item.kind}</h4>
                <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{item.text}</pre>
              </div>)}
            </details>)}
          </div>)}
          {(preview.add_to_lessons ?? []).map((group) => <details key={group.lesson_ref}>
            <summary>{t("Lesson")} {group.lesson_title}</summary>
            {group.items.map((item,mi) => <div key={mi}>
              <h4>{item.title} · {labels[item.kind] ? t(labels[item.kind]) : item.kind}</h4>
              <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{item.text}</pre>
            </div>)}
          </details>)}
          {!canApply ? <p>{t("Private")}</p> : null}
          {confirmApply ? <p>{t("ConfirmHelp").replace("{title}", () => title)}</p> : null}
          {canApply && (confirmApply
            ? <button type="button" className="pbc-btn pbc-btn--primary" onClick={apply} disabled={busy}>{t("Confirm")}</button>
            : <button type="button" className="pbc-btn pbc-btn--primary" onClick={() => setConfirmApply(true)} disabled={busy}>{t("Apply")}</button>)}
          {" "}
          <button type="button" className="pbc-btn pbc-btn--ghost" onClick={discard} disabled={busy}>{t("Discard")}</button>
          {" "}
          <button type="button" className="pbc-btn pbc-btn--ghost"
            onClick={() => {setPreview(null);setSelected(null);setConfirmApply(false);}} disabled={busy}>{t("Close")}</button>
        </section>
      ) : null}
    </details>
  );
}
