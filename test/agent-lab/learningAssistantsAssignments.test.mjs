import test from "node:test";
import assert from "node:assert/strict";
import {localLearningAssistantRead} from "../../server/learningAssistantsAuthenticatedTest.js";
const unit=n=>"f2000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [teacher,a,b,course,activity,former]=[1,2,3,4,5,6].map(unit);
const request={authOrigin:"http://127.0.0.1:10001",restOrigin:"http://127.0.0.1:10002",
  courseId:course,activityId:activity,authorization:"Bearer testing.fixture.only",mode:"teacher"};
function fixture({restricted=true,assignees=[a],range="0-0/1",failure,history=false}={}){
  const calls=[];
  const port=async(url,options)=>{
    assert.equal(options.headers.Authorization,request.authorization);
    calls.push(url.pathname);
    let payload;
    if(url.pathname==="/user")payload={id:teacher};
    if(url.pathname==="/course_members")payload=[{role:"teacher"}];
    if(url.pathname==="/activities")payload=[{id:activity,content_snapshot:{sourceType:"lesson",items:[{id:"one"},{id:"two"}]}}];
    if(url.pathname==="/rpc/get_course_learning_status_overview")payload={
      ok:true,students:[{user_id:a,email:"a@example.invalid"},{user_id:b,email:"b@example.invalid"}],
      progress:[{user_id:a,activity_id:activity,snapshot_item_id:"one",status:"completed"},
        ...[b,...(history?[a]:[])].flatMap(user_id=>["one","two"].map(snapshot_item_id=>({user_id,activity_id:activity,snapshot_item_id,status:"completed"})))]};
    if(url.pathname==="/rpc/activity_has_assignees")payload=restricted;
    if(url.pathname==="/activity_assignees"){
      assert.equal(url.searchParams.get("activity_id"),"eq."+activity);
      assert.equal(options.headers.Prefer,"count=exact");
      if(failure)return Response.json({}, {status:failure});
      return Response.json(assignees.map(user_id=>({user_id})),{headers:range?{"Content-Range":range}:{}});
    }
    assert.notEqual(payload,undefined);
    return Response.json(payload);
  };
  return {port,calls};
}
test("individual assignment excludes an unassigned learner even with completed historical rows",async()=>{
  const {port}=fixture();
  const r=await localLearningAssistantRead(request,port);
  assert.deepEqual(r,{status:200,result:{scope:"targeted-assigned-lesson",learners:1,completedAll:0}});
});
test("subset report counts only assigned members, never former members or duplicate progress rows",async()=>{
  const {port}=fixture({assignees:[a,former],range:"0-1/2",history:true});
  assert.deepEqual(await localLearningAssistantRead(request,port),
    {status:200,result:{scope:"targeted-assigned-lesson",learners:1,completedAll:1}});
});
test("course-wide report still counts both learners without fetching the individual roster",async()=>{
  const {port,calls}=fixture({restricted:false});
  assert.deepEqual(await localLearningAssistantRead(request,port),
    {status:200,result:{scope:"course-wide-assigned-lesson",learners:2,completedAll:1}});
  assert.ok(!calls.includes("/activity_assignees"));
});
test("incomplete, empty, duplicate, or inaccessible assignee lists never widen the report",async()=>{
  for(const sample of [{range:"0-0/2"},{range:null},{assignees:[],range:"*/0"},{assignees:[a,a],range:"0-1/2"},{failure:403}]){
    const {port}=fixture(sample);
    const r=await localLearningAssistantRead(request,port);
    assert.ok([403,422].includes(r.status));assert.equal(r.result,null);
  }
});
