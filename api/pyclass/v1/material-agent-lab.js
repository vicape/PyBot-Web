import {createAgentLabReleaseGateway} from "../../../server/materialAgentLabRelease.mjs";
const gateway=createAgentLabReleaseGateway({env:process.env});
export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  try {
    const out=await gateway({method:req.method,requestOrigin:req.headers.origin,
      authorization:req.headers.authorization,body:req.body});
    return res.status(out.http).json(out.result);
  }catch{
    return res.status(503).json({status:"unavailable"});
  }
}
