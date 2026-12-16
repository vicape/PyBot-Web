// Server-only disposable fixture. Never serves bytes to a browser or reads real videos.
import { createHash,randomUUID } from "node:crypto";
import { constants,createWriteStream } from "node:fs";
import { link,mkdir,mkdtemp,open,readFile,rm,writeFile } from "node:fs/promises";
import { basename,isAbsolute,join,relative,normalize } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execute=promisify(execFile);
const uuid=s=>typeof s==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const hash=x=>createHash("sha256").update(x).digest("hex");
const failure=reason=>({state:"unavailable",reason});
const keyFor=(scope,id)=>`${scope.ownerId}/${scope.courseId}/${scope.lessonId}/${id}.mp4`;
const scopeIsValid=scope=>scope&&["ownerId","courseId","lessonId"].every(k=>uuid(scope[k]));
const fileOpenFlags=constants.O_RDONLY|constants.O_NOFOLLOW;

export function createVideoManifestLab({privateRoot,authorize,ffprobePath,maxBytes=100*1024*1024,maxDurationMs=24*60*60000}) {
  if(!isAbsolute(privateRoot)||typeof authorize!=="function"||!isAbsolute(ffprobePath)||
    !Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>100*1024*1024||
    !Number.isSafeInteger(maxDurationMs)||maxDurationMs<1) throw new TypeError("Invalid fixture configuration");
  privateRoot=normalize(privateRoot);
  const files=join(privateRoot,"files"), records=join(privateRoot,"manifests"), staging=join(privateRoot,"staging");
  const recordFor=id=>join(records,id+".json");
  const revisionFor=(digest,durationMs)=>hash(JSON.stringify(["verified-mp4-v1",digest,durationMs]));

  async function verifyHeader(path) {
    const handle=await open(path,fileOpenFlags);
    try {
      const {buffer,bytesRead}=await handle.read(Buffer.alloc(12),0,12,0);
      if(bytesRead!==12||buffer.toString("ascii",4,8)!=="ftyp"||buffer.readUInt32BE(0)<12)throw new Error("unsupported");
    }finally{await handle.close();}
  }
  async function verifyDuration(path) {
    const {stdout}=await execute(ffprobePath,[
      "-v","error","-protocol_whitelist","file","-f","mov","-enable_drefs","0","-use_absolute_path","0","-show_entries",
      "format=duration:stream=codec_type,duration,disposition:stream_disposition=attached_pic","-of","json",path,
    ],{timeout:4500,maxBuffer:65536,env:{PATH:"/usr/bin:/bin",LC_ALL:"C"}});
    const meta=JSON.parse(stdout);
    const d=Number(meta.format?.duration);
    const video=Array.isArray(meta.streams)?meta.streams.filter(s=>s.codec_type==="video"&&
      s.disposition?.attached_pic===0&&Number.isFinite(Number(s.duration))&&Number(s.duration)>0):[];
    if(video.length!==1||!Number.isFinite(d)||d<=0||
      Math.abs(d-Number(video[0].duration))>0.25||Math.round(d*1000)>maxDurationMs)
      throw new Error("unverified duration");
    return Math.round(d*1000);
  }
  async function initialize() {
    await mkdir(privateRoot,{recursive:true,mode:0o700});
    await Promise.all([files,records,staging].map(p=>mkdir(p,{recursive:true,mode:0o700})));
  }

  async function storeOwnedUpload({session,scope,source}) {
    if(!scopeIsValid(scope)||!session?.userId||session.userId!==scope.ownerId||
      !await authorize("write",session,scope)) return failure("scope_not_verified");
    if(!source||typeof source.pipe!=="function") return failure("expected_stream");
    await initialize();
    const mediaId=randomUUID(), key=keyFor(scope,mediaId);
    const target=join(files,key);
    const tmp=await mkdtemp(join(staging,"upload-")), pending=join(tmp,"source.mp4"), pendingRecord=join(tmp,"manifest.json");
    let targetLinked=false, committed=false, seen=0;
    const digest=createHash("sha256");
    const meter=new Transform({transform(chunk,_enc,cb){
      seen+=chunk.length;
      if(seen>maxBytes){cb(new Error("size limit"));return;}
      digest.update(chunk);
      cb(null,chunk);
    }});
    try{
      await pipeline(source,meter,createWriteStream(pending,{flags:"wx",mode:0o600}));
      await verifyHeader(pending);
      const durationMs=await verifyDuration(pending);
      const sha256=digest.digest("hex");
      const revision=revisionFor(sha256,durationMs);
      if(!await authorize("write",session,scope))return failure("scope_not_verified");
      const record={kind:"verified-mp4-v1",ownerId:scope.ownerId,courseId:scope.courseId,lessonId:scope.lessonId,
        mediaId,key,bytes:seen,sha256,durationMs,revision};
      await mkdir(join(files,scope.ownerId,scope.courseId,scope.lessonId),{recursive:true,mode:0o700});
      // Only a fresh, server-allocated name may be created; no overwrite API accepts a path.
      await link(pending,target); targetLinked=true;
      await writeFile(pendingRecord,JSON.stringify(record),{flag:"wx",mode:0o600});
      await link(pendingRecord,recordFor(mediaId)); committed=true;
      return {state:"verified",mediaId,durationMs,revision};
    }catch{
      return failure("upload_not_verified");
    }finally{
      if(targetLinked&&!committed)await rm(target,{force:true});
      await rm(tmp,{recursive:true,force:true});
    }
  }

  async function readVersion({session,scope,mediaId}) {
    if(!scopeIsValid(scope)||!uuid(mediaId)||!session?.userId||!await authorize("read",session,scope))
      return failure("missing_or_unverified");
    try{
      const record=JSON.parse(await readFile(recordFor(mediaId),"utf8"));
      if(record?.kind!=="verified-mp4-v1"||record.mediaId!==mediaId||record.key!==keyFor(scope,mediaId)||
        record.ownerId!==scope.ownerId||record.courseId!==scope.courseId||record.lessonId!==scope.lessonId||
        !Number.isSafeInteger(record.bytes)||record.bytes<12||record.bytes>maxBytes||
        !Number.isSafeInteger(record.durationMs)||record.durationMs<1||record.durationMs>maxDurationMs||
        !/^[a-f0-9]{64}$/.test(record.sha256)||record.revision!==revisionFor(record.sha256,record.durationMs))
        return failure("missing_or_unverified");
      const path=join(files,record.key);
      const rel=relative(files,path);
      if(rel!==record.key||isAbsolute(rel)||basename(rel)!==mediaId+".mp4") return failure("missing_or_unverified");
      const handle=await open(path,fileOpenFlags);
      try{
        const stat=await handle.stat();
        if(!stat.isFile()||stat.size!==record.bytes)return failure("missing_or_unverified");
        const digest=createHash("sha256"); let bytes=0;
        const stream=handle.createReadStream({autoClose:false,highWaterMark:64*1024});
        for await(const chunk of stream){
          bytes+=chunk.length;if(bytes>maxBytes)return failure("missing_or_unverified");digest.update(chunk);
        }
        if(bytes!==record.bytes||digest.digest("hex")!==record.sha256||!await authorize("read",session,scope))
          return failure("missing_or_unverified");
      }finally{await handle.close();}
      // Returns identity for metrics, not permission to stream raw files.
      return {state:"verified",mediaId,durationMs:record.durationMs,revision:record.revision};
    }catch{return failure("missing_or_unverified");}
  }
  return {storeOwnedUpload,readVersion};
}

