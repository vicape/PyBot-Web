// Isolated demonstration. These endpoints are in-memory stand-ins, not an auth system.
export function fixture(scenario) {
  const study = [
    {id:"tx1",title:"Qué cambia en una ciudad industrial"},
    {id:"tx2",title:"Cómo contrastar dos fuentes históricas"},
  ];
  const students = [{id:"a",name:"Ana"}, {id:"b",name:"Bruno"}];
  let version=scenario==="conflict"?1:0, established=version?[study[0].id]:[];
  let firstConflict=scenario==="conflict";
  const operations=[];
  const api={
    operations,
    async load() {
      if(scenario==="denied") return {role:"denied"};
      if(scenario.startsWith("student")) return {
        role:"student",course:"Historia · Curso ficticio",
        progress:scenario==="student-no-plan"?{state:"unavailable"}:{state:"available",assigned:1,planned:2,completed:1},
        assignments:scenario==="student-no-plan"?[]:[study[0]],
      };
      return {role:"teacher",course:"Historia · Curso ficticio",version,established:established.slice(),study,students};
    },
    async publish(expected,items) {
      operations.push("publish");
      if(firstConflict){firstConflict=false;version++;established=[study[1].id];return {code:"CONFLICT"};}
      if(expected!==version)return {code:"CONFLICT"};
      established=items.slice();
      return {version:++version};
    },
    async assign(expected,item,selected) {
      operations.push("assign");
      if(expected!==version||!established.includes(item))return {code:"CONFLICT"};
      if(!selected.length||selected.some(id=>!students.some(s=>s.id===id)))return {code:"DENIED"};
      return {ok:true};
    },
  };
  return api;
}
