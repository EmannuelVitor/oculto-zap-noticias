"use strict";
const CFG = { url: "https://mlfixxjwfhgkrtifadbz.supabase.co", key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1sZml4eGp3Zmhna3J0aWZhZGJ6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc4MjAxMDEsImV4cCI6MjExMzM5NjEwMX0.u58pp0TK30o_4rbStk9LH5bXjwNDjhjJTre06_F6YSk" };
const $ = id => document.getElementById(id);
const make = (opts) => window.supabase.createClient(CFG.url, CFG.key, { auth: opts });

/* A sessão principal fica só nesta aba (sessionStorage). A de um NPC fica só na memória. */
const main = make({ storage: window.sessionStorage, storageKey: "oz-main" });
let sb = main;                 // cliente da identidade atual
let master = false;            // quem entrou é o Mestre
const S = { me: null, profiles: {}, nicks: {}, convs: {}, members: {}, last: {}, msgs: [], cid: null, reply: null, speak: {}, channel: null, onceViews: [] };

/* ---------------------------------------------------------------- utilidades */
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v; else if (k.startsWith("on")) e[k] = v; else if (k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
let toastTimer;
function toast(t) { $("toast").textContent = t; $("toast").classList.remove("hide"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.add("hide"), 4000); }
function must({ data, error }) { if (error) throw new Error(error.message); return data; }
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message || "Algo deu errado."); } };
const fmtPhone = d => String(d || "").replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
const fmtTime = t => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fmtDate = t => new Date(t).toLocaleDateString("pt-BR");
const mediaUrl = p => CFG.url + "/storage/v1/object/public/media/" + p;
const staff = () => !!(S.me && (S.me.is_admin || S.me.is_npc));

/** Nome como esta identidade vê: NPC aparece só pelo número para os jogadores. */
function name(id) {
  if (S.nicks[id]) return S.nicks[id];
  const p = S.profiles[id];
  if (!p) return "Desconhecido";
  return p.is_npc && !staff() ? fmtPhone(p.username) : p.display_name;
}
/** Nome que vai escrito no "@": o que todos podem ver. */
const label = id => { const p = S.profiles[id]; return !p ? "Desconhecido" : p.is_npc ? fmtPhone(p.username) : p.display_name; };
const others = cid => (S.members[cid] || []).map(m => m.user_id).filter(i => i !== S.me.id);
const title = c => c.type === "group" ? c.name || "Grupo" : name(others(c.id)[0]);
const speaker = () => { const c = S.convs[S.cid]; const n = S.speak[S.cid]; return staff() && c && c.type === "group" && n && n !== S.me.id ? n : null; };

function avatar(p, fallback, color) {
  if (p && p.avatar_path) return el("img", { class: "av", src: mediaUrl(p.avatar_path), alt: "" });
  const d = el("div", { class: "av" }, (fallback || "?").trim().charAt(0).toUpperCase());
  d.style.background = /^#[0-9a-f]{6}$/i.test(color || "") ? color : "#7c3aed";
  return d;
}
function preview(m) {
  if (!m) return "Nenhuma mensagem ainda";
  if (m.deleted) return "Mensagem apagada";
  if (m.kind === "image") return "Foto";
  if (m.kind === "audio") return "Áudio";
  return m.body || "";
}

/* --------------------------------------------------------------- carregamento */
async function loadBase() {
  const uid = must(await sb.auth.getUser()).user.id;
  const [profiles, contacts, convs, members, recent] = await Promise.all([
    sb.from("profiles").select("*"), sb.from("contacts").select("*").eq("owner", uid),
    sb.from("conversations").select("*"), sb.from("conversation_members").select("*"),
    sb.from("messages").select("*").order("created_at", { ascending: false }).limit(400),
  ]).then(r => r.map(must));
  S.profiles = Object.fromEntries(profiles.map(p => [p.id, p]));
  S.me = S.profiles[uid];
  if (!S.me) throw new Error("Perfil não encontrado.");
  S.nicks = Object.fromEntries(contacts.filter(c => c.nickname).map(c => [c.contact, c.nickname]));
  S.convs = Object.fromEntries(convs.map(c => [c.id, c]));
  S.members = {};
  for (const m of members) (S.members[m.conversation_id] ||= []).push(m);
  S.last = {};
  for (const m of recent) (S.last[m.conversation_id] ||= []).push(m);
}

function renderList() {
  const box = $("convList"); box.textContent = "";
  const when = c => new Date(S.last[c.id]?.[0]?.created_at || c.created_at).getTime();
  for (const c of Object.values(S.convs).sort((a, b) => when(b) - when(a))) {
    const mine = (S.members[c.id] || []).find(m => m.user_id === S.me.id);
    const unread = (S.last[c.id] || []).filter(m => m.kind !== "system" && m.sender_id !== S.me.id && mine && new Date(m.created_at) > new Date(mine.last_read_at)).length;
    const other = c.type === "dm" ? S.profiles[others(c.id)[0]] : null;
    box.append(el("div", { class: "item" + (c.id === S.cid ? " on" : ""), onclick: run(() => openChat(c.id)) },
      avatar(other, title(c), c.type === "group" ? c.color : other?.color),
      el("div", { class: "grow" }, el("div", { class: "cut" }, el("strong", {}, title(c))), el("div", { class: "cut muted small" }, preview(S.last[c.id]?.[0]))),
      unread ? el("span", { class: "badge" }, String(unread)) : null));
  }
  if (!box.children.length) box.append(el("div", { class: "item muted" }, "Nenhuma conversa ainda."));
}

async function fetchMsgs(cid, limit = 300) {
  return must(await sb.from("messages").select("*").eq("conversation_id", cid).order("created_at", { ascending: false }).limit(limit)).reverse();
}

async function openChat(cid) {
  if (S.cid !== cid) { S.reply = null; $("search").value = ""; $("text").value = ""; }
  S.cid = cid;
  S.msgs = await fetchMsgs(cid);
  S.onceViews = must(await sb.from("message_views").select("*"));
  $("app").classList.add("open");
  showPane("chat");
  renderChat(true);
  await markRead();
  renderList();
}

async function markRead() {
  const last = S.msgs[S.msgs.length - 1];
  const mine = (S.members[S.cid] || []).find(m => m.user_id === S.me.id);
  if (!last || !mine || new Date(last.created_at) <= new Date(mine.last_read_at)) return;
  mine.last_read_at = last.created_at;
  await sb.from("conversation_members").update({ last_read_at: last.created_at }).eq("conversation_id", S.cid).eq("user_id", S.me.id);
}

/* ------------------------------------------------------------------- conversa */
function textWithMentions(m) {
  const body = m.body || "", tags = (m.mentions || []).map(id => "@" + label(id));
  const box = el("div", { class: "text" });
  let i = 0;
  while (i < body.length) {
    let at = -1, tag = "";
    for (const t of tags) { const p = body.toLowerCase().indexOf(t.toLowerCase(), i); if (p >= 0 && (at < 0 || p < at)) { at = p; tag = t; } }
    if (at < 0) { box.append(body.slice(i)); break; }
    box.append(body.slice(i, at), el("span", { class: "mention" }, body.slice(at, at + tag.length)));
    i = at + tag.length;
  }
  return box;
}

function bubble(m, group) {
  if (m.kind === "system") return el("div", { class: "sys" }, m.body || "");
  const mine = m.sender_id === S.me.id;
  const b = el("div", { class: "msg" + (mine ? " mine" : ""), id: "m" + m.id });
  if (group && !mine) { const who = el("strong", { class: "small" }, name(m.sender_id)); who.style.color = S.profiles[m.sender_id]?.color || ""; b.append(who); }
  if (m.reply_to && !m.deleted) {
    const q = S.msgs.find(x => x.id === m.reply_to);
    b.append(el("div", { class: "quote", onclick: () => $("m" + m.reply_to)?.scrollIntoView({ block: "center" }) },
      q ? (q.sender_id === S.me.id ? "Você" : name(q.sender_id)) + ": " + preview(q).slice(0, 120) : "Mensagem anterior"));
  }
  if (m.deleted) b.append(el("div", { class: "muted" }, "Mensagem apagada"));
  else if (m.kind === "image") b.append(el("img", { src: mediaUrl(m.media_path), alt: "foto", onclick: () => viewImage(mediaUrl(m.media_path)) }));
  else if (m.kind === "audio") b.append(el("audio", { controls: true, preload: "none", src: mediaUrl(m.media_path) }));
  else if (m.kind === "once") {
    const opened = S.onceViews.some(v => v.message_id === m.id && (mine || v.user_id === S.me.id));
    if (mine) b.append(el("div", {}, "Visualização única" + (opened ? " · aberta" : "")));
    else if (opened) b.append(el("div", { class: "muted" }, "Foto já aberta"));
    else b.append(el("button", { class: "ghost", onclick: run(() => openOnce(m)) }, "Ver uma vez"));
  } else b.append(textWithMentions(m));

  const meta = el("div", { class: "meta" });
  if (!m.deleted) {
    meta.append(el("button", { class: "link", onclick: () => { S.reply = m; renderReply(); $("text").focus(); } }, "Responder"));
    if (mine || (staff() && S.profiles[m.sender_id]?.is_npc)) meta.append(el("button", { class: "link", onclick: run(() => removeMsg(m)) }, "Apagar"));
  } else if (staff()) {
    meta.append(el("button", { class: "link", onclick: run(() => purge(m.id)) }, "Remover"));
    meta.append(el("button", { class: "link", onclick: run(() => purge(null)) }, "Remover todas"));
  }
  meta.append(fmtTime(m.created_at));
  b.append(meta);
  return b;
}

function renderChat(toEnd) {
  const c = S.convs[S.cid];
  if (!c) return closeChat();
  const group = c.type === "group", box = $("msgs");
  const nearEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  $("chatTitle").textContent = title(c);
  $("chatSub").textContent = group ? (S.members[c.id] || []).map(m => m.user_id === S.me.id ? "Você" : name(m.user_id)).join(", ") : "";
  $("expTxt").classList.toggle("hide", !master); $("expJson").classList.toggle("hide", !master);
  const q = $("search").value.trim().toLowerCase();
  box.textContent = "";
  let day = "";
  for (const m of S.msgs) {
    if (q && (m.deleted || !["text", "roll"].includes(m.kind) || !(m.body || "").toLowerCase().includes(q))) continue;
    if (fmtDate(m.created_at) !== day) { day = fmtDate(m.created_at); box.append(el("div", { class: "day" }, day)); }
    box.append(bubble(m, group));
  }
  if (toEnd || nearEnd) box.scrollTop = box.scrollHeight;
  renderSpeaker(c); renderReply();
}

function renderReply() {
  $("replying").classList.toggle("hide", !S.reply);
  $("replyText").textContent = S.reply ? "Respondendo " + name(S.reply.sender_id) + ": " + preview(S.reply).slice(0, 80) : "";
}

function renderSpeaker(c) {
  const bar = $("speaker"); bar.textContent = "";
  bar.classList.toggle("hide", !staff());
  if (!staff()) return;
  const group = c.type === "group", other = group ? null : others(c.id)[0];
  const current = speaker() || S.me.id;
  const chip = (text, on, fn) => bar.append(el("button", { class: "ghost" + (on ? " on" : ""), onclick: run(fn) }, text));
  bar.append(el("span", { class: "muted small" }, "Falar como"));
  chip(S.me.is_npc ? S.me.display_name : "Eu", current === S.me.id, () => { delete S.speak[c.id]; renderChat(); });
  if (master && sb !== main) chip("Mestre", false, () => changeIdentity(null, group ? c.id : null, other));
  Object.values(S.profiles).filter(p => p.is_npc && p.id !== S.me.id && p.id !== other)
    .sort((a, b) => a.display_name.localeCompare(b.display_name))
    .forEach(p => chip(p.display_name, current === p.id, () => {
      if (group) { S.speak[c.id] = p.id; renderChat(); return; }
      if (!master) throw new Error("Entre com a conta do Mestre para trocar de NPC no privado.");
      return changeIdentity(p.id, null, other);
    }));
}

/* --------------------------------------------------------------------- envio */
async function post(kind, body, media, mentions = []) {
  const reply = S.reply?.id || null, npc = speaker();
  const row = npc
    ? must(await sb.rpc("send_as", { p_npc: npc, p_cid: S.cid, p_kind: kind, p_body: body, p_media: media, p_reply: reply, p_mentions: mentions }))
    : must(await sb.from("messages").insert({ conversation_id: S.cid, kind, body, media_path: media, reply_to: reply, mentions }).select().single());
  S.reply = null;
  addMsg(row);
  await markRead();
}

function addMsg(m) {
  if (m.conversation_id === S.cid) {
    const i = S.msgs.findIndex(x => x.id === m.id);
    if (i >= 0) S.msgs[i] = m; else S.msgs.push(m);
    renderChat();
  }
  const l = (S.last[m.conversation_id] ||= []);
  const j = l.findIndex(x => x.id === m.id);
  if (j >= 0) l[j] = m; else l.unshift(m);
  renderList();
}

function roll(text) {
  const t = text.trim();
  const m = /^\/(?:roll|r)\s+(\d*)d(\d+)\s*([+-]\s*\d+)?\s*(.*)$/i.exec(t);
  if (!m) { if (/^\/(roll|r)\b/i.test(t)) throw new Error("Use: /roll 2d20+3"); return null; }
  const n = Number(m[1] || 1), s = Number(m[2]), mod = Number((m[3] || "0").replace(/ /g, ""));
  if (n < 1 || n > 50 || s < 2 || s > 1000) throw new Error("Limites: 1–50 dados, 2–1000 lados.");
  const r = Array.from({ length: n }, () => (crypto.getRandomValues(new Uint32Array(1))[0] % s) + 1);
  const total = r.reduce((a, b) => a + b, mod), who = speaker() ? label(speaker()) : S.me.display_name;
  let out = `${who} rolou ${n}d${s}${mod ? (mod > 0 ? "+" + mod : mod) : ""}: [${r.join(", ")}] = ${total}`;
  if (n === 1 && s === 20) out += r[0] === 20 ? " CRÍTICO!" : r[0] === 1 ? " Falha crítica!" : "";
  return m[4].trim() ? out + `  (${m[4].trim()})` : out;
}

async function sendText() {
  const t = $("text").value.trim();
  if (!t || !S.cid) return;
  const rolled = roll(t);
  const mentions = !rolled && S.convs[S.cid].type === "group" ? others(S.cid).filter(id => t.toLowerCase().includes("@" + label(id).toLowerCase())) : [];
  $("text").value = "";
  try { await post(rolled ? "roll" : "text", rolled || t, null, mentions); }
  catch (e) { $("text").value = t; throw e; }
}

async function upload(bucket, blob, ext) {
  const uid = must(await sb.auth.getUser()).user.id;
  const path = `${uid}/${crypto.randomUUID()}.${ext}`;
  must(await sb.storage.from(bucket).upload(path, blob, { contentType: blob.type, upsert: false }));
  return path;
}

async function sendPhoto(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const cv = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.82));
  toast("Enviando foto…");
  if ($("once").checked) await post("once", "📷 Foto de visualização única", await upload("once", blob, "jpg"));
  else await post("image", null, await upload("media", blob, "jpg"));
  $("once").checked = false;
}

let recorder = null;
async function toggleRecord() {
  if (recorder) { recorder.stop(); return; }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const type = MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "audio/webm";
  const chunks = [], started = Date.now(), cid = S.cid;
  recorder = new MediaRecorder(stream, { mimeType: type });
  recorder.ondataavailable = e => chunks.push(e.data);
  recorder.onstop = run(async () => {
    stream.getTracks().forEach(t => t.stop()); recorder = null; $("mic").textContent = "Áudio";
    const secs = Math.round((Date.now() - started) / 1000);
    if (secs < 1) return toast("Áudio muito curto");
    if (S.cid !== cid) return toast("Áudio descartado: você trocou de conversa.");
    await post("audio", String(secs), await upload("media", new Blob(chunks, { type }), type === "audio/mp4" ? "m4a" : "webm"));
  });
  recorder.start(); $("mic").textContent = "Parar e enviar";
}

async function openOnce(m) {
  const path = must(await sb.rpc("open_once", { mid: m.id }));
  S.onceViews.push({ message_id: m.id, user_id: S.me.id });
  const url = URL.createObjectURL(must(await sb.storage.from("once").download(path)));
  renderChat();
  viewImage(url, () => URL.revokeObjectURL(url));
}

async function removeMsg(m) {
  if (!confirm("Apagar esta mensagem para todos?")) return;
  must(await sb.from("messages").update({ deleted: true }).eq("id", m.id));
  addMsg({ ...m, deleted: true, body: null, media_path: null });
}

async function purge(id) {
  if (!id && !confirm("Remover de vez todos os registros apagados desta conversa?")) return;
  let q = sb.from("messages").delete().eq("conversation_id", S.cid).eq("deleted", true);
  if (id) q = q.eq("id", id);
  must(await q);
  S.msgs = S.msgs.filter(m => !(m.deleted && (!id || m.id === id)));
  renderChat();
}

/* ------------------------------------------------------------------ diálogos */
function dialog(titleText, ...kids) {
  const d = $("dlg"); d.textContent = ""; d.onclose = null;
  d.append(el("h3", {}, titleText), ...kids, el("div", { class: "row" }, el("button", { class: "ghost", onclick: () => d.close() }, "Fechar")));
  if (!d.open) d.showModal();
}
function viewImage(src, onClose) { dialog("Foto", el("img", { class: "full", src, alt: "" })); if (onClose) $("dlg").onclose = () => { $("dlg").textContent = ""; onClose(); }; }
const people = () => Object.values(S.profiles).filter(p => p.id !== S.me.id && (!p.is_npc || staff())).sort((a, b) => name(a.id).localeCompare(name(b.id)));
const personRow = (p, ...right) => el("div", { class: "row" }, avatar(p, name(p.id), p.color), el("div", { class: "grow" }, el("div", {}, name(p.id)), el("div", { class: "muted small" }, fmtPhone(p.username))), ...right);

async function startDm(id) {
  const cid = must(await sb.rpc("get_or_create_dm", { other: id }));
  await refresh(); $("dlg").close(); await openChat(cid);
}
function newChatDialog() {
  const num = el("input", { type: "text", placeholder: "Número do contato" });
  dialog("Nova conversa",
    el("div", { class: "row" }, num, el("button", { onclick: run(async () => {
      const u = num.value.replace(/\D/g, "");
      const p = Object.values(S.profiles).find(x => x.username === u);
      if (!p || p.id === S.me.id) throw new Error("Número não encontrado.");
      await startDm(p.id);
    }) }, "Abrir")),
    ...people().map(p => personRow(p, el("button", { class: "ghost", onclick: run(() => startDm(p.id)) }, "Conversar"))));
}
function picker(list) {
  const rows = list.map(p => { const box = el("input", { type: "checkbox", value: p.id }); return { box, row: personRow(p, box) }; });
  return { rows: rows.map(r => r.row), ids: () => rows.filter(r => r.box.checked).map(r => r.box.value) };
}
function newGroupDialog() {
  const nm = el("input", { type: "text", placeholder: "Nome do grupo", maxLength: 60 });
  const pick = picker(people());
  dialog("Novo grupo", nm, ...pick.rows, el("button", { onclick: run(async () => {
    if (!nm.value.trim()) throw new Error("Dê um nome ao grupo.");
    const cid = must(await sb.rpc("create_group", { gname: nm.value.trim(), member_ids: pick.ids() }));
    await refresh(); $("dlg").close(); await openChat(cid);
  }) }, "Criar grupo"));
}
function infoDialog() {
  const c = S.convs[S.cid];
  if (c.type !== "group") { const p = S.profiles[others(c.id)[0]]; return dialog("Contato", p ? personRow(p) : "", el("p", { class: "muted" }, p?.bio || "")); }
  const admin = (S.members[c.id] || []).some(m => m.user_id === S.me.id && m.role === "admin");
  const inside = new Set((S.members[c.id] || []).map(m => m.user_id));
  const pick = picker(people().filter(p => !inside.has(p.id)));
  const after = async () => { await refresh(); if (S.convs[c.id]) { renderChat(); infoDialog(); } else { $("dlg").close(); closeChat(); } };
  dialog(c.name || "Grupo",
    ...(S.members[c.id] || []).map(m => S.profiles[m.user_id]).filter(Boolean).map(p => personRow(p,
      admin && p.id !== S.me.id ? el("button", { class: "ghost", onclick: run(async () => { if (!confirm("Remover " + name(p.id) + " do grupo?")) return; must(await sb.rpc("remove_member", { cid: c.id, uid: p.id })); await after(); }) }, "Remover") : null)),
    ...(admin && pick.rows.length ? [el("h4", {}, "Adicionar pessoas"), ...pick.rows, el("button", { onclick: run(async () => { if (!pick.ids().length) return; must(await sb.rpc("add_members", { cid: c.id, ids: pick.ids() })); await after(); }) }, "Adicionar")] : []),
    el("div", { class: "row" }, el("button", { class: "ghost", onclick: run(async () => { if (!confirm("Sair deste grupo?")) return; must(await sb.rpc("leave_group", { cid: c.id })); await after(); }) }, "Sair do grupo")));
}

/* ---------------------------------------------------------------- exportação */
async function fetchAll(cid) {
  const all = [];
  for (let from = 0; ; from += 500) {
    const page = must(await sb.from("messages").select("*").eq("conversation_id", cid).order("created_at").order("id").range(from, from + 499));
    all.push(...page);
    if (page.length < 500) return all;
  }
}

function buildExport(format, conv, members, msgs, profiles) {
  const who = id => profiles[id]?.display_name || "Sistema";
  const rows = msgs.map(m => ({
    id: m.id, data: m.created_at, autor: m.kind === "system" ? "Sistema" : who(m.sender_id), numero: profiles[m.sender_id]?.username || null,
    npc: !!profiles[m.sender_id]?.is_npc, tipo: m.kind, texto: m.deleted ? null : m.kind === "audio" ? null : m.body,
    duracao_segundos: m.kind === "audio" && !m.deleted ? Number(m.body) || 0 : undefined,
    arquivo: !m.deleted && m.media_path && (m.kind === "image" || m.kind === "audio") ? mediaUrl(m.media_path) : null,
    apagada: !!m.deleted, respondendo: m.reply_to || null, marcados: (m.mentions || []).map(who),
  }));
  const participants = members.map(m => ({ nome: who(m.user_id), numero: profiles[m.user_id]?.username || null, npc: !!profiles[m.user_id]?.is_npc }));
  if (format === "json") return JSON.stringify({ conversa: { nome: conv.titulo, tipo: conv.type }, exportado_em: new Date().toISOString(), participantes: participants, mensagens: rows }, null, 2);
  const byId = Object.fromEntries(rows.map(r => [r.id, r]));
  const lines = rows.map(r => {
    const q = r.respondendo && byId[r.respondendo];
    const text = r.apagada ? "Mensagem apagada" : r.tipo === "image" ? "[Foto] " + r.arquivo : r.tipo === "audio" ? `[Áudio ${r.duracao_segundos}s] ${r.arquivo}`
      : r.tipo === "once" ? "[Foto de visualização única]" : r.texto || "";
    const d = new Date(r.data);
    return `[${d.toLocaleDateString("pt-BR")} ${fmtTime(r.data)}] ${r.autor}${r.npc ? " (NPC)" : ""}: ${q ? `(respondendo ${q.autor}) ` : ""}${text}`;
  });
  return `Conversa: ${conv.titulo}\nParticipantes: ${participants.map(p => p.nome).join(", ")}\n\n${lines.join("\n")}\n`;
}

async function exportChat(format) {
  if (!master) return;
  const c = S.convs[S.cid];
  toast("Preparando arquivo…");
  const text = buildExport(format, { ...c, titulo: title(c) }, S.members[c.id] || [], await fetchAll(c.id), S.profiles);
  const url = URL.createObjectURL(new Blob([text], { type: (format === "json" ? "application/json" : "text/plain") + ";charset=utf-8" }));
  const safe = title(c).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "conversa";
  const a = el("a", { href: url, download: `${safe}-${new Date().toISOString().slice(0, 10)}.${format}` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ------------------------------------------------------------------ notícias */
async function loadNews() {
  const items = must(await sb.from("news").select("*").order("created_at", { ascending: false }).limit(50));
  const box = $("newsList"); box.textContent = "";
  for (const n of items) box.append(el("div", { class: "card" },
    el("div", { class: "row" }, el("span", { class: "grow small mention" }, (n.source || "Jornal da Cidade") + " · " + fmtDate(n.created_at) + (new Date(n.created_at) > new Date() ? " (agendada)" : "")),
      el("button", { class: "link", onclick: run(async () => { if (!confirm("Apagar a notícia \"" + n.title + "\"?")) return; must(await sb.from("news").delete().eq("id", n.id)); await loadNews(); }) }, "Apagar")),
    el("strong", {}, n.title), el("div", { class: "muted" }, n.body || "")));
}
async function publish() {
  const t = $("title").value.trim();
  if (!t) throw new Error("Dê um título à notícia.");
  must(await sb.from("news").insert({ title: t, body: $("body").value.trim() }));
  $("title").value = ""; $("body").value = ""; toast("Notícia publicada."); await loadNews();
}

/* ----------------------------------------------------------- sessão e telas */
function showPane(which) {
  for (const id of ["empty", "chat", "news"]) $(id).classList.toggle("hide", id !== which);
}
function closeChat() { S.cid = null; $("app").classList.remove("open"); showPane("empty"); renderList(); }

async function refresh() { await loadBase(); renderList(); }

let reloadTimer;
function subscribe() {
  const soon = () => { clearTimeout(reloadTimer); reloadTimer = setTimeout(run(async () => { await refresh(); if (S.cid) renderChat(); }), 600); };
  S.channel = sb.channel("oz-web")
    .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, p => {
      if (p.eventType === "DELETE") { S.msgs = S.msgs.filter(m => m.id !== p.old.id); if (S.cid) renderChat(); soon(); return; }
      if (!S.convs[p.new.conversation_id]) return soon();
      addMsg(p.new);
      if (p.new.conversation_id === S.cid && !document.hidden) markRead();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "conversation_members" }, soon)
    .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, soon)
    .subscribe();
}
function unsubscribe() { if (S.channel) { sb.removeChannel(S.channel); S.channel = null; } }

async function enterApp() {
  await loadBase();
  if (sb === main) master = !!S.me.is_admin;
  $("login").classList.add("hide"); $("app").classList.remove("hide");
  $("who").textContent = S.me.display_name;
  $("newsTab").classList.toggle("hide", !staff());
  closeChat(); subscribe();
}

/** Conversa privada como NPC: entra na conta dele (só nesta aba, só na memória). null = volta ao Mestre. */
async function changeIdentity(npcId, groupId, dmWith) {
  if (!master) return;
  let next = main;
  if (npcId) {
    const cred = must(await main.rpc("admin_npc_login", { target: npcId }));
    next = make({ persistSession: false, autoRefreshToken: true, storageKey: "oz-npc-" + npcId });
    must(await next.auth.signInWithPassword({ email: cred.phone + "@oculto-zap.app", password: cred.password }));
  }
  unsubscribe();
  if (sb !== main) await sb.auth.signOut({ scope: "local" });
  sb = next; S.speak = {}; S.reply = null; S.cid = null;
  await enterApp();
  if (dmWith) await startDm(dmWith); else if (groupId && S.convs[groupId]) await openChat(groupId);
}

async function login(ev) {
  ev.preventDefault();
  const phone = $("phone").value.replace(/\D/g, ""), password = $("pw").value;
  $("loginMsg").textContent = ""; $("enter").disabled = true;
  try {
    const { error } = await main.auth.signInWithPassword({ email: phone + "@oculto-zap.app", password });
    if (error) throw new Error("Número ou senha incorretos.");
    $("pw").value = "";
    sb = main; await enterApp();
  } catch (e) { $("loginMsg").textContent = e.message; }
  $("enter").disabled = false;
}

async function logout() {
  unsubscribe();
  if (sb !== main) await sb.auth.signOut({ scope: "local" });
  await main.auth.signOut({ scope: "local" });
  location.reload();
}

/* -------------------------------------------------------------------- eventos */
function suggestMentions() {
  const box = $("mentions"), t = $("text"); box.textContent = "";
  const head = t.value.slice(0, t.selectionStart), at = head.lastIndexOf("@");
  const typed = at >= 0 && (at === 0 || /\s/.test(head[at - 1])) ? head.slice(at + 1) : null;
  const list = typed === null || typed.length > 30 || typed.includes("\n") || S.convs[S.cid]?.type !== "group" ? []
    : others(S.cid).filter(id => label(id).toLowerCase().includes(typed.toLowerCase()));
  box.classList.toggle("hide", !list.length);
  for (const id of list) box.append(el("div", { class: "item", onclick: () => {
    const start = t.value.slice(0, at) + "@" + label(id) + " ";
    t.value = start + t.value.slice(head.length); box.classList.add("hide"); t.focus(); t.setSelectionRange(start.length, start.length);
  } }, label(id)));
}

$("loginForm").onsubmit = login;
$("logout").onclick = run(logout);
$("back").onclick = closeChat;
$("newChat").onclick = newChatDialog;
$("newGroup").onclick = newGroupDialog;
$("info").onclick = infoDialog;
$("send").onclick = run(sendText);
$("text").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); run(sendText)(); } };
$("text").oninput = suggestMentions;
$("photo").onclick = () => $("file").click();
$("file").onchange = run(async () => { const f = $("file").files[0]; $("file").value = ""; if (f) await sendPhoto(f); });
$("mic").onclick = run(toggleRecord);
$("search").oninput = () => renderChat(true);
$("replyCancel").onclick = () => { S.reply = null; renderReply(); };
$("expTxt").onclick = run(() => exportChat("txt"));
$("expJson").onclick = run(() => exportChat("json"));
$("publish").onclick = run(publish);
document.querySelectorAll("[data-tab]").forEach(b => b.onclick = run(async () => {
  document.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("on", x === b));
  const news = b.dataset.tab === "news";
  $("chatActions").classList.toggle("hide", news); $("convList").classList.toggle("hide", news);
  $("app").classList.toggle("open", news || !!S.cid);
  showPane(news ? "news" : S.cid ? "chat" : "empty");
  if (news) await loadNews();
}));

/* recarregar a aba mantém a sessão */
run(async () => { const { data } = await main.auth.getSession(); if (data.session) await enterApp(); })();
