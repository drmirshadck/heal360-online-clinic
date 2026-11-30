/* DotCom by Arshees — "Articles" tab in the doctor dashboard.
 * The doctor writes a health article, adds photos, and publishes it to the clinic website.
 * Mounted by doctor.html:  HealArticles.mount(element, { api, toast })
 * Photos are shrunk in the browser before they are sent, so a phone photo uploads quickly.
 */
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MAXP = 5;
  const day = t => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

  function addCss() {
    if (document.getElementById("artCss")) return;
    const s = document.createElement("style"); s.id = "artCss";
    s.textContent = `
.ar .top{display:flex;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px;flex-wrap:wrap}
.ar .row{display:flex;gap:12px;align-items:flex-start;border:1.5px solid var(--line);border-radius:14px;padding:12px;margin-bottom:10px;background:#fff}
.ar .row img{width:76px;height:58px;object-fit:cover;border-radius:10px;flex:none}
.ar .row .mid{flex:1;min-width:0}
.ar .row b{display:block;font-size:16px;line-height:1.3}
.ar .row .meta{color:var(--mut);font-size:13px;margin-top:2px}
.ar .tag{display:inline-block;font-size:12px;font-weight:700;border-radius:99px;padding:2px 9px;margin-left:6px}
.ar .tag.live{background:#e7f5ee;color:#176b45}.ar .tag.draft{background:#fdf2e2;color:#8a5a12}
.ar .acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.ar label{display:block;font-weight:700;margin:14px 0 4px}
.ar input[type=text],.ar textarea{width:100%;font:inherit;border:1.5px solid var(--line);border-radius:12px;padding:10px 12px;background:#fff}
.ar textarea{min-height:230px;line-height:1.6;resize:vertical}
.ar .hint{color:var(--mut);font-size:13px;margin-top:4px}
.ar .pics{display:flex;gap:10px;flex-wrap:wrap;margin-top:8px}
.ar .pic{position:relative;width:104px}
.ar .pic img{width:104px;height:78px;object-fit:cover;border-radius:10px;display:block}
.ar .pic .x{position:absolute;top:-7px;right:-7px;background:#b3261e;color:#fff;border:0;border-radius:50%;width:24px;height:24px;font-weight:700;cursor:pointer;line-height:1}
.ar .pic .t{font-size:12px;color:var(--mut);text-align:center;margin-top:2px}
.ar .cover img{width:100%;max-width:320px;height:auto;border-radius:12px;display:block;margin-top:8px}
.ar .bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:18px}
.ar .sw{display:flex;align-items:center;gap:8px;font-weight:700}
.ar .empty{text-align:center;color:var(--mut);padding:26px 10px}
`;
    document.head.appendChild(s);
  }

  /* shrink a photo in the browser: long side 1600px, JPEG — a 4 MB phone photo becomes a few hundred KB */
  function shrink(file) {
    return new Promise((res, rej) => {
      if (!/^image\//.test(file.type)) return rej(new Error("Please choose a photo (JPG or PNG)."));
      const fr = new FileReader();
      fr.onerror = () => rej(new Error("That photo could not be read."));
      fr.onload = () => {
        const im = new Image();
        im.onerror = () => rej(new Error("That photo could not be read."));
        im.onload = () => {
          const max = 1600, sc = Math.min(1, max / Math.max(im.width, im.height));
          const c = document.createElement("canvas");
          c.width = Math.round(im.width * sc); c.height = Math.round(im.height * sc);
          const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
          x.drawImage(im, 0, 0, c.width, c.height);
          let q = 0.82, out = c.toDataURL("image/jpeg", q);
          while (out.length > 1700 * 1024 && q > 0.4) { q -= 0.12; out = c.toDataURL("image/jpeg", q); }
          res(out);
        };
        im.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  const choose = () => new Promise(res => {
    const i = document.createElement("input"); i.type = "file"; i.accept = "image/*";
    i.onchange = () => res(i.files && i.files[0] ? i.files[0] : null);
    i.click();
  });

  function mount(el, ctx) {
    addCss();
    const api = ctx.api, toast = ctx.toast || (() => {});
    el.innerHTML = `<div class="ar" id="arRoot"><div class="empty">Loading your articles…</div></div>`;
    const root = el.querySelector("#arRoot");
    let mine = [];

    async function list() {
      let j; try { j = await api("/my-articles"); } catch (e) { root.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
      mine = j.articles || [];
      root.innerHTML = `<div class="top"><p class="note" style="margin:0;flex:1;min-width:220px">Write a health article for patients. Once published it appears on the clinic website under <b>Health articles</b>, with your name.</p><button class="btn" id="arNew">Write a new article</button></div>` +
        (mine.length ? mine.map(a => `<div class="row">
            ${a.cover ? `<img src="${esc(imgUrl(a.id, 0, a.up))}" alt="">` : ""}
            <div class="mid"><b>${esc(a.title)}<span class="tag ${a.pub ? "live" : "draft"}">${a.pub ? "On the website" : "Draft"}</span></b>
              <div class="meta">${esc(day(a.at))}${a.mins ? " · " + a.mins + " min read" : ""}</div>
              <div class="acts">
                <button class="btn ghost" data-ed="${esc(a.id)}">Edit</button>
                ${a.pub ? `<a class="btn ghost" target="_blank" rel="noopener" href="article.html?id=${encodeURIComponent(a.id)}">View on the website</a>` : ""}
                <button class="btn no" data-del="${esc(a.id)}">Delete</button>
              </div></div></div>`).join("")
          : `<div class="empty"><b>You have not written an article yet.</b><br>Tap <b>Write a new article</b> to start.</div>`);
      root.querySelector("#arNew").onclick = () => editor(null);
      root.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => editor(mine.find(a => a.id === b.dataset.ed)));
      root.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
        const a = mine.find(x => x.id === b.dataset.del);
        if (!confirm(`Delete "${a.title}"? It will disappear from the website.`)) return;
        b.disabled = true;
        try { await api("/article-del", { method: "POST", body: JSON.stringify({ id: a.id }) }); toast("Article deleted."); list(); }
        catch (e) { toast(e.message); b.disabled = false; }
      });
    }
    const helper = (window.SITE && window.SITE.helper && window.SITE.helper.url) || "";
    const imgUrl = (id, n, v) => `${helper}/article-img?id=${encodeURIComponent(id)}&n=${n}&v=${v || 0}`;

    async function editor(card) {
      let full = null;
      if (card) {
        try { full = (await api("/my-article?id=" + encodeURIComponent(card.id))).article; }
        catch (e) { toast(e.message); return; }
      }
      const a = full || { id: "", title: "", summary: "", body: "", cover: null, imgs: [], pub: true, up: 0 };
      let cover = a.cover ? { keep: true, url: imgUrl(a.id, 0, a.up) } : null;
      let pics = (a.imgs || []).map((m, i) => ({ keep: i + 1, url: imgUrl(a.id, i + 1, a.up) }));

      root.innerHTML = `
        <div class="top"><button class="btn ghost" id="arBack">‹ All articles</button>
          <span class="sw"><input type="checkbox" id="arPub" ${a.pub ? "checked" : ""}> Show on the website</span></div>
        <label for="arTitle">Title</label>
        <input type="text" id="arTitle" maxlength="120" placeholder="For example: Five simple steps for a child's frequent cold" value="${esc(a.title)}">
        <label for="arSum">One-line summary <span style="font-weight:400;color:var(--mut)">(optional)</span></label>
        <input type="text" id="arSum" maxlength="300" placeholder="Shown under the title on the website" value="${esc(a.summary || "")}">
        <label>Cover photo <span style="font-weight:400;color:var(--mut)">(optional)</span></label>
        <div class="cover" id="arCover"></div>
        <label for="arBody">The article</label>
        <textarea id="arBody" maxlength="20000" placeholder="Write here.&#10;&#10;Leave an empty line between paragraphs.&#10;Start a line with ## for a heading, and with - for a bullet point.">${esc(a.body || "")}</textarea>
        <p class="hint">Empty line = new paragraph · <b>## </b>at the start of a line = heading · <b>- </b>= bullet point · <b>**word**</b> = bold</p>
        <label>Photos inside the article <span style="font-weight:400;color:var(--mut)">(up to ${MAXP})</span></label>
        <div class="pics" id="arPics"></div>
        <button class="btn ghost" id="arAddPic" style="margin-top:8px">Add a photo</button>
        <p class="hint">Each photo gets a tag like <b>[img1]</b>. Put that tag on its own line in the article, where the photo should appear. Tap a photo to drop its tag in at the end.</p>
        <p class="err" id="arErr"></p>
        <div class="bar"><button class="btn" id="arSave">Save</button><button class="btn ghost" id="arCancel">Cancel</button></div>`;

      const $ = id => root.querySelector("#" + id);
      const err = m => { $("arErr").textContent = m || ""; };
      const drawCover = () => {
        $("arCover").innerHTML = cover
          ? `<img src="${esc(cover.url)}" alt=""><div class="acts"><button class="btn ghost" id="arCovCh">Change</button><button class="btn no" id="arCovX">Remove</button></div>`
          : `<button class="btn ghost" id="arCovCh">Choose a cover photo</button>`;
        $("arCovCh").onclick = async () => {
          const f = await choose(); if (!f) return;
          try { const d = await shrink(f); cover = { data: d, url: d }; drawCover(); } catch (e) { err(e.message); }
        };
        const x = $("arCovX"); if (x) x.onclick = () => { cover = null; drawCover(); };
      };
      const drawPics = () => {
        $("arPics").innerHTML = pics.map((p, i) => `<div class="pic"><img src="${esc(p.url)}" alt="" data-ins="${i + 1}" style="cursor:pointer"><button class="x" data-rm="${i}" title="Remove">×</button><div class="t">[img${i + 1}]</div></div>`).join("")
          || `<span class="hint">No photos yet.</span>`;
        $("arPics").querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { pics.splice(+b.dataset.rm, 1); drawPics(); });
        $("arPics").querySelectorAll("[data-ins]").forEach(im => im.onclick = () => {
          const t = $("arBody"); t.value = t.value.replace(/\s*$/, "") + "\n\n[img" + im.dataset.ins + "]\n";
          t.focus(); t.scrollTop = t.scrollHeight;
        });
        $("arAddPic").disabled = pics.length >= MAXP;
      };
      drawCover(); drawPics();
      $("arAddPic").onclick = async () => {
        if (pics.length >= MAXP) return;
        const f = await choose(); if (!f) return;
        try { const d = await shrink(f); pics.push({ data: d, url: d }); drawPics(); } catch (e) { err(e.message); }
      };
      $("arBack").onclick = $("arCancel").onclick = () => list();
      $("arSave").onclick = async () => {
        err("");
        const payload = {
          id: a.id || undefined,
          title: $("arTitle").value.trim(),
          summary: $("arSum").value.trim(),
          body: $("arBody").value,
          pub: $("arPub").checked,
          cover: cover ? (cover.keep ? { keep: true } : { data: cover.data }) : null,
          imgs: pics.map(p => (p.keep ? { keep: p.keep } : { data: p.data }))
        };
        if (payload.title.length < 4) return err("Please give the article a title.");
        if (payload.body.trim().length < 40) return err("Please write the article before saving.");
        $("arSave").disabled = true; $("arSave").textContent = "Saving…";
        try {
          const r = await api("/article-save", { method: "POST", body: JSON.stringify(payload) });
          toast(r.pub ? "Saved. It is on the website now." : "Saved as a draft.");
          list();
        } catch (e) { err(e.message); $("arSave").disabled = false; $("arSave").textContent = "Save"; }
      };
    }

    list();
  }

  window.HealArticles = { mount };
})();
