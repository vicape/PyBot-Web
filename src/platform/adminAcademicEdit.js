// The database independently enforces this same editable field boundary.
const specs = Object.freeze({
  contents: ["content", "learning_contents", "id,title,description"],
  units: ["unit", "content_units", "id,title,description"],
  lessons: ["lesson", "content_lessons", "id,title,description,document_json"],
  items: ["item", "content_items", "id,title,content"],
  blocks: ["block", "lesson_blocks", "id,title,content,starter_code"],
  rubrics: ["rubric", "rubric_templates", "id,name,description"],
  templateCriteria: ["templateCriterion", "rubric_template_criteria", "id,name,description"],
  templateLevels: ["templateLevel", "rubric_template_levels", "id,name,descriptor"],
  activityCriteria: ["activityCriterion", "activity_rubric_criteria", "id,name,description"],
  activityLevels: ["activityLevel", "activity_rubric_levels", "id,name,descriptor"],
});

export function academicEditSpec(section) {
  return Object.hasOwn(specs, section) ? specs[section] : null;
}

export function academicEditValues(kind, row) {
  const title = row.title ?? row.name ?? null;
  if (kind === "item") return { title, body: row.content?.body ?? null, document: row.content?.document_json ?? null };
  if (kind === "block") return { title, body: row.content ?? null, starterCode: row.starter_code ?? null };
  const values = { title, description: row.description ?? row.descriptor ?? null };
  return kind === "lesson" ? { ...values, document: row.document_json ?? null } : values;
}

export function changedAcademicFields(original, draft) {
  return Object.fromEntries(Object.entries(draft).filter(([key, value]) =>
    Object.hasOwn(original, key) && JSON.stringify(value) !== JSON.stringify(original[key])
  ));
}
