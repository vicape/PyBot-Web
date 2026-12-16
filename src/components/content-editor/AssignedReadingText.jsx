import { t } from "../../i18n.js";
import { projectAssignedReadingDocument } from "../../platform/assignedReadingDocument.js";

function TextRuns({ runs }) {
  return runs.map((run, index) => {
    let text = run.text;
    if (run.bold) text = <strong>{text}</strong>;
    if (run.italic) text = <em>{text}</em>;
    if (run.underline) text = <u>{text}</u>;
    return <span key={index}>{text}</span>;
  });
}

function Blocks({ blocks }) {
  const output = [];
  for (let first = 0; first < blocks.length;) {
    const block = blocks[first];
    const listTag = block.type === "bulletListItem" ? "ul" : block.type === "numberedListItem" ? "ol" : null;
    if (listTag) {
      let end = first + 1;
      while (blocks[end]?.type === block.type) end++;
      const List = listTag;
      output.push(<List key={first}>
        {blocks.slice(first, end).map((item, index) =>
          <li key={index}><TextRuns runs={item.runs} /><Blocks blocks={item.children} /></li>
        )}
      </List>);
      first = end;
      continue;
    }
    const Tag = block.type === "heading" ? ["h4", "h5", "h6"][block.level - 1]
      : block.type === "quote" ? "blockquote" : "p";
    output.push(<div key={first}>
      {block.runs.length ? <Tag><TextRuns runs={block.runs} /></Tag> : null}
      <Blocks blocks={block.children} />
    </div>);
    first++;
  }
  return output;
}

export default function AssignedReadingText({ item }) {
  const document = projectAssignedReadingDocument(item);
  const fallback = item.content?.body || item.content?.instructions || item.content?.prompt;
  const hasRichText = Boolean(document?.blocks.length);
  if (!document) return typeof fallback === "string" && fallback ? (
    <p className="auth-card__muted" style={{ margin: "0.35rem 0 0", whiteSpace: "pre-wrap" }}>{fallback}</p>
  ) : null;
  if (!hasRichText && !fallback && !document.omitted) return null;
  return (
    <div className="pbc-assigned-reading-text" style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap", marginTop: "0.35rem" }}>
      {hasRichText ? <Blocks blocks={document.blocks} /> : typeof fallback === "string" && fallback ? (
        <p className="auth-card__muted" style={{ margin: "0.35rem 0 0" }}>{fallback}</p>
      ) : null}
      {document?.omitted ? <p className="auth-card__muted">{t("pcAssignedReadingPartsUnavailable")}</p> : null}
    </div>
  );
}

