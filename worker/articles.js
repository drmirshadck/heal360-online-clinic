/* DotCom by Arshees — health articles written by the doctors.
 *
 * Public (the clinic website):
 *   GET  /articles                 -> {articles:[...]}  published only, newest first
 *   GET  /article?id=              -> the whole article (published only)
 *   GET  /article-img?id=&n=       -> the picture itself (n 0 = cover; kept in the browser cache for a year,
 *                                     the address carries ?v= so a changed picture shows at once)
 * Doctor dashboard (PIN):
 *   GET  /my-articles              -> that doctor's own articles, drafts included
 *   GET  /my-article?id=           -> one of her own articles in full (a draft too)
 *   POST /article-save             -> {id?, title, summary, body, pub, cover:{data}|{keep:true}|null, imgs:[{data}|{keep:n}]}
 *   POST /article-del              -> {id}
 *
 * Kept in KV (binding PUSH): "art:i" = the index, "art:<id>" = one article, "artimg:<id>:<n>" = one picture.
 * Articles are public writing by the clinic, so nothing here is encrypted. A doctor can only touch her own.
 */
const IDX = "art:i";
const aKey = id => "art:" + id;
const iKey = (id, n) => "artimg:" + id + ":" + n;
const MAX_IMG = 1800 * 1024;   // about 1.8 MB a picture, after the dashboard shrinks it
const MAX_EXTRA = 5;           // how many pictures may sit inside the text, besides the cover

const PUBLIC = ["/articles", "/article", "/article-img"];
const DOCTOR = ["/my-articles", "/my-article", "/article-save", "/article-del"];
export const isArticlePublic = p => PUBLIC.includes(p);
export const isArticleDoctor = p => DOCTOR.includes(p);

const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json;charset=utf-8", ...h } });
const bad = (s, m) => Object.assign(new Error(m), { status: s, publicMessage: m });
const clean = (v, n) => String(v ?? "").replace(/\r/g, "").slice(0, n).trim();
const idOf = v => String(v || "").replace(/[^a-z0-9]/gi, "").slice(0, 24);
const slugOf = t => t.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 16);

async function index(env) { return (await env.PUSH.get(IDX, "json")) || []; }
async function putIndex(env, list) { await env.PUSH.put(IDX, JSON.stringify(list.slice(0, 400))); }
const card = a => ({ id: a.id, title: a.title, summary: a.summary, docId: a.docId, docName: a.docName,
  at: a.at, up: a.up, cover: !!a.cover, mins: a.mins || 0, pub: !!a.pub });

/* a picture arrives from the dashboard as a data URL */
function picture(v) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(v && v.data || ""));
  if (!m) throw bad(400, "That picture could not be read. Please choose a JPG or PNG photo.");
  const bin = atob(m[2]);
  if (bin.length > MAX_IMG) throw bad(413, "That picture is too large. Please choose a smaller one.");
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return { mime: m[1], buf };
}
async function savePic(env, id, n, v) {
  const { mime, buf } = picture(v);
  await env.PUSH.put(iKey(id, n), buf, { metadata: { mime } });
  return mime;
}

export async function articlePublic(req, env, url, p) {
  const M = req.method;
  if (p === "/articles" && M === "GET") {
    const list = (await index(env)).filter(a => a.pub);
    return json({ articles: list.map(card) }, 200, { "cache-control": "public, max-age=60" });
  }
  if (p === "/article" && M === "GET") {
    const a = await env.PUSH.get(aKey(idOf(url.searchParams.get("id"))), "json");
    if (!a || !a.pub) throw bad(404, "This article was not found.");
    return json({ article: a }, 200, { "cache-control": "public, max-age=60" });
  }
  if (p === "/article-img" && M === "GET") {
    const id = idOf(url.searchParams.get("id"));
    const n = Math.max(0, Math.min(MAX_EXTRA, parseInt(url.searchParams.get("n") || "0", 10) || 0));
    const r = await env.PUSH.getWithMetadata(iKey(id, n), { type: "arrayBuffer" });
    if (!r || !r.value) throw bad(404, "This picture was not found.");
    return new Response(r.value, { headers: { "content-type": (r.metadata && r.metadata.mime) || "image/jpeg",
      "cache-control": "public, max-age=31536000, immutable" } });
  }
  throw bad(404, "Not found.");
}

export async function articleDoctor(req, env, url, p, doc) {
  const M = req.method;
  if (p === "/my-articles" && M === "GET") {
    const list = (await index(env)).filter(a => a.docId === doc.id);
    return json({ articles: list.map(card) });
  }

  if (p === "/my-article" && M === "GET") {
    const a = await env.PUSH.get(aKey(idOf(url.searchParams.get("id"))), "json");
    if (!a) throw bad(404, "This article was not found.");
    if (a.docId !== doc.id) throw bad(403, "You can only open your own articles.");
    return json({ article: a });
  }

  if (p === "/article-save" && M === "POST") {
    const b = await req.json().catch(() => ({}));
    const title = clean(b.title, 120);
    if (title.length < 4) throw bad(400, "Please give the article a title.");
    const body = clean(b.body, 20000);
    if (body.length < 40) throw bad(400, "Please write the article before saving.");
    const list = await index(env);
    const id = idOf(b.id) || (slugOf(title) + Date.now().toString(36)).slice(-24);
    const old = idOf(b.id) ? await env.PUSH.get(aKey(id), "json") : null;
    if (idOf(b.id) && (!old || old.docId !== doc.id)) throw bad(403, "You can only change your own articles.");
    const summary = clean(b.summary, 300) ||
      (body.replace(/\[img\d\]/g, " ").replace(/^#+ /gm, "").replace(/\s+/g, " ").trim().slice(0, 180) + "…");

    /* cover picture (slot 0): a new one, the one already there, or none */
    let cover = null;
    if (b.cover && b.cover.keep && old && old.cover) cover = old.cover;
    else if (b.cover && b.cover.data) cover = await savePic(env, id, 0, b.cover);
    else if (old && old.cover) await env.PUSH.delete(iKey(id, 0)).catch(() => {});

    /* pictures inside the text (slots 1..5), in the order given. Kept ones are read before anything is
       written, so moving a picture up or down cannot overwrite it. */
    const want = Array.isArray(b.imgs) ? b.imgs.slice(0, MAX_EXTRA) : [];
    const held = {};
    for (const w of want) {
      if (w && w.keep && old && old.imgs && old.imgs[w.keep - 1]) {
        held[w.keep] = await env.PUSH.getWithMetadata(iKey(id, w.keep), { type: "arrayBuffer" });
      }
    }
    const imgs = [];
    for (let i = 0; i < want.length; i++) {
      const w = want[i], n = i + 1;
      if (w && w.keep && held[w.keep] && held[w.keep].value) {
        await env.PUSH.put(iKey(id, n), held[w.keep].value, { metadata: held[w.keep].metadata });
        imgs.push(old.imgs[w.keep - 1]);
      } else if (w && w.data) imgs.push(await savePic(env, id, n, w));
    }
    for (let n = imgs.length + 1; n <= MAX_EXTRA; n++) await env.PUSH.delete(iKey(id, n)).catch(() => {});

    const now = Date.now();
    const a = { id, title, summary, body, cover, imgs, docId: doc.id, docName: doc.name, pub: b.pub !== false,
      at: old ? old.at : now, up: now, mins: Math.max(1, Math.round(body.split(/\s+/).length / 190)) };
    await env.PUSH.put(aKey(id), JSON.stringify(a));
    const rest = list.filter(x => x.id !== id);
    rest.push(card(a));
    await putIndex(env, rest.sort((x, y) => y.at - x.at));
    return json({ ok: true, id, pub: a.pub, up: a.up });
  }

  if (p === "/article-del" && M === "POST") {
    const b = await req.json().catch(() => ({}));
    const id = idOf(b.id);
    const a = await env.PUSH.get(aKey(id), "json");
    if (!a) throw bad(404, "This article was not found.");
    if (a.docId !== doc.id) throw bad(403, "You can only remove your own articles.");
    for (let n = 0; n <= MAX_EXTRA; n++) await env.PUSH.delete(iKey(id, n)).catch(() => {});
    await env.PUSH.delete(aKey(id));
    await putIndex(env, (await index(env)).filter(x => x.id !== id));
    return json({ ok: true });
  }
  throw bad(404, "Not found.");
}
