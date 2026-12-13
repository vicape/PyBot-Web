/**
 * Progressive disclosure reader for multi-lesson assigned/shared content.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  buildSnapshotReaderModel,
  findLessonIndex,
} from "../src/platform/contentSnapshotReader.js";
import { PYBOTCLASS_STRINGS } from "../src/i18n/pybotclass.js";
import { SUPPORTED_LANGS } from "../src/i18n.js";

const root = resolve(import.meta.dirname, "..");
const viewerSrc = readFileSync(
  resolve(root, "src/components/content-editor/AssignedContentSnapshotViewer.jsx"),
  "utf8",
);
const sharedSrc = readFileSync(resolve(root, "src/pages/SharedContentPage.jsx"), "utf8");
const cssSrc = readFileSync(resolve(root, "src/styles/pybotclass-dashboard.css"), "utf8");
const lessonCss = readFileSync(resolve(root, "src/styles/lesson-blocknote.css"), "utf8");
const blockNoteEditorCss = readFileSync(
  resolve(root, "node_modules/@blocknote/core/src/editor/editor.css"),
  "utf8",
);
const blockNoteBlockCss = readFileSync(
  resolve(root, "node_modules/@blocknote/core/src/editor/Block.css"),
  "utf8",
);

const contentSnapshot = {
  sourceType: "content",
  sourceId: "c1",
  title: "Curso Python",
  description: "Introducción",
  units: [
    {
      id: "u1",
      title: "Unidad A",
      position: 0,
      unitType: "chapter",
      estimatedMinutes: 30,
      lessons: [
        {
          id: "l1",
          title: "Lección 1",
          position: 0,
          itemType: "lesson",
          estimatedMinutes: 10,
          document_json: [{ id: "b1", type: "paragraph", content: [] }],
        },
        {
          id: "l2",
          title: "Lección 2",
          position: 1,
          itemType: "theory",
          estimatedMinutes: 15,
          document_json: [{ id: "b2", type: "paragraph", content: [] }],
        },
      ],
    },
    {
      id: "u2",
      title: "Unidad B",
      position: 1,
      unitType: "unit",
      lessons: [
        {
          id: "l3",
          title: "Lección 3",
          position: 0,
          itemType: "activity",
          document_json: [{ id: "b3", type: "paragraph", content: [] }],
        },
      ],
    },
  ],
};

const unitSnapshot = {
  sourceType: "unit",
  sourceId: "u1",
  title: "Solo unidad",
  description: "Desc",
  unitType: "unit",
  estimatedMinutes: 20,
  lessons: [
    {
      id: "a",
      title: "A",
      position: 1,
      itemType: "lesson",
      document_json: [{ id: "x", type: "paragraph", content: [] }],
    },
    {
      id: "b",
      title: "B",
      position: 0,
      itemType: "quiz",
      estimatedMinutes: 5,
      document_json: [{ id: "y", type: "paragraph", content: [] }],
    },
  ],
};

test("content model: ordered lessons follow unit then lesson order; overview units omit documents", () => {
  const model = buildSnapshotReaderModel(contentSnapshot);
  assert.equal(model.mode, "multi");
  assert.equal(model.sourceType, "content");
  assert.deepEqual(
    model.orderedLessons.map((l) => l.id),
    ["l1", "l2", "l3"],
  );
  assert.equal(model.orderedLessons[1].unitId, "u1");
  assert.equal(model.orderedLessons[2].unitId, "u2");
  assert.equal(model.orderedLessons[2].unitTitle, "Unidad B");
  assert.equal(model.orderedLessons[0].flatIndex, 0);
  assert.equal(model.orderedLessons[2].flatIndex, 2);

  // Overview unit lesson rows are metadata-only (no document_json)
  for (const unit of model.units) {
    for (const lesson of unit.lessons) {
      assert.equal("document_json" in lesson, false);
      assert.ok(lesson.title);
      assert.ok(lesson.itemType);
    }
  }
});

test("content next/previous crosses unit boundaries in pedagogical order", () => {
  const model = buildSnapshotReaderModel(contentSnapshot);
  const idx = findLessonIndex(model.orderedLessons, "l2");
  assert.equal(idx, 1);
  assert.equal(model.orderedLessons[idx - 1].id, "l1");
  assert.equal(model.orderedLessons[idx + 1].id, "l3");
  assert.equal(model.orderedLessons[idx + 1].unitId, "u2");
});

test("unit model: previous/next stay within assigned unit; position sort preserved", () => {
  const model = buildSnapshotReaderModel(unitSnapshot);
  assert.equal(model.mode, "multi");
  assert.equal(model.sourceType, "unit");
  assert.equal(model.units.length, 1);
  assert.deepEqual(
    model.orderedLessons.map((l) => l.id),
    ["b", "a"],
  );
  assert.ok(model.orderedLessons.every((l) => l.unitId === "u1"));
  assert.equal(findLessonIndex(model.orderedLessons, "missing"), -1);
});

test("single-item snapshots stay in single mode (no forced overview)", () => {
  assert.equal(buildSnapshotReaderModel({ sourceType: "lesson", sourceId: "x" }).mode, "single");
  assert.equal(buildSnapshotReaderModel({ sourceType: "exercise", sourceId: "x" }).mode, "single");
  assert.equal(buildSnapshotReaderModel({ sourceType: "task", sourceId: "x" }).mode, "single");
});

test('AC1: For sourceType="content" and sourceType="unit", default view does not render all lesson documents', () => {
  assert.match(viewerSrc, /ProgressiveMultiLessonReader/);
  assert.match(viewerSrc, /buildSnapshotReaderModel/);
  assert.match(viewerSrc, /pbc-content-reader--overview/);
  assert.match(viewerSrc, /pcViewStructure/);
  assert.match(viewerSrc, /pcPrevious/);
  assert.match(viewerSrc, /pcLessonPosition/);
  assert.match(viewerSrc, /aria-expanded/);
  assert.match(viewerSrc, /aria-current/);
  // Contract phrase from AC1 / TARGET EXPERIENCE
  assert.match(
    viewerSrc,
    /sourceType="content" and sourceType="unit"/,
  );

  // Default multi path must not map all lessons to ReadOnlyDoc
  assert.doesNotMatch(
    viewerSrc,
    /type === "content"[\s\S]*units[\s\S]*\.map\([\s\S]*ReadOnlyDoc/,
  );
  assert.doesNotMatch(
    viewerSrc,
    /type === "unit"[\s\S]*lessons[\s\S]*\.map\([\s\S]*ReadOnlyDoc/,
  );

  // Exactly one ReadOnlyDoc in lesson mode path (selected lesson only)
  const lessonModeBlock = viewerSrc.match(
    /function LessonMode[\s\S]*?function ProgressiveMultiLessonReader/,
  );
  assert.ok(lessonModeBlock, "LessonMode must exist");
  const readOnlyInLessonMode = lessonModeBlock[0].match(/<ReadOnlyDoc/g) || [];
  assert.equal(readOnlyInLessonMode.length, 1);

  // Single-item preservation
  assert.match(viewerSrc, /type === "lesson"/);
  assert.match(viewerSrc, /type === "exercise" \|\| type === "task"/);
  assert.match(viewerSrc, /BlockCard/);
});

test("no fake progress/completion/read telemetry in reader", () => {
  assert.doesNotMatch(viewerSrc, /markAsRead|lessonCompleted|completionPercent|timeOnPage|pcProgress|pcCompleted|pcPercentRead/);
  assert.doesNotMatch(viewerSrc, /checkmark|percent complete|% complete/i);
  const modelSrc = readFileSync(resolve(root, "src/platform/contentSnapshotReader.js"), "utf8");
  assert.doesNotMatch(modelSrc, /markAsRead|lessonCompleted|completionPercent|timeOnPage/);
});

test("SharedContentPage uses progressive viewer; no scroll-to-anchor TOC reader", () => {
  assert.match(sharedSrc, /AssignedContentSnapshotViewer/);
  assert.doesNotMatch(sharedSrc, /ContentTableOfContents/);
  assert.doesNotMatch(sharedSrc, /scrollIntoView/);
  assert.doesNotMatch(sharedSrc, /onTocNavigate/);
  assert.match(sharedSrc, /pcCreateCopy/);
  assert.match(sharedSrc, /pcAssignAsIs/);
  assert.match(sharedSrc, /pcReadOnlyShared/);
  assert.match(sharedSrc, /owner_id === user\.id/);
});

test("reader separates the unit index from a single unit's lesson list and provides a visible return", () => {
  const overview = viewerSrc.slice(viewerSrc.indexOf("function OverviewMode"), viewerSrc.indexOf("function ReaderUnit"));
  const unit = viewerSrc.slice(viewerSrc.indexOf("function ReaderUnit"), viewerSrc.indexOf("function LessonMode"));
  const lesson = viewerSrc.slice(viewerSrc.indexOf("function LessonMode"), viewerSrc.indexOf("function ProgressiveMultiLessonReader"));
  assert.match(overview, /model\.units\.map/);
  assert.doesNotMatch(overview, /unit\.lessons\.map/);
  assert.match(overview, /pcStartLesson/);
  assert.match(overview, /pcUnitType_\$\{unit\.unitType\}/);
  assert.match(unit, /unit\.lessons\.map/);
  assert.match(unit, /LessonTypeBadge/);
  assert.match(unit, /pcPathBackUnits/);
  assert.match(lesson, /pcPathBackUnit/);
  assert.match(lesson, /ref=\{headingRef\}/);
  // Existing badge vocabulary preserved (Capítulo / Lección) — no new badge labels.
  assert.equal(PYBOTCLASS_STRINGS.es.pcUnitType_chapter, "Capítulo");
  assert.equal(PYBOTCLASS_STRINGS.es.pcItemType_lesson, "Lección");

  const unitRule = cssSrc.match(/\.pbc-content-reader__unit\s*\{([^}]+)\}/);
  assert.ok(unitRule, "unit container rule");
  assert.match(unitRule[1], /border:\s*1px\s+solid\s+var\(--pbc-border/);
  assert.match(unitRule[1], /border-radius:\s*var\(--pbc-radius-md/);
  assert.match(unitRule[1], /background:\s*var\(--pbc-secondary-surface/);
  assert.match(unitRule[1], /box-shadow:\s*none/);

  const unitTitle = cssSrc.match(/\.pbc-content-reader__unit-title\s*\{([^}]+)\}/);
  assert.ok(unitTitle, "unit title rule");
  assert.match(unitTitle[1], /font-size:\s*1rem/);
  assert.match(unitTitle[1], /font-weight:\s*700/);

  const unitDesc = cssSrc.match(/\.pbc-content-reader__unit-desc\s*\{([^}]+)\}/);
  assert.ok(unitDesc, "unit desc rule");
  assert.match(unitDesc[1], /font-weight:\s*400/);
  assert.match(unitDesc[1], /color:\s*var\(--pbc-text-muted/);

  const lessonList = cssSrc.match(/\.pbc-content-reader__lesson-list\s*\{([^}]+)\}/);
  assert.ok(lessonList, "lesson list rule");
  assert.match(lessonList[1], /gap:\s*0\.5rem/);

  const lessonRow = cssSrc.match(/\.pbc-content-reader__lesson-row\s*\{([^}]+)\}/);
  assert.ok(lessonRow, "lesson row rule");
  assert.match(lessonRow[1], /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto/);
  assert.match(lessonRow[1], /border:\s*1px\s+solid\s+var\(--pbc-border/);
  assert.match(lessonRow[1], /border-radius:\s*var\(--pbc-radius-sm/);
  assert.match(lessonRow[1], /background:\s*var\(--pbc-panel-solid/);
  assert.match(lessonRow[1], /box-shadow:\s*none/);
  assert.match(lessonRow[1], /padding:\s*0\.7rem\s+0\.85rem/);

  assert.match(
    cssSrc,
    /\.pbc-dashboard\[data-pbc-theme="dark"\]\s+\.pbc-content-reader__lesson-row\s*\{[^}]*background:\s*var\(--pbc-panel/,
  );

  const lessonTitle = cssSrc.match(/\.pbc-content-reader__lesson-title\s*\{([^}]+)\}/);
  assert.ok(lessonTitle, "lesson title rule");
  assert.match(lessonTitle[1], /font-size:\s*0\.9375rem/);
  assert.match(lessonTitle[1], /font-weight:\s*500/);
  assert.match(lessonTitle[1], /line-height:\s*1\.4/);
  assert.match(lessonTitle[1], /overflow-wrap:\s*break-word/);
  assert.match(lessonTitle[1], /word-break:\s*normal/);
  assert.doesNotMatch(lessonTitle[1], /word-break:\s*break-word|word-break:\s*break-all/);

  const openBtn = cssSrc.match(/\.pbc-content-reader__open-btn\s*\{([^}]+)\}/);
  assert.ok(openBtn, "open button rule");
  assert.match(openBtn[1], /justify-self:\s*end/);

  const narrow = cssSrc.match(
    /@media \(max-width:\s*480px\)\s*\{([\s\S]*?)\n\}\s*\n\s*\.pbc-content-reader__article|\n@media|\n\/\*|$/,
  );
  assert.ok(narrow, "480px media query must exist");
  assert.match(
    cssSrc,
    /@media \(max-width:\s*480px\)\s*\{[\s\S]*?\.pbc-content-reader__lesson-row\s*\{[^}]*grid-template-columns:\s*1fr/s,
  );
  assert.match(
    cssSrc,
    /@media \(max-width:\s*480px\)\s*\{[\s\S]*?\.pbc-content-reader__open-btn\s*\{[^}]*justify-self:\s*start/s,
  );
});

test("responsive contract: Design C on-demand index, no permanent local rail", () => {
  assert.match(cssSrc, /\.pbc-content-reader__layout/);
  assert.match(cssSrc, /\.pbc-content-reader__nav--drawer/);
  assert.match(cssSrc, /\.pbc-content-reader__index-backdrop/);
  assert.match(cssSrc, /\.pbc-content-reader__nav-toggle/);
  assert.match(cssSrc, /\.pbc-content-reader__header-meta/);
  assert.match(cssSrc, /-webkit-line-clamp:\s*2/);
  assert.match(cssSrc, /@media \(max-width: 1024px\)/);
  assert.match(cssSrc, /@media \(max-width: 900px\)/);
  assert.match(cssSrc, /@media \(max-width: 768px\)/);
  assert.match(cssSrc, /max-width:\s*46rem/);
  // Permanent dual-column local rail must not remain the desktop default
  assert.doesNotMatch(cssSrc, /\.pbc-content-reader__layout\s*\{[^}]*grid-template-columns:\s*minmax\(180px,\s*240px\)/);
  assert.match(viewerSrc, /pcTocTitle/);
  assert.match(viewerSrc, /indexOpen/);
  assert.match(viewerSrc, /pcInThisLessonLearn/);
  assert.match(sharedSrc, /pbc-shared-content__secondary-actions/);
  assert.match(sharedSrc, /pbc-shared-content__title-row/);
  assert.match(sharedSrc, /pcMoreOptions/);
});

test("Reader preserves the outline shortcut and distinguishes return to unit from return to overview", () => {
  const lessonModeBlock = viewerSrc.match(
    /function LessonMode[\s\S]*?function ProgressiveMultiLessonReader/,
  );
  assert.ok(lessonModeBlock, "LessonMode must exist");
  const headerBlock = lessonModeBlock[0].match(
    /className="pbc-content-reader__header"[\s\S]*?<\/header>/,
  );
  assert.ok(headerBlock, "lesson header must exist");
  // Exactly one structure toggle in the reading header
  assert.equal((headerBlock[0].match(/pcViewStructure/g) || []).length, 1);
  assert.doesNotMatch(headerBlock[0], /pcTocTitle/);
  // Competing primary "Índice" must not sit beside "Ver estructura" in the header
  assert.equal((headerBlock[0].match(/pbc-content-reader__nav-toggle/g) || []).length, 1);
  assert.doesNotMatch(headerBlock[0], /pbc-content-reader__back/);
  // Return-to-overview preserved inside the structure panel
  assert.match(lessonModeBlock[0], /onBackToOverview=\{onOverview\}/);
  assert.match(headerBlock[0], /pcPathBackUnit/);
  assert.match(viewerSrc, /onBackToOverview/);
  assert.match(cssSrc, /\.pbc-shared-content__title-row/);
  assert.match(cssSrc, /\.pbc-content-reader__header-meta/);
});

test("reader i18n keys present in every supported language", () => {
  const keys = [
    "pcStartLesson",
    "pcPathUnits",
    "pcPathLessons",
    "pcPathBackUnit",
    "pcPathBackUnits",
    "pcPrevious",
    "pcViewStructure",
    "pcLessonPosition",
    "pcReaderOutline",
    "pcInThisLessonLearn",
    "pcNoContentToShow",
    "pcTocTitle",
  ];
  for (const lang of SUPPORTED_LANGS) {
    for (const key of keys) {
      assert.equal(typeof PYBOTCLASS_STRINGS[lang][key], "string", `${lang}.${key}`);
      assert.ok(PYBOTCLASS_STRINGS[lang][key].length > 0, `${lang}.${key}`);
    }
  }
  assert.match(PYBOTCLASS_STRINGS.es.pcLessonPosition, /\{n\}/);
  assert.match(PYBOTCLASS_STRINGS.es.pcLessonPosition, /\{total\}/);
});

test("objectives helper only when real data exists; teacher actions secondary", () => {
  assert.match(viewerSrc, /resolveLearningObjectives/);
  assert.match(viewerSrc, /learning_objectives/);
  assert.match(viewerSrc, /pcInThisLessonLearn/);
  assert.doesNotMatch(viewerSrc, /En esta lección aprenderás/);
  assert.match(sharedSrc, /pbc-shared-content__actions-menu/);
  assert.match(sharedSrc, /role="menu"/);
  assert.match(sharedSrc, /pcCreateCopy/);
  assert.match(sharedSrc, /pcAssignAsIs/);
  assert.doesNotMatch(
    sharedSrc,
    /pbc-content-editor__actions[\s\S]*pbc-btn--primary[\s\S]*pcCreateCopy/,
  );
});

test("AC mobile width: BlockNote still reserves 54px side-menu gutter by default", () => {
  // Root-cause anchor: installed BlockNote keeps padding-inline even when menus are hidden.
  assert.match(blockNoteEditorCss, /\.bn-editor\s*\{[^}]*padding-inline:\s*54px/s);
});

test("AC mobile width: read-only lesson surface collapses BlockNote gutter + uses full width", () => {
  const mobileBlock = lessonCss.match(
    /@media \(max-width:\s*768px\)\s*\{([\s\S]*?)\n\}\s*\n@media \(max-width:\s*720px\)/,
  );
  assert.ok(mobileBlock, "768px mobile lesson media query must exist before 720px query");
  const body = mobileBlock[1];

  assert.match(body, /\.pbc-lesson-doc\s*\{[^}]*width:\s*100%/s);
  assert.match(body, /\.pbc-lesson-doc\s*\{[^}]*max-width:\s*100%/s);
  assert.match(body, /\.pbc-lesson-doc\s*\{[^}]*min-width:\s*0/s);
  assert.match(body, /\.pbc-lesson-doc\s*\{[^}]*padding:\s*0\.85rem\s+0\.75rem/s);
  assert.match(body, /\.pbc-lesson-doc\s*\{[^}]*min-height:\s*0/s);

  assert.match(
    body,
    /\.pbc-lesson-doc--preview\s+\.bn-editor\s*\{[^}]*padding-inline:\s*0\.15rem/s,
  );
  assert.match(body, /\.pbc-lesson-doc\s+\.bn-editor\s*\{[^}]*width:\s*100%/s);
  assert.match(body, /\.pbc-lesson-doc\s+\.bn-editor\s*\{[^}]*min-width:\s*0/s);
  assert.match(body, /\.pbc-lesson-doc\s+\.bn-container/);
  assert.match(body, /\.pbc-bn/);

  // Compact phone padding at 480px keeps useful content width (≈360 − page pad − doc pad).
  assert.match(
    lessonCss,
    /@media \(max-width:\s*480px\)\s*\{[\s\S]*?\.pbc-lesson-doc\s*\{[^}]*padding:\s*0\.75rem\s+0\.65rem/s,
  );
  assert.match(
    lessonCss,
    /@media \(max-width:\s*480px\)\s*\{[\s\S]*?\.pbc-lesson-doc--preview\s+\.bn-editor\s*\{[^}]*padding-inline:\s*0/s,
  );
});

test("AC mobile wrapping: lesson prose/headings use normal word-break, not break-all", () => {
  const mobileBlock = lessonCss.match(
    /@media \(max-width:\s*768px\)\s*\{([\s\S]*?)\n\}\s*\n@media \(max-width:\s*720px\)/,
  );
  assert.ok(mobileBlock, "768px mobile lesson media query must exist");
  const body = mobileBlock[1];

  assert.match(body, /\.pbc-lesson-doc\s+\.bn-editor\s+h1/);
  assert.match(body, /\.pbc-lesson-doc\s+\.bn-editor\s+p/);
  assert.match(body, /\.bn-inline-content/);
  assert.match(body, /word-break:\s*normal/);
  assert.match(body, /overflow-wrap:\s*break-word/);
  assert.doesNotMatch(body, /word-break:\s*break-all/);
  assert.doesNotMatch(lessonCss, /\.pbc-lesson-doc[^{\n]*\{[^}]*word-break:\s*break-all/s);
});

test("AC wide content: code/tables scroll internally inside lesson doc", () => {
  assert.match(
    lessonCss,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="table"\]\s*\{[^}]*overflow-x:\s*auto/s,
  );
  assert.match(
    lessonCss,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="codeBlock"\][\s\S]*?overflow-x:\s*auto/s,
  );
  assert.match(
    lessonCss,
    /\.pbc-lesson-doc\s+(?:img|video)[\s\S]*?max-width:\s*100%/s,
  );
});

test("AC mobile typography: BlockNote default heading --level is poster-scale (3em/2em)", () => {
  // Root-cause anchor: installed BlockNote sizes headings via --level em units.
  assert.match(
    blockNoteBlockCss,
    /\[data-content-type="heading"\]\s*\{[^}]*--level:\s*3em/s,
  );
  assert.match(
    blockNoteBlockCss,
    /\[data-content-type="heading"\]\[data-level="2"\]\s*\{[^}]*--level:\s*2em/s,
  );
  assert.match(
    blockNoteBlockCss,
    /\[data-content-type="heading"\]\s*\{[^}]*padding-top:\s*18px/s,
  );
});

test("AC mobile typography: phone ≤480 caps shared viewer/editor heading scale + body readability", () => {
  const phoneBlock = lessonCss.match(
    /@media \(max-width:\s*480px\)\s*\{([\s\S]*?)\n\}\s*\n\/\* —— Asignar lección/,
  );
  assert.ok(phoneBlock, "480px phone typography media query must exist");
  const body = phoneBlock[1];

  // H1 / top-level: 1.625rem (26px) — not BlockNote 3em; H2+ unchanged.
  // Shared .pbc-lesson-doc selectors (viewer + editable editor).
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="heading"\]\s*\{[^}]*--level:\s*1\.625rem/s,
  );
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="heading"\]\s*\{[^}]*line-height:\s*1\.10/s,
  );
  // Compact pre-section space before H1; tight post-heading association.
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="heading"\]\s*\{[^}]*padding-top:\s*0\.65rem/s,
  );
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="heading"\]\s*\{[^}]*padding-bottom:\s*0\.04rem/s,
  );
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="heading"\]\s*\{[^}]*font-weight:\s*700/s,
  );

  // Hierarchy remains distinct (H2 ~23px, H3 ~19px, H4+ ~17px).
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="2"\]\s*\{[^}]*--level:\s*1\.4375rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="2"\]\s*\{[^}]*padding-top:\s*1rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="2"\]\s*\{[^}]*font-weight:\s*700/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="3"\]\s*\{[^}]*--level:\s*1\.1875rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="3"\]\s*\{[^}]*padding-top:\s*0\.4rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="3"\]\s*\{[^}]*font-weight:\s*600/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="4"\][\s\S]*?--level:\s*1\.0625rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="4"\][\s\S]*?font-weight:\s*600/s,
  );

  // Body ~16px / comfortable line-height (1.5–1.6).
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-default-styles\s*\{[^}]*font-size:\s*16px/s,
  );
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-default-styles\s*\{[^}]*line-height:\s*1\.55/s,
  );
  assert.match(
    body,
    /\[data-content-type="paragraph"\][\s\S]*?font-size:\s*16px[\s\S]*?line-height:\s*1\.55/s,
  );
  assert.match(
    body,
    /\[data-content-type="paragraph"\][\s\S]*?color:\s*var\(--pbc-lesson-ink\)/s,
  );

  // Compact block rhythm (not cramped); headings own section spacing.
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-content\s*\{[^}]*padding-top:\s*0\.06rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="divider"\]\s+hr\s*\{[^}]*margin:\s*0\.5rem\s+0/s,
  );
  assert.match(
    body,
    /\[data-content-type="divider"\]\s+hr\s*\{[^}]*width:\s*100%/s,
  );
  assert.match(
    body,
    /\[data-content-type="divider"\]\s+hr\s*\{[^}]*border-top:\s*1px\s+solid\s+var\(--pbc-lesson-border/s,
  );

  // Code: mobile monospace + internal scroll, compact padding, preserve whitespace.
  assert.match(
    body,
    /\[data-content-type="codeBlock"\]\s*\{[^}]*font-size:\s*0\.8125rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="codeBlock"\]\s*>\s*pre\s*\{[^}]*padding:\s*0\.5rem\s+0\.6rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="codeBlock"\]\s*>\s*pre\s*\{[^}]*font-size:\s*0\.8125rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="codeBlock"\]\s*>\s*pre\s*\{[^}]*white-space:\s*pre/s,
  );
  assert.match(
    body,
    /\[data-content-type="codeBlock"\]\s*>\s*pre\s*\{[^}]*overflow-x:\s*auto/s,
  );

  // Nested lists: compact indent (preserve line width; not BlockNote 24px cascade).
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-group\s+\.bn-block-group\s*\{[^}]*margin-left:\s*0\.75rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="numberedListItem"\][\s\S]*?padding-top:\s*0\.1rem/s,
  );

  // First heading in a lesson avoids a large blank band.
  assert.match(
    body,
    /\.bn-block-outer:first-child[\s\S]*?\[data-content-type="heading"\]\s*\{[^}]*padding-top:\s*0\.12rem/s,
  );

  // Width repair preserved inside same phone query.
  assert.match(body, /\.pbc-lesson-doc\s*\{[^}]*padding:\s*0\.75rem\s+0\.65rem/s);
  assert.match(
    body,
    /\.pbc-lesson-doc--preview\s+\.bn-editor\s*\{[^}]*padding-inline:\s*0/s,
  );
  // Editable phone gutter ~20px (not collapsed like preview).
  assert.match(
    body,
    /\.pbc-lesson-doc:not\(\.pbc-lesson-doc--preview\)\s+\.bn-editor\s*\{[^}]*padding-inline:\s*20px/s,
  );

  // No text-match styling on Activity/Challenge/PREDICT strings.
  assert.doesNotMatch(body, /Activity|Challenge|PREDICT/);
});

test("AC mobile typography: tablet ≤768 uses intermediate heading scale below BlockNote defaults", () => {
  const tabletBlock = lessonCss.match(
    /@media \(max-width:\s*768px\)\s*\{([\s\S]*?)\n\}\s*\n@media \(max-width:\s*720px\)/,
  );
  assert.ok(tabletBlock, "768px tablet typography media query must exist");
  const body = tabletBlock[1];

  // Shared .pbc-lesson-doc selectors (viewer + editable) — same values as prior preview scale.
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="heading"\]\s*\{[^}]*--level:\s*2\.25rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="2"\]\s*\{[^}]*--level:\s*1\.75rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="2"\]\s*\{[^}]*padding-top:\s*1rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="3"\]\s*\{[^}]*--level:\s*1\.375rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="3"\]\s*\{[^}]*font-weight:\s*600/s,
  );
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-default-styles\s*\{[^}]*font-size:\s*16px/s,
  );
  assert.match(
    body,
    /\[data-content-type="codeBlock"\]\s*>\s*pre\s*\{[^}]*overflow-x:\s*auto/s,
  );
  assert.match(
    body,
    /\[data-content-type="divider"\]\s+hr\s*\{[^}]*margin:\s*0\.5rem\s+0/s,
  );
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-group\s+\.bn-block-group\s*\{[^}]*margin-left:\s*1rem/s,
  );

  // Width gutter collapse still present on preview (second-pass must not regress width fix).
  assert.match(
    body,
    /\.pbc-lesson-doc--preview\s+\.bn-editor\s*\{[^}]*padding-inline:\s*0\.15rem/s,
  );
  // Editable tablet gutter ~24px (side menu remains usable).
  assert.match(
    body,
    /\.pbc-lesson-doc:not\(\.pbc-lesson-doc--preview\)\s+\.bn-editor\s*\{[^}]*padding-inline:\s*24px/s,
  );
});

test("AC mobile typography: shared viewer/editor scale; gutters differ; desktop Design C untouched", () => {
  // Mobile typography (--level / body) is shared via .pbc-lesson-doc inside ≤768 / ≤480.
  const tabletBlock = lessonCss.match(
    /@media \(max-width:\s*768px\)\s*\{([\s\S]*?)\n\}\s*\n@media \(max-width:\s*720px\)/,
  );
  assert.ok(tabletBlock, "768px mobile lesson media query must exist");
  assert.match(
    tabletBlock[1],
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="heading"\]\s*\{[^}]*--level:/s,
  );
  // Editable-only gutter path must not invent a divergent --level (shared selectors cover type).
  assert.doesNotMatch(
    tabletBlock[1],
    /\.pbc-lesson-doc:not\(\.pbc-lesson-doc--preview\)[^{]*\{[^}]*--level:/s,
  );

  const phoneBlock = lessonCss.match(
    /@media \(max-width:\s*480px\)\s*\{([\s\S]*?)\n\}\s*\n\/\* —— Asignar lección/,
  );
  assert.ok(phoneBlock, "480px phone typography media query must exist");
  assert.match(
    phoneBlock[1],
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="heading"\]\s*\{[^}]*--level:/s,
  );
  assert.doesNotMatch(
    phoneBlock[1],
    /\.pbc-lesson-doc:not\(\.pbc-lesson-doc--preview\)[^{]*\{[^}]*--level:/s,
  );

  // Editable path retains mobile handle gutters (not zeroed like preview).
  assert.match(
    lessonCss,
    /\.pbc-lesson-doc:not\(\.pbc-lesson-doc--preview\)\s+\.bn-editor\s*\{[^}]*padding-inline:\s*24px/s,
  );
  assert.match(
    lessonCss,
    /@media \(max-width:\s*480px\)\s*\{[\s\S]*?\.pbc-lesson-doc:not\(\.pbc-lesson-doc--preview\)\s+\.bn-editor\s*\{[^}]*padding-inline:\s*20px/s,
  );

  // Preview gutters remain collapsed (viewer layout preserved).
  assert.match(
    lessonCss,
    /\.pbc-lesson-doc--preview\s+\.bn-editor\s*\{[^}]*padding-inline:\s*0\.15rem/s,
  );
  assert.match(
    lessonCss,
    /@media \(max-width:\s*480px\)\s*\{[\s\S]*?\.pbc-lesson-doc--preview\s+\.bn-editor\s*\{[^}]*padding-inline:\s*0/s,
  );
});

test("AC desktop typography: shared viewer/editor scale above 768px", () => {
  const desktopBlock = lessonCss.match(
    /@media \(min-width:\s*769px\)\s*\{([\s\S]*?)\n\}/,
  );
  assert.ok(desktopBlock, "769px desktop typography media query must exist");
  const body = desktopBlock[1];

  // Shared .pbc-lesson-doc selectors (viewer + editor), not preview-only.
  assert.match(body, /\.pbc-lesson-doc\s+\.bn-default-styles\s*\{[^}]*font-size:\s*14px/s);
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="paragraph"\]/,
  );
  assert.match(
    body,
    /\[data-content-type="paragraph"\][\s\S]*?font-size:\s*14px/,
  );
  assert.match(
    body,
    /\[data-content-type="bulletListItem"\][\s\S]*?font-size:\s*14px|font-size:\s*14px[\s\S]*?bulletListItem/,
  );
  assert.match(
    body,
    /\[data-content-type="numberedListItem"\]/,
  );
  assert.match(
    body,
    /\[data-content-type="checkListItem"\]/,
  );

  // Heading hierarchy: H1 25px, H2 20px, H3 17px, H4–H6 15px (rem equivalents).
  assert.match(
    body,
    /\.pbc-lesson-doc\s+\.bn-block-content\[data-content-type="heading"\]\s*\{[^}]*--level:\s*1\.5625rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="2"\]\s*\{[^}]*--level:\s*1\.25rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="3"\]\s*\{[^}]*--level:\s*1\.0625rem/s,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="4"\][\s\S]*?--level:\s*0\.9375rem/,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="5"\]/,
  );
  assert.match(
    body,
    /\[data-content-type="heading"\]\[data-level="6"\]/,
  );

  // Code 13px in both surfaces.
  assert.match(
    body,
    /\[data-content-type="codeBlock"\][\s\S]*?font-size:\s*0\.8125rem/,
  );

  // Chrome / chrome spacing (compact desktop document editor).
  assert.match(body, /\.pbc-content-breadcrumb\s*\{[^}]*font-size:\s*0\.75rem/s);
  assert.match(body, /\.pbc-lesson-hero__subtitle\s*\{[^}]*font-size:\s*0\.875rem/s);
  assert.match(body, /\.pbc-vbar__icon-btn\s*\{[^}]*width:\s*42px/s);
  assert.match(body, /\.pbc-vbar__plus\s*\{[^}]*width:\s*40px/s);
  assert.match(body, /\.pbc-vbar\s*\{[^}]*padding:\s*0\.8125rem/s);
  assert.match(body, /\.pbc-lesson-doc\s*\{[^}]*padding:\s*1\.625rem/s);
  assert.match(
    body,
    /\[data-content-type="paragraph"\]\s*\{[^}]*padding-top:\s*0\.3rem/s,
  );
  assert.match(
    body,
    /\[data-level="2"\]\s*\{[^}]*padding-top:\s*0\.9375rem/s,
  );
  assert.match(
    body,
    /\[data-level="3"\]\s*\{[^}]*padding-top:\s*0\.6875rem/s,
  );

  // Must not duplicate a preview-only desktop scale.
  assert.doesNotMatch(body, /\.pbc-lesson-doc--preview/);
});

test("AC desktop typography: lesson title capped at 27px on desktop", () => {
  assert.match(
    lessonCss,
    /\.pbc-lesson-title-input\s*\{[^}]*font-size:\s*clamp\(\s*1\.5rem\s*,\s*3\.2vw\s*,\s*27px\s*\)/s,
  );
  assert.doesNotMatch(
    lessonCss,
    /\.pbc-lesson-title-input\s*\{[^}]*font-size:\s*clamp\([^)]*2\.625rem/s,
  );
  assert.doesNotMatch(
    lessonCss,
    /\.pbc-lesson-title-input\s*\{[^}]*font-size:\s*clamp\([^)]*34px/s,
  );
});
