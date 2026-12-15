export default function handler(req,res) {
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Security-Policy","default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  if (process.env.PYCLASS_AI_CLASS_LINKS_ENABLED !== "true") return res.status(404).end();
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow","GET, HEAD");
    return res.status(405).end();
  }
  // A preview or visit never reads or redeems the secret fragment.
  res.setHeader("Content-Type","text/html; charset=utf-8");
  if (req.method === "HEAD") return res.status(200).end();
  return res.status(200).send('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Enlace temporal de PyClass</title><main><h1>Enlace temporal de PyClass</h1><p>Pegá el enlace completo en un chat que tenga el conector PyClass y decile qué querés preparar. Visitar esta página no usa el enlace.</p><p>Compartilo solo con el chat en el que quieras usarlo. Autoriza a leer el índice de ese contenido y guardar una propuesta, sin publicar ni asignar.</p></main></html>');
}
