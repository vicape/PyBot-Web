import { test } from "node:test";
import assert from "node:assert/strict";
import { projectAssignedReadingDocument } from "../src/platform/assignedReadingDocument.js";
const item=(type,document_json)=>({type,content:{document_json}});
const paragraph=(...content)=>({type:"paragraph",content});
const text=(text,styles)=>({type:"text",text,styles});

test("renders only presentation-safe reading and example blocks from item snapshots",()=>{
 const reading=item("material",[
  {type:"heading",props:{level:99,id:"ignore",url:"not-an-attribute"},content:[text("Ciencias",{bold:true})]},
  {type:"bulletListItem",content:[text("Observa.",{italic:true})],children:[paragraph(text("Luego registra."))]},
  {type:"pybotTask",props:{solution:"secret"},children:[paragraph(text("secret child"))]},
  {type:"file",props:{url:"secret href"}},
  paragraph({type:"link",href:"secret href",content:[text("secret link")]},text("<not markup>",{bold:"nonboolean",underline:true})),
 ]);
 const result=projectAssignedReadingDocument(reading);
 assert.deepEqual(result.blocks.map(b=>b.type),["heading","bulletListItem","paragraph"]);
 assert.equal(result.blocks[0].level,1);
 assert.equal(result.blocks[0].runs[0].bold,true);
 assert.equal(result.blocks[1].children[0].runs[0].text,"Luego registra.");
 assert.equal(result.blocks[2].runs[0].text,"<not markup>");
 assert.equal(result.blocks[2].runs[0].bold,false);
 assert.equal(result.omitted,true);
 assert.doesNotMatch(JSON.stringify(result),/secret|url|href|solution/);
 assert.ok(projectAssignedReadingDocument(item("example",[paragraph(text("Visible"))]))?.blocks.length);
});

test("structured task, quiz, video and evaluation documents are never projected",()=>{
 for(const type of ["exercise","assignment","quiz","assessment","video","other"])
  assert.equal(projectAssignedReadingDocument(item(type,[paragraph(text("Not exposed"))])),null);
 assert.equal(projectAssignedReadingDocument(item("material",[])),null);
 assert.equal(projectAssignedReadingDocument({type:"material",content:{body:"Fallback copy"}}),null);
});

test("bounds oversized or recursive content while retaining omission notice",()=>{
 const big=projectAssignedReadingDocument(item("material",[paragraph(text("a".repeat(50000))) ]));
 assert.equal(big.blocks[0].runs[0].text.length,32000);
 assert.equal(big.omitted,true);
 let block=paragraph(text("content"));
 for(let i=0;i<15;i++)block={...paragraph(text("content")),children:[block]};
 assert.equal(projectAssignedReadingDocument(item("example",[block])).omitted,true);
 assert.deepEqual(projectAssignedReadingDocument(item("material",[{type:"table"}])),{blocks:[],omitted:true});
});
