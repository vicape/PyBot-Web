import test from "node:test";
import assert from "node:assert/strict";
import {deriveAssessmentCoverage} from "../src/platform/assessmentCoverage.js";
import {buildStudentActivityLearningSummaries} from "../src/platform/learningStatus.js";

const activity={id:"lesson",max_points:100,content_snapshot:{sourceType:"lesson",items:[
 {id:"a",type:"exercise"},{id:"b",type:"assessment"},{id:"c",type:"quiz"},
 {id:"d",type:"exercise"},{id:"qual",type:"assessment"},{id:"read",type:"material"},
]}};
const row=(id,status,earned,possible,user="p",activity_id=activity.id)=>({
 activity_id,user_id:user,snapshot_item_id:id,status,earned_points:earned,possible_points:possible,version:1,
});
const run=(itemSubmissionRows,submissionRows=[],act=activity)=>buildStudentActivityLearningSummaries({
 activity:act,students:[{user_id:"p"}],itemSubmissionRows,submissionRows,
})[0];
const availability={itemResultsAvailable:true,activityResultsAvailable:true};

test("weighted score uses only published numeric results; qualitative results count only toward coverage",()=>{
 const summary=run([
  row("a","graded",8,10),row("b","graded",16,20),row("c","graded",30,40),
  row("d","submitted",0,100),row("qual","graded",null,null),row("read","graded",100,100),
  row("d","graded",0,100,"other"),row("d","graded",0,100,"p","other"),
 ],[{activity_id:"lesson",user_id:"p",status:"graded",grade:100,max_points:100}]);
 const result=deriveAssessmentCoverage(summary,availability);
 assert.deepEqual({evaluated:result.evaluated,applicable:result.applicable,percent:result.percent},{evaluated:4,applicable:5,percent:80});
 assert.deepEqual(result.weighted,{assessable:true,assessed:true,earned_points:54,possible_points:70,percent:77.14});
});

test("no graded results can be 0% coverage, never 0% performance; an incomplete read is unknown",()=>{
 const summary=run([row("a","submitted",0,10)]);
 assert.equal(deriveAssessmentCoverage(summary,availability).percent,0);
 assert.equal(deriveAssessmentCoverage(summary,availability).weighted.percent,null);
 assert.equal(deriveAssessmentCoverage(summary,{itemResultsAvailable:false}),null);
 const zero=deriveAssessmentCoverage(run([row("a","graded",0,10)]),availability);
 assert.equal(zero.weighted.percent,0);
 assert.equal(zero.evaluated,1);
});

test("standalone score is counted once only after release",()=>{
 const act={...activity,content_snapshot:{sourceType:"lesson",items:[{id:"read",type:"material"}]}};
 const sub={activity_id:"lesson",user_id:"p",status:"graded",grade:8,max_points:10};
 const result=deriveAssessmentCoverage(run([],[sub],act),availability);
 assert.equal(result.scope,"activity");
 assert.equal(result.evaluated,1);
 assert.equal(result.weighted.percent,80);
 const pending=deriveAssessmentCoverage(run([],[{...sub,status:"submitted"}],act),availability);
 assert.equal(pending.evaluated,0);
 assert.equal(pending.weighted.percent,null);
 assert.equal(deriveAssessmentCoverage(run([],[sub],act),{activityResultsAvailable:false}),null);
});
