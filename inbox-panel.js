/* Heal 360 — WhatsApp messages inside the doctor dashboard (Messages tab).
   window.HealInbox.mount(el, { api, toast })  draws the chat list / one chat inside el.
   window.HealInbox.count(api)                  resolves to the number of unread chats that are mine or new (for the tab badge). */
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const css = `
  .wi .ft{display:flex;gap:6px;margin:0 0 10px;flex-wrap:wrap}
  .wi .ft button{border:1.5px solid var(--line);background:var(--card);border-radius:999px;padding:7px 13px;font-size:13.5px;font-weight:700;color:var(--muted)}
  .wi .ft button[aria-pressed=true]{background:var(--deep);color:#fff;border-color:var(--deep)}
  .wi .row{display:flex;gap:12px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:12px 13px;margin-bottom:9px;cursor:pointer;width:100%;text-align:left}
  .wi .av{flex:none;width:42px;height:42px;border-radius:50%;background:#dff3ef;color:var(--deep);display:grid;place-items:center;font:700 16px Outfit,system-ui}
  .wi .mid{flex:1;min-width:0}.wi .mid b{display:block;font-size:15.5px}
  .wi .mid .l{display:block;color:var(--muted);font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .wi .rt{text-align:right;font-size:12px;color:var(--muted);white-space:nowrap}
  .wi .cnt{display:inline-grid;place-items:center;min-width:22px;height:22px;border-radius:11px;background:#25d366;color:#fff;font-size:12px;font-weight:700;padding:0 6px;margin-top:5px}
  .wi .chip{display:inline-block;font-size:11.5px;font-weight:700;border-radius:99px;padding:2px 9px;margin:3px 5px 0 0;background:#e6eef0;color:var(--deep)}
  .wi .chip.new{background:#fff1d6;color:#8a5a00}.wi .chip.mine{background:#dff3ef;color:#0b6b57}.wi .chip.other{background:#eceff1;color:#5d727a}
  .wi .empty{text-align:center;color:var(--muted);padding:34px 10px;line-height:1.5}
  .wi .top{display:flex;align-items:center;gap:8px;margin-bottom:8px}
  .wi .top .bk{border:0;background:var(--card);border:1.5px solid var(--line);border-radius:999px;padding:7px 13px;font-weight:700;color:var(--deep)}
  .wi .top .who{flex:1;min-width:0}.wi .top .who b{display:block;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wi .top .who small{color:var(--muted)}
  .wi .claim{display:flex;gap:8px;align-items:center;justify-content:space-between;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px 12px;margin-bottom:8px;font-size:13.5px}
  .wi .claim button{border:0;border-radius:999px;padding:8px 14px;font-weight:700;background:var(--deep);color:#fff}
  .wi .claim button.ghost{background:#e6eef0;color:var(--deep)}
  .wi .chatbox{display:flex;flex-direction:column;height:calc(100dvh - 300px);min-height:320px;background:#eef3f4;border-radius:16px;border:1px solid var(--line);overflow:hidden}
  .wi .msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}
  .wi .b{max-width:84%;padding:9px 12px;border-radius:16px;font-size:15px;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere}
  .wi .b small{display:block;margin-top:4px;font-size:11px;opacity:.65}
  .wi .in{align-self:flex-start;background:#fff;border:1px solid var(--line);border-bottom-left-radius:5px}
  .wi .out{align-self:flex-end;background:#d8f5df;border-bottom-right-radius:5px}
  .wi .day{align-self:center;font-size:12px;color:var(--muted);background:#e1eaec;border-radius:99px;padding:3px 12px;margin:6px 0}
  .wi .compose{background:#fff;border-top:1px solid var(--line);padding:10px}
  .wi .line{display:flex;gap:8px;align-items:flex-end}
  .wi textarea{flex:1;font:inherit;font-size:16px;border:1.5px solid var(--line);border-radius:16px;padding:10px 12px;resize:none;max-height:140px;min-height:44px}
  .wi .send{flex:none;background:#25d366;border:0;color:#fff;border-radius:50%;width:46px;height:46px;font-size:20px;font-weight:700}
  .wi .send:disabled{opacity:.5}
  .wi .closed{background:#fff8e6;border:1px solid #f3dfa8;border-radius:12px;padding:10px 12px;font-size:13.5px;color:#6b5314}
  .wi .wa{display:inline-block;margin-top:6px;color:#128c4a;font-weight:700}`;
  let styled = false;
  function addCss() { if (styled) return; styled = true; const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); }

  const ago = ms => {
    const d = new Date(ms), n = new Date();
    if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
    return new Date(n - 864e5).toDateString() === d.toDateString() ? "Yesterday" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  };

  /* pictures, voice notes and files sent by the patient: fetched with the doctor's own login, shown inside the chat */
  const mediaCache = {};
  async function loadMedia(box, phone, api) {
    for (const el of box.querySelectorAll(".med[data-mid]")) {
      const id = el.dataset.mid, k = phone + ":" + id;
      try {
        let f = mediaCache[k]; if (!f) { const j = await api("/inbox/media?p=" + encodeURIComponent(phone) + "&id=" + encodeURIComponent(id)); const bin = Uint8Array.from(atob(j.data), c => c.charCodeAt(0)); f = mediaCache[k] = { url: URL.createObjectURL(new Blob([bin], { type: j.mime })), mime: j.mime, name: j.name }; }
        const kind = el.dataset.k;
        if (/^image\/(jpeg|png|gif|webp)$/.test(f.mime)) el.innerHTML = `<a href="${f.url}" target="_blank" rel="noopener"><img src="${f.url}" alt="Photo from patient" style="max-width:100%;max-height:260px;border-radius:10px;display:block"></a>`;
        else if (kind === "audio" || /^audio\//.test(f.mime)) el.innerHTML = `<audio controls src="${f.url}" style="max-width:100%"></audio>`;
        else if (kind === "video" && /^video\//.test(f.mime)) el.innerHTML = `<video controls src="${f.url}" style="max-width:100%;max-height:260px;border-radius:10px"></video>`;
        else el.innerHTML = `<a href="${f.url}" download="${esc(f.name || el.dataset.n || "file")}" style="font-weight:700">⬇ ${esc(f.name || el.dataset.n || "Download file")}</a>`;
        if (el.dataset.retry) { const tx = el.parentNode.querySelector(".tx"); if (tx) tx.remove(); }
      } catch (e) { if (el.dataset.retry) el.remove(); else el.textContent = "[File could not be loaded – open it in WhatsApp]"; }
    }
  }
  const label = t => t.name || ("+" + t.phone);
  /* who is this chat for?  mine = my patient, or I took it;  new = no booking found;  other = another doctor's */
  const kind = (t, meId) => (t.claim ? (t.claim.id === meId ? "mine" : "other") : (t.doc === meId ? "mine" : (t.doc ? "other" : "new")));

  async function count(api) {
    try { const j = await api("/inbox/threads"); const me = j.meId; return j.threads.filter(t => t.unread && kind(t, me) !== "other").length; } catch (e) { return 0; }
  }

  function mount(el, ctx) {
    addCss();
    const api = ctx.api, toast = ctx.toast || (() => {});
    el.innerHTML = `<div class="wi" id="wiRoot"></div>`;
    const root = el.querySelector("#wiRoot");
    let threads = [], meId = "", me = "", filter = "", openPhone = "", lastCount = -1, timer = null;
    const alive = () => document.body.contains(root);
    const tick = () => { if (!alive()) { clearInterval(timer); return; } if (document.visibilityState !== "visible") return; (openPhone ? chat(false) : list(false)).catch(() => {}); };

    async function list(first) {
      let j; try { j = await api("/inbox/threads"); } catch (e) { if (first) root.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
      if (openPhone || !alive()) return;
      threads = j.threads; meId = j.meId || meId; me = j.me || me;
      const mine = threads.filter(t => kind(t, meId) === "mine"), fresh = threads.filter(t => kind(t, meId) === "new");
      if (!filter) filter = mine.length ? "mine" : (fresh.length ? "new" : "all");
      const un = a => a.reduce((n, t) => n + (t.unread || 0), 0);
      const shown = filter === "mine" ? mine : filter === "new" ? fresh : threads;
      const btn = (k, text, arr) => `<button data-f="${k}" aria-pressed="${filter === k}">${text}${un(arr) ? " (" + un(arr) + ")" : ""}</button>`;
      root.innerHTML = `<div class="ft">${btn("mine", "My patients", mine)}${btn("new", "New enquiries", fresh)}${btn("all", "All", threads)}</div>` +
        (shown.length ? shown.map(t => {
          const k = kind(t, meId);
          const chips = (t.docName ? `<span class="chip ${k === "mine" ? "mine" : "other"}">${esc(t.docName)}'s patient</span>` : `<span class="chip new">New enquiry</span>`) + (t.claim ? `<span class="chip ${t.claim.id === meId ? "mine" : "other"}">${t.claim.id === meId ? "You are handling this" : "Handling: " + esc(t.claim.name)}</span>` : "");
          return `<button class="row" data-p="${esc(t.phone)}"><div class="av">${esc((label(t).replace(/[^A-Za-z0-9]/g, "")[0] || "#").toUpperCase())}</div><div class="mid"><b>${esc(label(t))}</b><span class="l">${t.lastDir === "out" ? "You: " : ""}${esc(t.last)}</span>${chips}</div><div class="rt">${esc(ago(t.at))}${t.unread ? `<br><span class="cnt">${t.unread}</span>` : ""}</div></button>`;
        }).join("") : `<div class="empty"><b>No messages here.</b><br>${filter === "mine" ? "When one of your patients writes on WhatsApp, it appears here and your phone gets an alert." : "Nothing in this list yet."}</div>`);
      root.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { filter = b.dataset.f; list(false); });
      root.querySelectorAll(".row").forEach(b => b.onclick = () => open(b.dataset.p));
      ctx.onCount && ctx.onCount(threads.filter(t => t.unread && kind(t, meId) !== "other").length);
    }

    async function open(phone) {
      openPhone = phone; lastCount = -1;
      root.innerHTML = `<div class="top"><button class="bk" id="wiBack">‹ All chats</button><div class="who"><b id="wiName"></b><small id="wiSub"></small></div></div><div id="wiClaim"></div><div class="chatbox"><div class="msgs" id="wiMsgs"></div><div class="compose" id="wiCmp"></div></div>`;
      root.querySelector("#wiBack").onclick = () => { openPhone = ""; filter = filter || ""; list(true); };
      await chat(true);
    }

    async function chat(first) {
      let j; try { j = await api("/inbox/thread?p=" + encodeURIComponent(openPhone)); } catch (e) { toast(e.message); return; }
      const box = root.querySelector("#wiMsgs"); if (!box) return;
      meId = j.meId || meId;
      root.querySelector("#wiName").textContent = j.name || "+" + j.phone;
      const k = kind(j, meId);
      root.querySelector("#wiSub").textContent = "+" + j.phone + " · " + (j.docName ? j.docName + "'s patient" : "New enquiry (no booking yet)");
      const cl = root.querySelector("#wiClaim");
      const tr = (j.others && j.others.length && (j.claim ? j.claim.id === meId : (!j.doc || j.doc === meId)) && j.claim) || (j.others && j.others.length && !j.claim && j.doc === meId)
? `<div class="claim" style="margin-top:-2px"><span>Hand this patient to:</span><span style="display:flex;gap:6px"><select id="wiTo" style="font:inherit;border:1.5px solid var(--line);border-radius:10px;padding:6px">${j.others.map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select><button class="ghost" id="wiTr">Transfer</button></span></div>` : "";
cl.innerHTML = (j.claim
? `<div class="claim"><span>${j.claim.id === meId ? "<b>You</b> are handling this chat." : "<b>" + esc(j.claim.name) + "</b> is handling this chat."}${j.claim.from ? " (passed on by " + esc(j.claim.from) + ")" : ""}</span>${j.claim.id === meId ? `<button class="ghost" id="wiRel">Release</button>` : ""}</div>`
: `<div class="claim"><span>${k === "new" ? "Nobody has taken this message yet." : "Not taken yet."}</span><button id="wiTake">I'll take this</button></div>`) + tr;
const tk = cl.querySelector("#wiTake"), rl = cl.querySelector("#wiRel"), tb = cl.querySelector("#wiTr");
if (tb) tb.onclick = async () => { const to = cl.querySelector("#wiTo").value, nm = cl.querySelector("#wiTo").selectedOptions[0].textContent; if (!confirm("Pass this patient to " + nm + "? You will no longer see this chat.")) return; tb.disabled = true; try { await api("/inbox/transfer", { method: "POST", body: JSON.stringify({ phone: openPhone, to }) }); toast("Passed to " + nm + "."); openPhone = ""; list(true); } catch (e) { toast(e.message); tb.disabled = false; } };
if (tk) tk.onclick = async () => { tk.disabled = true; try { await api("/inbox/claim", { method: "POST", body: JSON.stringify({ phone: openPhone }) }); toast("This chat is yours now."); await chat(false); } catch (e) { toast(e.message); tk.disabled = false; } };
if (rl) rl.onclick = async () => { rl.disabled = true; try { await api("/inbox/claim", { method: "POST", body: JSON.stringify({ phone: openPhone, release: true }) }); await chat(false); } catch (e) { toast(e.message); rl.disabled = false; } };
const atBottom = first || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      let lastDay = "", html = "";
      for (const m of j.msgs) {
        const d = new Date(m.at).toDateString(); if (d !== lastDay) { lastDay = d; html += `<div class="day">${esc(new Date(m.at).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }))}</div>`; }
        html += `<div class="b ${m.d}">${m.media ? `<div class="med" data-mid="${esc(m.id)}" data-k="${esc(m.media.kind)}" data-n="${esc(m.media.name || "")}">Loading ${esc(m.media.kind === "document" ? "file" : m.media.kind === "audio" ? "voice message" : m.media.kind)}…</div>` : m.retry ? `<div class="med" data-mid="${esc(m.id)}" data-k="${esc(m.retry)}" data-n="${esc(m.rname || "")}" data-retry="1"></div>` : ""}${m.text ? (m.retry ? `<span class="tx">${esc(m.text)}</span>` : esc(m.text)) : ""}<small>${esc(new Date(m.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }))}${m.d === "out" ? (m.by ? " · " + esc(m.by) : "") + (m.st === "failed" ? " · not delivered" : m.st === "read" ? " · read" : m.st === "delivered" ? " · delivered" : " · sent") : ""}</small></div>`;
      }
      if (j.msgs.length !== lastCount) { box.innerHTML = html; lastCount = j.msgs.length; if (atBottom) box.scrollTop = box.scrollHeight; loadMedia(box, openPhone, api); }
      const c = root.querySelector("#wiCmp");
      if (!j.open) { c.innerHTML = `<div class="closed">More than 24 hours have passed since this patient's last message, so WhatsApp does not allow a normal reply now. You can call the patient, or wait for the patient to write again.<br><a class="wa" target="_blank" rel="noopener" href="https://wa.me/${esc(j.phone)}">Open in your own WhatsApp</a></div>`; return; }
      if (!c.querySelector("textarea")) {
        c.innerHTML = `<div class="line"><textarea id="wiTxt" rows="1" maxlength="1500" placeholder="Write your reply…"></textarea><button class="send" id="wiSnd" aria-label="Send">➤</button></div>`;
        const ta = c.querySelector("#wiTxt");
        ta.oninput = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 140) + "px"; };
        const send = async () => {
          const text = ta.value.trim(); if (!text) return; c.querySelector("#wiSnd").disabled = true;
          try { await api("/inbox/reply", { method: "POST", body: JSON.stringify({ phone: openPhone, text }) }); ta.value = ""; ta.style.height = "auto"; await chat(true); }
          catch (e) { toast(e.message); }
          const b = c.querySelector("#wiSnd"); if (b) b.disabled = false;
        };
        c.querySelector("#wiSnd").onclick = send; ta.onkeydown = e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send(); };
      }
    }

    list(true); timer = setInterval(tick, 20000);
  }

  window.HealInbox = { mount, count };
})();
