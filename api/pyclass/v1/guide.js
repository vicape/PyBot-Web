import { guide } from "../../../src/platform/pyclassAiGuide.js";

export default function handler(req,res) {
  res.setHeader("X-Content-Type-Options","nosniff");
  if (process.env.PYCLASS_AI_CLASS_LINKS_ENABLED !== "true") {
    res.setHeader("Cache-Control","no-store");
    return res.status(404).json({error:"not_available"});
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow","GET, HEAD");
    return res.status(405).json({error:"method_not_allowed"});
  }
  res.setHeader("Cache-Control","public, max-age=300");
  if (req.method === "HEAD") return res.status(200).end();
  return res.status(200).json(guide);
}
