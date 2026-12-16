const supported = new Set(["paragraph", "heading", "bulletListItem", "numberedListItem", "quote"]);
const readable = new Set(["material", "example"]);

/**
 * Safe visual projection of a read-only assigned item (never the live author document).
 * Do not pass an original BlockNote node, href, file, custom block, or attribute to a renderer.
 */
export function projectAssignedReadingDocument(item) {
  const source = item?.content?.document_json;
  if (!readable.has(item?.type) || !Array.isArray(source) || !source.length) return null;
  let omitted = false;
  let remainingNodes = 240;
  let remainingText = 32000;
  const walk = (list, depth) => {
    if (!Array.isArray(list)) return [];
    if (depth > 6) { omitted = true; return []; }
    const output = [];
    for (const block of list) {
      if (--remainingNodes < 0) { omitted = true; break; }
      if (!supported.has(block?.type)) { omitted = true; continue; }
      const runs = [];
      if (Array.isArray(block.content)) {
        for (const node of block.content) {
          if (--remainingNodes < 0) { omitted = true; break; }
          if (node?.type !== "text" || typeof node.text !== "string") { omitted = true; continue; }
          const text = node.text.slice(0, remainingText);
          remainingText -= text.length;
          if (text.length !== node.text.length) omitted = true;
          if (!text) continue;
          runs.push({
            text,
            bold: node.styles?.bold === true,
            italic: node.styles?.italic === true,
            underline: node.styles?.underline === true,
          });
        }
      } else if (block.content != null) {
        omitted = true;
      }
      const children = walk(block.children, depth + 1);
      if (!runs.some((run) => run.text.trim()) && !children.length) continue;
      const level = block.props?.level;
      output.push({
        type: block.type,
        level: Number.isInteger(level) && level >= 1 && level <= 3 ? level : 1,
        runs,
        children,
      });
    }
    return output;
  };
  const blocks = walk(source, 0);
  return { blocks, omitted };
}

