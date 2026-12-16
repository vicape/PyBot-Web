import assert from 'node:assert/strict';
import test from 'node:test';
import handler from '../../api/agent-lab/chat.js';

function call(overrides = {}) {
  const request = {method:'POST', headers:{host:'localhost', origin:'http://localhost'},socket:{remoteAddress:'127.0.0.1'},body:{message:'Clase de Historia sobre la década perdida'},...overrides};
  const response = {setHeader(){},status(status){ this.code=status;return this },json(payload){this.body=payload;return this}};
  return handler(request,response).then(()=>response);
}
test('pilot handles disabled, invalid, and successful simulated model flow', async () => {
  const before = {...process.env};
  const fetch = globalThis.fetch;
  try {
    process.env.AGENT_LAB_ENABLED='true';
    process.env.VERCEL_ENV='production';
    delete process.env.GROQ_API_KEY;
    globalThis.fetch = async ()=>{ throw new Error('Should not make a request'); };
    assert.equal((await call()).code,503);
    process.env.VERCEL_ENV='preview';
    process.env.AGENT_LAB_ENABLED='false';
    assert.equal((await call()).code,503);
    process.env.AGENT_LAB_ENABLED='true';
    assert.equal((await call()).code,503);
    assert.equal((await call({headers:{host:'localhost',origin:'invalid'}})).code,403);
    process.env.GROQ_API_KEY='synthetic-test-key';
    assert.equal((await call({body:{message:''}})).code,400);
    const requests=[];
    let draft='Objetivo: distinguir causas y consecuencias. Actividad: comparar fuentes. Cierre: justificar una conclusión.';
    let nextFinish = "stop", failure = null;
    globalThis.fetch = async (url, init) => {
      assert.equal(new URL(url).hostname,'api.groq.com');
      const b=JSON.parse(init.body);
      requests.push(b);
      if(failure){const code=failure;failure=null;return Response.json({error:{code,message:code==="json_validate_failed"?"Failed to generate JSON":"Too many requests"}},{status:code==="json_validate_failed"?400:429});}
      const base={id:'mock-1',created:1730000000,model:b.model};
      const usage={prompt_tokens:30,completion_tokens:20,total_tokens:50};
      if(!b.stream) return Response.json({...base,choices:[{index:0,message:{role:'assistant',content:draft},finish_reason:nextFinish}],usage});
      const frames=[
        {...base,choices:[{index:0,delta:{role:'assistant',content:draft},finish_reason:null}]},
        {...base,choices:[{index:0,delta:{},finish_reason:nextFinish}],x_groq:{usage}},
        {...base,choices:[],usage},
      ];
      return new Response(frames.map(x=>'data: '+JSON.stringify(x)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
    };
    const result=await call();
    assert.equal(result.code,200,JSON.stringify(result.body));
    assert.equal(result.body.text,draft);
    assert.ok(result.body.usage);
    assert.equal(result.body.truncated,false);
    assert.equal(requests[0].reasoning_effort,'low');
    assert.equal(requests.length,1);
    assert.equal(requests[0].max_completion_tokens ?? requests[0].max_tokens,4200);
    assert.ok(requests[0].messages.some(x=>JSON.stringify(x).includes('década perdida')));
    nextFinish = 'length';
    const partial=await call({socket:{remoteAddress:'127.0.0.2'},body:{message:'Otra clase',compact:true}});
    assert.equal(partial.code,200);
    assert.equal(partial.body.truncated,true);
    assert.ok(requests[1].messages.some(x=>JSON.stringify(x).includes('450 palabras')));
    nextFinish = 'stop';
    draft=JSON.stringify({title:'Historia',objective:'Comprender',opening:'Leer',development:'Analizar',
      activity:'Comparar',closing:'Revisar',exitQuestion:'¿Qué cambió?',sampleAnswer:'Hubo inflación',evidence:[{sourceId:'A',quote:'señal de desorganización'}]});
    const form=await call({socket:{remoteAddress:'127.0.0.3'},body:{message:'Clase',parameters:{topic:'Historia',duration:50,maxWords:650},sources:[{title:'Alfonsín',text:'La inflación era señal de desorganización.'}]}});
    assert.equal(form.code,200);
    assert.equal(requests[2].response_format.type,"json_schema");
    assert.equal(requests[2].response_format.json_schema.strict,true);
    assert.equal(requests[2].response_format.json_schema.schema.additionalProperties,false);
    assert.equal(form.body.draft.title,'Historia');
    assert.deepEqual(form.body.minutes,[5,15,20,10]);
    assert.deepEqual(form.body.issues,[]);
    assert.equal(form.body.sources[0].text,'La inflación era señal de desorganización.');
    assert.equal(form.body.imageStatus,'off');
    failure="json_validate_failed";
    const fixed=await call({socket:{remoteAddress:'127.0.0.4'},body:{message:'Historia',parameters:{topic:"Historia"}}});
    assert.equal(fixed.code,200);
    assert.equal(fixed.body.draft.title,'Historia');
    assert.equal(requests[3].response_format.type,"json_schema");
    assert.equal(requests[4].response_format,undefined);
    failure="rate_limit_exceeded";
    const quota=await call({socket:{remoteAddress:'127.0.0.5'},body:{message:'Historia',parameters:{topic:"Historia"}}});
    assert.equal(quota.code,429);
    assert.equal(quota.body.reason,'quota');
    assert.equal(requests.length,6);

  } finally {
    globalThis.fetch = fetch;
    for(const key of ['AGENT_LAB_ENABLED','VERCEL_ENV','GROQ_API_KEY']){
      if(key in before) process.env[key]=before[key]; else delete process.env[key];
    }
  }
});
