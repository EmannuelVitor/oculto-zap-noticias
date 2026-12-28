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
const SVG = "http://www.w3.org/2000/svg";
function icon(n) {
  const s = document.createElementNS(SVG, "svg"), u = document.createElementNS(SVG, "use");
  s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true"); u.setAttribute("href", "#i-" + n);
  s.append(u); return s;
}
const iconBtn = (n, text, onclick, cls = "icon") => el("button", { type: "button", class: cls, title: text, "aria-label": text, onclick }, icon(n));

let toastTimer;
function toast(t) {
  const box = $("toast"); box.textContent = t;
  // popover: fica por cima até de um diálogo aberto
  if (box.showPopover) { if (box.matches(":popover-open")) box.hidePopover(); box.showPopover(); } else box.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (box.hidePopover) box.hidePopover(); else box.style.display = "none"; }, 4000);
}
function must({ data, error }) { if (error) throw new Error(error.message); return data; }
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message || "Algo deu errado."); } };
const fmtPhone = d => String(d || "").replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
const fmtTime = t => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fmtDate = t => new Date(t).toLocaleDateString("pt-BR");
const fmtSecs = n => Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
/** Quantos dias de calendário atrás (0 = hoje). */
const daysAgo = t => { const d = new Date(t), n = new Date(); return Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5); };
function fmtDay(t) {
  const n = daysAgo(t);
  if (n === 0) return "Hoje"; if (n === 1) return "Ontem";
  const year = new Date(t).getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  const s = new Date(t).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year });
  return s[0].toUpperCase() + s.slice(1);
}
function fmtWhen(t) {
  const n = daysAgo(t);
  return n <= 0 ? fmtTime(t) : n === 1 ? "Ontem" : n < 7 ? new Date(t).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "") : new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}
const hex = c => /^#[0-9a-f]{6}$/i.test(c || "") ? c : "#7c3aed";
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

function avatar(p, fallback, color, group) {
  const letter = () => {
    const c = hex(color), [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    const first = Array.from((fallback || "").trim())[0] || "";
    // número de telefone não rende inicial: usa o ícone de pessoas
    const d = el("span", { class: "av", "aria-hidden": "true" }, group || !/\p{L}/u.test(first) ? icon(group ? "group" : "person") : first.toUpperCase());
    d.style.background = c; d.style.color = r * .299 + g * .587 + b * .114 > 150 ? "#11121b" : "#fff";
    return d;
  };
  if (!p?.avatar_path) return letter();
  const img = el("img", { class: "av", alt: "", src: mediaUrl(p.avatar_path) });
  img.onerror = () => img.replaceWith(letter());
  return img;
}
const personAvatar = id => avatar(S.profiles[id], name(id), S.profiles[id]?.color);
const convAvatar = c => c.type === "group" ? avatar(null, title(c), c.color, true) : personAvatar(others(c.id)[0]);
const KIND_ICON = { image: "photo", audio: "mic", once: "once", roll: "dice" };
function preview(m) {
  if (!m) return "Nenhuma mensagem ainda";
  if (m.deleted) return "Mensagem apagada";
  if (m.kind === "image") return "Foto";
  if (m.kind === "audio") return "Áudio";
  if (m.kind === "once") return "Foto de visualização única";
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
  const box = $("convList"), focused = document.activeElement?.dataset?.cid;
  box.textContent = "";
  const when = c => new Date(S.last[c.id]?.[0]?.created_at || c.created_at).getTime();
  for (const c of Object.values(S.convs).sort((a, b) => when(b) - when(a))) {
    const mine = (S.members[c.id] || []).find(m => m.user_id === S.me.id), last = S.last[c.id]?.[0];
    const unread = (S.last[c.id] || []).filter(m => m.kind !== "system" && m.sender_id !== S.me.id && mine && new Date(m.created_at) > new Date(mine.last_read_at)).length;
    const from = last && !last.deleted && !["system", "roll"].includes(last.kind) ? last.sender_id === S.me.id ? "Você: " : c.type === "group" ? shortName(last.sender_id) + ": " : "" : "";
    if ((X.filter === "unread" && !unread) || (X.filter === "group" && c.type !== "group") || (X.query && !(title(c) + " " + preview(last)).toLowerCase().includes(X.query))) continue;
    const b = el("button", { type: "button", class: "conv" + (unread ? " new" : ""), onclick: run(() => openChat(c.id)) },
      convAvatar(c),
      el("span", { class: "grow" },
        el("span", { class: "line" }, el("span", { class: "grow cut strong" }, title(c)), last ? el("time", {}, fmtWhen(last.created_at)) : null),
        el("span", { class: "line" },
          el("span", { class: "grow prev" }, last && (last.deleted ? icon("ban") : KIND_ICON[last.kind] ? icon(KIND_ICON[last.kind]) : null), el("span", { class: "cut" }, from + preview(last))),
          unread ? el("span", { class: "badge", "aria-label": unread + (unread === 1 ? " não lida" : " não lidas") }, unread > 99 ? "99+" : String(unread)) : null)));
    b.dataset.cid = c.id;
    if (c.id === S.cid && tab === "chats") b.setAttribute("aria-current", "true");
    box.append(b);
    if (focused === c.id) b.focus({ preventScroll: true });
  }
  updateTitle();
  if (!box.children.length) box.append(el("div", { class: "blank" }, icon("chat"), el("strong", {}, X.query || X.filter !== "all" ? "Nada encontrado" : "Nenhuma conversa ainda")));
}
/** Primeiro nome; número de telefone fica inteiro. */
const shortName = id => { const n = name(id); return /^[(\d]/.test(n) ? n : n.split(" ")[0]; };

async function fetchMsgs(cid, limit = 300) {
  return must(await sb.from("messages").select("*").eq("conversation_id", cid).order("created_at", { ascending: false }).limit(limit)).reverse();
}

async function openChat(cid) {
  if (S.cid !== cid) { S.reply = null; toggleSearch(false); $("text").value = ""; fitText(); $("mentions").classList.add("hide"); }
  S.cid = cid;
  const [msgs, views] = [await fetchMsgs(cid), must(await sb.from("message_views").select("*"))];
  await loadRuns(cid);
  if (S.cid !== cid) return;     // trocou de conversa enquanto carregava
  S.msgs = msgs; S.onceViews = views;
  setTab("chats");
  renderChat(true);
  if (matchMedia("(hover: hover)").matches) $("text").focus({ preventScroll: true });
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

/** Áudio com controles próprios; o <audio> fica no DOM para parar sozinho quando a conversa fecha. */
function player(m) {
  const a = el("audio", { preload: "none", src: mediaUrl(m.media_path) }), secs = Number(m.body) || 0;
  const total = () => isFinite(a.duration) && a.duration ? a.duration : secs;
  const time = el("span", { class: "num" }, fmtSecs(secs)), bar = el("input", { type: "range", min: 0, max: 1000, value: 0, "aria-label": "Posição do áudio" });
  const btn = iconBtn("play", "Tocar áudio", run(async () => {
    if (!a.paused) return a.pause();
    document.querySelectorAll("#list audio").forEach(x => x.pause());
    try { await a.play(); } catch (e) { if (e.name !== "AbortError") throw new Error("Não foi possível tocar este áudio."); }
  }), "play");
  const sync = () => {
    const t = total(); bar.value = t ? a.currentTime / t * 1000 : 0; time.textContent = fmtSecs(a.currentTime || t);
    const text = a.paused ? "Tocar áudio" : "Pausar áudio"; btn.replaceChildren(icon(a.paused ? "play" : "pause")); btn.title = text; btn.setAttribute("aria-label", text);
  };
  a.onplay = a.onpause = a.ontimeupdate = sync; a.onended = () => { a.currentTime = 0; sync(); };
  bar.oninput = () => { const t = total(); if (t) a.currentTime = bar.value / 1000 * t; };
  return el("div", { class: "audio" }, btn, bar, time, a);
}

function rollBody(m) {
  const box = el("div", { class: "roll" }, icon("dice")), hit = /^([^]*\] = )(-?\d+)([^]*)$/.exec(m.body || "");
  box.append(hit ? el("div", { class: "text" }, hit[1], el("b", {}, hit[2]), hit[3]) : textWithMentions(m));
  return box;
}

const canDelete = m => m.sender_id === S.me.id || (staff() && S.profiles[m.sender_id]?.is_npc);
const onceOpened = m => S.onceViews.some(v => v.message_id === m.id && (m.sender_id === S.me.id || v.user_id === S.me.id));

function bubble(m, group, first) {
  if (m.kind === "system") return el("div", { class: "sys" }, m.body || "");
  const mine = m.sender_id === S.me.id, pic = m.kind === "image" && !m.deleted;
  const b = el("div", { class: "bub" + (pic ? " pic" : "") });
  if (group && !mine && first) { const who = el("div", { class: "from" }, name(m.sender_id)); who.style.color = `color-mix(in srgb, ${hex(S.profiles[m.sender_id]?.color)} 55%, white)`; b.append(who); }
  if (m.reply_to && !m.deleted) {
    const q = S.msgs.find(x => x.id === m.reply_to);
    b.append(el("button", { type: "button", class: "quote", title: "Ir para a mensagem respondida", onclick: () => jumpTo(m.reply_to) },
      q ? el("b", {}, q.sender_id === S.me.id ? "Você" : name(q.sender_id)) : null, el("span", {}, q ? preview(q).slice(0, 160) : "Mensagem anterior")));
  }
  if (m.deleted) b.append(el("span", { class: "gone" }, icon("ban"), "Mensagem apagada"));
  else if (pic) b.append(el("button", { type: "button", class: "shot", "aria-label": "Ampliar foto", onclick: () => viewImage(mediaUrl(m.media_path)) }, el("img", { alt: "Foto enviada por " + (mine ? "você" : name(m.sender_id)), src: mediaUrl(m.media_path) })));
  else if (m.kind === "audio") b.append(player(m));
  else if (m.kind === "once") {
    const opened = onceOpened(m);
    if (mine) b.append(el("span", { class: "once" }, icon("once"), "Visualização única" + (opened ? " · aberta" : "")));
    else if (opened) b.append(el("span", { class: "gone" }, icon("once"), "Foto já aberta"));
    else b.append(el("button", { type: "button", class: "soft", onclick: run(() => openOnce(m)) }, icon("once"), "Ver foto uma vez"));
  } else if (m.kind === "roll") b.append(rollBody(m));
  else b.append(textWithMentions(m));
  b.append(el("time", { class: "meta", title: new Date(m.created_at).toLocaleString("pt-BR") }, fmtTime(m.created_at)));

  const acts = el("div", { class: "acts" });
  if (!m.deleted) {
    acts.append(iconBtn("reply", "Responder", () => { S.reply = m; renderReply(); $("text").focus(); }));
    if (canDelete(m)) acts.append(iconBtn("trash", "Apagar", run(() => removeMsg(m))));
  } else if (staff()) {
    acts.append(iconBtn("trash", "Remover registro", run(() => purge(m.id))), iconBtn("broom", "Remover todos os registros apagados", run(() => purge(null))));
  }
  const row = el("div", { class: "msg" + (mine ? " mine" : "") + (first ? " first" : ""), id: "m" + m.id, tabIndex: -1 },
    group && !mine ? el("div", { class: "gut" }, first ? personAvatar(m.sender_id) : null) : null, b, acts.children.length ? acts : null);
  acts.querySelectorAll("button").forEach(x => x.tabIndex = -1);
  return row;
}

/** Rola só a lista; scrollIntoView também rolaria a página inteira. */
function jumpTo(id) {
  const row = $("m" + id), box = $("msgs");
  if (!row) return toast("Essa mensagem não está carregada aqui.");
  const r = row.getBoundingClientRect(), v = box.getBoundingClientRect();
  box.scrollTop += r.top - v.top - Math.max(0, (v.height - r.height) / 2);
  lastTop = box.scrollTop; stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80; showToEnd();
  row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
}

let stick = true, fresh = 0;     // colado no fim da conversa / mensagens novas abaixo
function stickToEnd() { if (stick) $("msgs").scrollTop = $("msgs").scrollHeight; showToEnd(); }
function showToEnd() {
  if (stick) fresh = 0;
  $("toEnd").classList.toggle("hide", stick); $("fresh").classList.toggle("hide", !fresh); $("fresh").textContent = fresh;
}

/* As bolhas que não mudaram são reaproveitadas: áudio tocando, foco e rolagem sobrevivem às atualizações. */
let rows = new Map();
function renderChat(toEnd) {
  const c = S.convs[S.cid];
  if (!c) return closeChat();
  const group = c.type === "group", box = $("list");
  $("chatTitle").textContent = title(c);
  $("chatAv").replaceChildren(convAvatar(c));
  const other = group ? null : S.profiles[others(c.id)[0]], phone = other && fmtPhone(other.username);
  $("chatSub").textContent = (c.type !== "group" && online(others(c.id)[0]) ? "online" : "") || (group ? (S.members[c.id] || []).map(m => m.user_id === S.me.id ? "Você" : name(m.user_id)).join(", ") : phone && phone !== title(c) ? (other.is_npc ? "NPC · " : "") + phone : "");
  $("chatSub").classList.toggle("hide", !$("chatSub").textContent);
  $("expTxt").classList.toggle("hide", !master); $("expJson").classList.toggle("hide", !master);

  const q = $("search").value.trim().toLowerCase(), next = new Map(), nodes = [];
  const put = (key, sig, build) => { const old = rows.get(key), node = old?.sig === sig ? old.node : build(); next.set(key, { sig, node }); nodes.push(node); };
  let day = "", prev = null, count = 0;
  for (const m of S.msgs) {
    if (q && (m.deleted || !["text", "roll"].includes(m.kind) || !(m.body || "").toLowerCase().includes(q))) continue;
    count++;
    if (fmtDate(m.created_at) !== day) { day = fmtDate(m.created_at); prev = null; const d = fmtDay(m.created_at); put("dia " + day, d, () => el("div", { class: "day" }, d)); }
    const first = !prev || prev.kind === "system" || prev.sender_id !== m.sender_id || new Date(m.created_at) - new Date(prev.created_at) > 5 * 60000;
    const p = S.profiles[m.sender_id], r = m.reply_to && S.msgs.find(x => x.id === m.reply_to);
    const sig = JSON.stringify([c.id, S.me.id, staff(), m, first, name(m.sender_id), p?.color, p?.avatar_path, p?.is_npc, r && [name(r.sender_id), preview(r)], (m.mentions || []).map(label), m.kind === "once" && onceOpened(m), sceneSig(m)]);
    put(m.id, sig, () => sceneDecorate(bubble(m, group, first), m));
    prev = m;
  }
  if (!count) put("vazio", q, () => el("div", { class: "blank" }, icon(q ? "search" : "chat"), el("strong", {}, q ? "Nada encontrado" : "Nenhuma mensagem ainda"), el("p", {}, q ? "Tente outra palavra." : "Escreva a primeira mensagem desta conversa.")));
  rows = next;
  const keep = new Set(nodes);
  for (const n of [...box.childNodes]) if (!keep.has(n)) n.remove();
  nodes.forEach((n, i) => { if (box.childNodes[i] !== n) box.insertBefore(n, box.childNodes[i] || null); });
  if (!box.querySelector('.msg[tabindex="0"]')) { const l = box.querySelectorAll(".msg"); if (l.length) l[l.length - 1].tabIndex = 0; }
  $("found").textContent = q ? count + (count === 1 ? " resultado" : " resultados") : "";
  if (toEnd) stick = true;
  stickToEnd(); renderSpeaker(c); renderReply();
}

function renderReply() {
  $("replying").classList.toggle("hide", !S.reply);
  $("replyWho").textContent = S.reply ? "Respondendo " + (S.reply.sender_id === S.me.id ? "a você" : name(S.reply.sender_id)) : "";
  $("replyText").textContent = S.reply ? preview(S.reply).slice(0, 160) : "";
}

let speakerSig = "";
function renderSpeaker(c) {
  const bar = $("chips");
  $("speaker").classList.toggle("hide", !staff());
  if (!staff()) return;
  const group = c.type === "group", other = group ? null : others(c.id)[0];
  const current = speaker() || S.me.id;
  const npcs = Object.values(S.profiles).filter(p => p.is_npc && p.id !== S.me.id && p.id !== other).sort((a, b) => a.display_name.localeCompare(b.display_name));
  const sig = JSON.stringify([c.id, current, S.me.id, master, npcs.map(p => [p.id, p.display_name, p.color, p.avatar_path])]);
  if (sig === speakerSig) return;
  const same = speakerSig && JSON.parse(speakerSig)[0] === c.id, left = same ? bar.scrollLeft : 0, hadFocus = bar.contains(document.activeElement);
  speakerSig = sig; bar.textContent = "";
  const chip = (p, text, on, fn) => bar.append(el("button", { type: "button", class: "chip", title: text, "aria-pressed": String(on), onclick: run(fn) }, avatar(p, p.display_name, p.color), el("span", { class: "cut" }, text)));
  chip(S.me, S.me.is_npc ? S.me.display_name : "Eu", current === S.me.id, () => { delete S.speak[c.id]; renderChat(); });
  if (master && sb !== main) chip({ display_name: "Mestre", color: "#c0a5ff" }, "Mestre", false, () => changeIdentity(null, group ? c.id : null, other));
  npcs.forEach(p => chip(p, p.display_name, current === p.id, () => {
    if (group) { S.speak[c.id] = p.id; renderChat(); return; }
    if (!master) throw new Error("Entre com a conta do Mestre para trocar de NPC no privado.");
    return changeIdentity(p.id, null, other);
  }));
  const on = bar.querySelector("[aria-pressed=true]"), x = on.offsetLeft - bar.offsetLeft;
  bar.scrollLeft = x < left || x + on.offsetWidth > left + bar.clientWidth ? x - 40 : left;
  if (hadFocus) on.focus({ preventScroll: true });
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
    const i = S.msgs.findIndex(x => x.id === m.id), mine = m.sender_id === S.me.id || m.sender_id === speaker();
    if (i >= 0) S.msgs[i] = m; else { S.msgs.push(m); if (!stick && !mine) fresh++; }
    renderChat(i < 0 && mine);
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
  $("text").value = ""; fitText(); $("mentions").classList.add("hide");
  try { await post(rolled ? "roll" : "text", rolled || t, null, mentions); }
  catch (e) { $("text").value = t; fitText(); throw e; }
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

/** Só o Mestre: manda um arquivo MP3 como se fosse mensagem de voz. */
async function sendMp3(file) {
  if (!master || !S.cid) return;
  if (!/\.mp3$/i.test(file.name) && file.type !== "audio/mpeg") throw new Error("Escolha um arquivo MP3.");
  if (file.size > 10 * 1024 * 1024) throw new Error("O MP3 passa de 10 MB.");
  const cid = S.cid, url = URL.createObjectURL(file);
  const secs = await new Promise(done => {
    const a = new Audio();
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(NaN);
    a.src = url;
  });
  URL.revokeObjectURL(url);
  if (!Number.isFinite(secs)) throw new Error("Não consegui ler esse MP3.");
  toast("Enviando áudio…");
  const path = await upload("media", new Blob([file], { type: "audio/mpeg" }), "mp3");
  if (S.cid !== cid) return toast("Áudio descartado: você trocou de conversa.");
  await post("audio", String(Math.max(1, Math.round(secs))), path);
}

let recorder = null, recBusy = false, recTimer;
function showRecording(on) {
  $("composer").classList.toggle("hide", on); $("recording").classList.toggle("hide", !on);
  clearInterval(recTimer);
}
async function startRecord() {
  if (recorder || recBusy) return;
  recBusy = true;
  try {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { throw new Error("Não foi possível usar o microfone. Confira a permissão do navegador."); }
    const type = MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "audio/webm";
    const chunks = [], started = Date.now(), cid = S.cid;
    recorder = new MediaRecorder(stream, { mimeType: type });
    recorder.ondataavailable = e => chunks.push(e.data);
    recorder.onstop = run(async () => {
      const discard = recorder.discard;
      stream.getTracks().forEach(t => t.stop()); recorder = null; showRecording(false);
      if (discard) return;
      const secs = Math.round((Date.now() - started) / 1000);
      if (secs < 1) return toast("Áudio muito curto");
      if (S.cid !== cid) return toast("Áudio descartado: você trocou de conversa.");
      toast("Enviando áudio…");
      await post("audio", String(secs), await upload("media", new Blob(chunks, { type }), type === "audio/mp4" ? "m4a" : "webm"));
    });
    recorder.start(); showRecording(true);
    const tick = () => $("recTime").textContent = fmtSecs((Date.now() - started) / 1000);
    tick(); recTimer = setInterval(tick, 500); $("recSend").focus();
  } finally { recBusy = false; }
}
function stopRecord(discard) { if (recorder && recorder.state !== "inactive") { recorder.discard = discard; recorder.stop(); } }

async function openOnce(m) {
  const path = must(await sb.rpc("open_once", { mid: m.id }));
  S.onceViews.push({ message_id: m.id, user_id: S.me.id });
  const url = URL.createObjectURL(must(await sb.storage.from("once").download(path)));
  renderChat();
  viewImage(url, () => URL.revokeObjectURL(url));
}

async function removeMsg(m) {
  if (!await ask("Apagar esta mensagem para todos?", "Apagar")) return;
  must(await sb.from("messages").update({ deleted: true }).eq("id", m.id));
  addMsg({ ...m, deleted: true, body: null, media_path: null });
}

async function purge(id) {
  if (!id && !await ask("Remover de vez todos os registros apagados desta conversa?", "Remover")) return;
  let q = sb.from("messages").delete().eq("conversation_id", S.cid).eq("deleted", true);
  if (id) q = q.eq("id", id);
  must(await q);
  S.msgs = S.msgs.filter(m => !(m.deleted && (!id || m.id === id)));
  renderChat();
}

/* ------------------------------------------------------------------ diálogos */
function dialog(titleText, kids, foot) {
  const d = $("dlg"); d.textContent = ""; d.onclose = null; d.className = "";
  d.append(el("div", { class: "dhead" }, el("h2", { class: "grow", id: "dlgTitle", tabIndex: -1 }, titleText), iconBtn("x", "Fechar", () => d.close())),
    el("div", { class: "dbody" }, ...kids.filter(Boolean)));
  if (foot) d.append(el("div", { class: "dfoot" }, ...foot));
  if (!d.open) d.showModal();
  $("dlgTitle").focus();
}
/** Confirmação com a cara do site; resolve true só no botão de ação. */
function ask(text, action) {
  const d = $("ask"); $("askText").textContent = text; $("askYes").textContent = action;
  return new Promise(done => {
    $("askYes").onclick = () => { done(true); d.close(); };
    $("askNo").onclick = () => { done(false); d.close(); };
    d.onclose = () => { if (!d.open) done(false); };     // Esc
    d.showModal(); $("askNo").focus();
  });
}
function viewImage(src, onClose) {
  const d = $("dlg");
  dialog("Foto", [el("img", { src, alt: "Foto ampliada" })]); d.classList.add("media");
  if (onClose) d.onclose = () => { if (d.open) return; d.onclose = null; d.textContent = ""; onClose(); };
}
const people = () => Object.values(S.profiles).filter(p => p.id !== S.me.id && !p.is_spectator && (!p.is_npc || staff())).sort((a, b) => name(a.id).localeCompare(name(b.id)));
/** kind: "button" abre algo, "label" marca uma caixa, "div" só mostra. */
const personRow = (kind, p, props, ...right) => el(kind, { class: "person", ...props }, personAvatar(p.id),
  el("span", { class: "grow" }, el("span", { class: "cut" }, name(p.id)), el("span", { class: "cut muted small" }, fmtPhone(p.username))), staff() && p.is_npc ? el("span", { class: "tag" }, "NPC") : null, ...right);
/** Campo que filtra as linhas pelo nome ou número. */
function filterRows(input, list, nodes) {
  input.oninput = () => {
    const t = input.value.trim().toLowerCase(), digits = t.replace(/\D/g, "");
    list.forEach((p, i) => nodes[i].classList.toggle("hide", !(name(p.id).toLowerCase().includes(t) || (digits && p.username.includes(digits)))));
  };
}

async function startDm(id) {
  const cid = must(await sb.rpc("get_or_create_dm", { other: id }));
  await refresh(); $("dlg").close(); await openChat(cid);
}
function newChatDialog() {
  const list = people(), nodes = list.map(p => personRow("button", p, { type: "button", onclick: run(() => startDm(p.id)) }));
  const num = el("input", { type: "text", placeholder: "Nome ou número", "aria-label": "Nome ou número do contato", autocomplete: "off" });
  const open = run(async () => {
    const u = num.value.replace(/\D/g, "");
    const p = Object.values(S.profiles).find(x => x.username === u);
    if (!p || p.id === S.me.id) throw new Error("Número não encontrado.");
    await startDm(p.id);
  });
  filterRows(num, list, nodes);
  num.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); open(); } };
  dialog("Nova conversa", [el("div", { class: "row" }, num, el("button", { type: "button", class: "primary", onclick: open }, "Abrir número")), ...nodes]);
  num.focus();
}
function picker(list) {
  const items = list.map(p => { const box = el("input", { type: "checkbox", value: p.id }); return { box, row: personRow("label", p, {}, box) }; });
  const nodes = items.map(r => r.row), find = el("input", { type: "text", placeholder: "Filtrar pessoas", "aria-label": "Filtrar pessoas", autocomplete: "off" });
  filterRows(find, list, nodes);
  return { rows: list.length > 7 ? [el("div", { class: "row" }, find), ...nodes] : nodes, ids: () => items.filter(r => r.box.checked).map(r => r.box.value) };
}
function newGroupDialog() {
  const nm = el("input", { type: "text", placeholder: "Nome do grupo", "aria-label": "Nome do grupo", maxLength: 60, autocomplete: "off" });
  const pick = picker(people());
  dialog("Novo grupo", [el("div", { class: "row" }, nm), el("h3", {}, "Participantes"), ...pick.rows], [el("button", { type: "button", class: "primary", onclick: run(async () => {
    if (!nm.value.trim()) throw new Error("Dê um nome ao grupo.");
    const cid = must(await sb.rpc("create_group", { gname: nm.value.trim(), member_ids: pick.ids() }));
    await refresh(); $("dlg").close(); await openChat(cid);
  }) }, "Criar grupo")]);
  nm.focus();
}
function infoDialog() {
  const c = S.convs[S.cid];
  if (c.type !== "group") {
    const p = S.profiles[others(c.id)[0]];
    return dialog("Contato", [p ? el("div", { class: "profile" }, personAvatar(p.id), el("strong", {}, name(p.id)), name(p.id) !== fmtPhone(p.username) ? el("span", { class: "muted" }, fmtPhone(p.username)) : null, staff() && p.is_npc ? el("span", { class: "tag" }, "NPC") : null, p.bio ? el("p", {}, p.bio) : null) : null]);
  }
  const members = S.members[c.id] || [];
  const admin = members.some(m => m.user_id === S.me.id && m.role === "admin");
  const inside = new Set(members.map(m => m.user_id));
  const pick = picker(people().filter(p => !inside.has(p.id)));
  const after = async () => { await refresh(); if (S.convs[c.id]) { renderChat(); infoDialog(); } else { $("dlg").close(); closeChat(); } };
  const rename = field("Nome do grupo", { value: c.name || "", maxLength: 60 });
  dialog("Dados do grupo", [
    admin ? block(rename, btn("Salvar nome", async () => { if (!rename.value.trim()) return; must(await sb.from("conversations").update({ name: rename.value.trim() }).eq("id", c.id)); await after(); })) : null,
    el("div", { class: "profile" }, convAvatar(c), el("strong", {}, title(c)), el("span", { class: "muted small" }, members.length + (members.length === 1 ? " participante" : " participantes"))),
    ...members.filter(m => S.profiles[m.user_id]).map(m => { const p = S.profiles[m.user_id]; return personRow("div", p, {},
      m.role === "admin" ? el("span", { class: "tag" }, "Admin") : null,
      admin && m.role !== "admin" && p.id !== S.me.id ? btn("Tornar admin", async () => { must(await sb.rpc("make_admin", { cid: c.id, uid: p.id })); await after(); }) : null,
      admin && p.id !== S.me.id ? iconBtn("x", "Remover " + name(p.id) + " do grupo", run(async () => { if (!await ask("Remover " + name(p.id) + " do grupo?", "Remover")) return; must(await sb.rpc("remove_member", { cid: c.id, uid: p.id })); await after(); })) : null); }),
    ...(admin && pick.rows.length ? [el("h3", {}, "Adicionar pessoas"), ...pick.rows] : []),
  ], [
    el("button", { type: "button", class: "soft warn", onclick: run(async () => { if (!await ask("Sair deste grupo?", "Sair")) return; must(await sb.rpc("leave_group", { cid: c.id })); await after(); }) }, icon("logout"), "Sair do grupo"),
    admin && pick.rows.length ? el("button", { type: "button", class: "primary", onclick: run(async () => { if (!pick.ids().length) return toast("Marque quem você quer adicionar."); must(await sb.rpc("add_members", { cid: c.id, ids: pick.ids() })); await after(); }) }, "Adicionar") : null,
  ].filter(Boolean));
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

/* ----------------------------------------------------------- sessão e telas */
let tab = "chats";
/** Mostra a seção certa e mantém botões, lista e tela estreita de acordo. */
function setTab(t) {
  tab = t;
  document.querySelectorAll("[data-tab]").forEach(b => { if (b.dataset.tab === t) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  const pane = t === "news" ? "news" : t === "stories" ? "stories" : S.cid ? "chat" : "empty";
  for (const id of ["empty", "chat", "news", "stories"]) $(id).classList.toggle("hide", id !== pane);
  $("app").classList.toggle("open", pane !== "empty");
}
function closeChat() { S.cid = null; $("list").textContent = ""; rows = new Map(); setTab(tab); renderList(); }

async function refresh() { await loadBase(); renderList(); }

let reloadTimer;
function subscribe() {
  const soon = () => { clearTimeout(reloadTimer); reloadTimer = setTimeout(run(async () => { await refresh(); if (S.cid) renderChat(); }), 600); };
  S.channel = sb.channel("oz-web")
    .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, p => {
      if (p.eventType === "DELETE") { S.msgs = S.msgs.filter(m => m.id !== p.old.id); if (S.cid) renderChat(); soon(); return; }
      if (!S.convs[p.new.conversation_id]) return soon();
      addMsg(p.new);
      if (p.eventType === "INSERT" && p.new.conversation_id === S.cid) run(async () => { await loadRuns(S.cid); if (S.cid) renderChat(); })();
      if (p.eventType === "INSERT") notify(p.new);
      if (p.new.conversation_id === S.cid && !document.hidden) markRead();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "conversation_members" }, soon)
    .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, soon)
    .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, () => run(loadStories)())
    .on("postgres_changes", { event: "*", schema: "public", table: "story_views" }, () => run(loadStories)())
    .subscribe();
}
function unsubscribe() { if (S.channel) { sb.removeChannel(S.channel); S.channel = null; } }

async function enterApp() {
  await loadBase();
  if (sb === main) { master = !!S.me.is_admin; masterId = S.me.id; }
  $("login").classList.add("hide"); $("app").classList.remove("hide");
  $("who").textContent = S.me.display_name;
  $("whoSub").textContent = S.me.is_npc ? "NPC · " + fmtPhone(S.me.username) : S.me.is_admin ? "Mestre" : fmtPhone(S.me.username);
  $("meAv").replaceChildren(avatar(S.me, S.me.display_name, S.me.color));
  $("tabs").classList.remove("hide");
  document.body.classList.toggle("spectator", !!S.me.is_spectator);
  watchNotices();
  $("mp3").classList.toggle("hide", !master);
  $("asMaster").classList.toggle("hide", !(master && sb !== main));
  tab = "chats"; closeChat(); renderRail(); subscribe(); onEnter();
}

/* Contas de NPC já abertas nesta aba (só na memória) e a última conversa de cada personagem. */
const npcClients = new Map(), lastOpen = new Map();
let masterId = null, switching = false;

async function npcClient(npcId) {
  const cached = npcClients.get(npcId);
  if (cached && (await cached.auth.getSession()).data.session) return cached;
  const cred = must(await main.rpc("admin_npc_login", { target: npcId }));
  const c = make({ persistSession: false, autoRefreshToken: true, storageKey: "oz-npc-" + npcId });
  must(await c.auth.signInWithPassword({ email: cred.phone + "@oculto-zap.app", password: cred.password }));
  npcClients.set(npcId, c);
  return c;
}

/** Entra na conta de um NPC (null = volta ao Mestre) e reabre a conversa certa. */
async function changeIdentity(npcId, groupId, dmWith) {
  if (!master || switching) return;
  switching = true; $("rail").setAttribute("aria-busy", "true");
  try {
    const next = npcId ? await npcClient(npcId) : main;
    if (S.cid) lastOpen.set(S.me.id, S.cid);
    unsubscribe();
    sb = next; S.speak = {}; S.reply = null; S.cid = null;
    await enterApp();
    const back = lastOpen.get(S.me.id);
    if (dmWith) await startDm(dmWith);
    else if (groupId && S.convs[groupId]) await openChat(groupId);
    else if (back && S.convs[back] && matchMedia("(min-width:761px)").matches) await openChat(back);
  } finally { switching = false; $("rail").removeAttribute("aria-busy"); }
}

/* ---------------------------------------------------- barra de personagens */
const cast = () => Object.values(S.profiles).filter(p => p.is_npc).sort((a, b) => a.display_name.localeCompare(b.display_name, "pt-BR"));
/** Troca de personagem mantendo o grupo aberto, se ele também participar. */
function goTo(id) {
  if ($("dlg").open) $("dlg").close();
  const target = id || masterId;
  if (!master || target === S.me.id) return;
  const c = S.convs[S.cid];
  return changeIdentity(id, c && c.type === "group" ? c.id : null, null);
}
function renderRail() {
  const rail = $("rail"), top = rail.querySelector(".cast")?.scrollTop || 0;
  rail.classList.toggle("hide", !master); $("app").classList.toggle("railed", master);
  rail.textContent = "";
  if (!master) return;
  const item = (p, text, key, id) => el("button", { type: "button", class: "who", title: text + (key === null ? "" : "  (Alt+" + key + ")"), "aria-label": text, "aria-current": String((id || masterId) === S.me.id), onclick: run(() => goTo(id)) },
    avatar(p, p.display_name, p.color), el("span", { class: "cut" }, text));
  const boss = S.profiles[masterId] || { display_name: "Mestre", color: "#c0a5ff" };
  const list = el("div", { class: "cast" }, ...cast().map((p, i) => item(p, p.display_name, i < 9 ? i + 1 : null, p.id)));
  const total = notices.reduce((n, x) => n + x.unread, 0) + gains.length;
  const bell = el("button", { type: "button", class: "who bell", title: "Avisos (mensagens não lidas)", "aria-label": "Avisos: " + total + " não lidas", onclick: run(showNotices) },
    icon("bell"), el("span", {}, "Avisos"), total ? el("b", { class: "count" }, total > 99 ? "99+" : String(total)) : null);
  const scenes = el("button", { type: "button", class: "who bell", title: "Cenas roteirizadas", onclick: run(scenesDialog) }, icon("news"), el("span", {}, "Cenas"));
  const bonds = el("button", { type: "button", class: "who bell", title: "Vínculos e pontos de história", onclick: run(bondsDialog) }, icon("swap"), el("span", {}, "Vínculos"));
  const tarot = el("button", { type: "button", class: "who bell", title: "Sorte dos personagens", onclick: run(luckDialog) }, icon("swap"), el("span", {}, "Tarot"));
  rail.append(bell, scenes, bonds, tarot, item(boss, "Mestre", 0, null), el("hr"), list,
    el("button", { type: "button", class: "who find", title: "Procurar personagem (Ctrl+K)", onclick: run(findCharacter) }, icon("swap"), el("span", {}, "Ctrl+K")));
  list.scrollTop = top;
  list.querySelector("[aria-current=true]")?.scrollIntoViewIfNeeded?.(false);
}
/* avisos: não lidas do Mestre e de todos os NPCs (o servidor só responde ao Mestre) */
let notices = [], gains = [], noticeTimer;
async function loadNotices() {
  if (!master) return;
  const { data, error } = await main.rpc("admin_unread");
  if (error) return;
  const got = await main.from("bond_log").select("*").eq("seen", false).order("created_at", { ascending: false });
  const fresh = got.data || [];
  const changed = JSON.stringify(data) !== JSON.stringify(notices) || JSON.stringify(fresh) !== JSON.stringify(gains);
  notices = data || []; gains = fresh;
  if (changed) renderRail();
}
function watchNotices() {
  clearInterval(noticeTimer);
  if (!master) { notices = []; return; }
  noticeTimer = setInterval(() => { if (!document.hidden) loadNotices(); }, 15000);
  loadNotices();
}
async function openNotice(n) {
  $("dlg").close();
  const id = n.character_id === masterId ? null : n.character_id;
  if (n.character_id === S.me.id) { setTab("chats"); await openChat(n.conversation_id); }
  else await changeIdentity(id, n.conversation_id, null);
  setTab("chats");
  setTimeout(loadNotices, 1500);
}
async function showNotices() {
  await loadNotices();
  const rows = notices.map(n => {
    const who = S.profiles[n.character_id], from = S.profiles[n.last_sender];
    const where = n.conv_type === "group" ? n.conv_name || "Grupo" : S.profiles[n.peer_id]?.display_name || "Conversa privada";
    const text = n.last_body || (n.last_kind === "audio" ? "Áudio" : "Foto");
    return el("button", { type: "button", class: "pick", onclick: run(() => openNotice(n)) },
      avatar(who, who?.display_name || "?", who?.color),
      el("span", { class: "grow" },
        el("span", { class: "cut strong" }, where + " · para " + (n.character_id === masterId ? "Mestre" : who?.display_name || "?")),
        el("span", { class: "cut muted small" }, (from?.display_name || "?") + ": " + text)),
      el("span", { class: "muted small" }, fmtTime(n.last_at)), el("b", { class: "count" }, String(n.unread)));
  });
  const points = gains.map(g => el("div", { class: "scene" }, el("span", { class: "grow" },
    el("span", { class: "cut strong" }, (S.profiles[g.player_id]?.display_name || "?") + " · " + (g.points > 0 ? "+" : "") + g.points + " com " + (S.profiles[g.npc_id]?.display_name || "?")),
    el("span", { class: "muted small" }, g.note || "")), el("span", { class: "muted small" }, fmtTime(g.created_at))));
  if (points.length) rows.push(el("h3", {}, "Pontos ganhos"), ...points, btn("Marcar pontos como vistos", async () => {
    for (const g of gains) must(await main.from("bond_log").update({ seen: true }).eq("id", g.id));
    await loadNotices(); await showNotices();
  }));
  dialog("Avisos", rows.length ? rows : [el("p", { class: "muted" }, "Nenhuma mensagem nova.")]);
}
function findCharacter() {
  if (!master) return;
  const q = el("input", { type: "text", placeholder: "Nome ou número do personagem", "aria-label": "Procurar personagem" });
  const box = el("div", {});
  const fold = t => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  let found = [];
  const draw = () => {
    const boss = S.profiles[masterId];
    found = [{ p: boss, id: null, name: "Mestre" }, ...cast().map(p => ({ p, id: p.id, name: p.display_name }))]
      .filter(x => x.p && fold(x.name + " " + x.p.username).includes(fold(q.value.trim())));
    box.replaceChildren(...found.map(x => el("button", { type: "button", class: "pick", onclick: run(() => goTo(x.id)) },
      avatar(x.p, x.name, x.p.color), el("span", { class: "grow cut" }, x.name), el("span", { class: "muted small" }, fmtPhone(x.p.username)))));
    if (!found.length) box.append(el("p", { class: "muted" }, "Nenhum personagem com esse nome."));
  };
  q.oninput = draw;
  q.onkeydown = e => { if (e.key === "Enter" && found.length) { e.preventDefault(); run(goTo)(found[0].id); } };
  draw();
  dialog("Ir para personagem", [q, box]);
  q.focus();
}
document.addEventListener("keydown", e => {
  if (!master || $("app").classList.contains("hide")) return;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); if (!$("dlg").open) run(findCharacter)(); return; }
  const n = e.altKey && !e.ctrlKey && !e.metaKey && /^(?:Digit|Numpad)(\d)$/.exec(e.code);
  if (!n || $("dlg").open) return;
  const i = Number(n[1]), p = cast()[i - 1];
  if (i && !p) return;
  e.preventDefault(); run(goTo)(i ? p.id : null);
});

async function login(ev) {
  ev.preventDefault();
  const phone = $("phone").value.replace(/\D/g, ""), password = $("pw").value;
  $("loginMsg").textContent = ""; $("enter").disabled = true; $("enter").textContent = "Entrando…";
  try {
    const { error } = await main.auth.signInWithPassword({ email: phone + "@oculto-zap.app", password });
    if (error) throw new Error("Número ou senha incorretos.");
    $("pw").value = "";
    sb = main; await enterApp();
  } catch (e) { $("loginMsg").textContent = e.message; }
  $("enter").disabled = false; $("enter").textContent = "Entrar";
}

async function logout() {
  unsubscribe();
  for (const c of npcClients.values()) await c.auth.signOut({ scope: "local" });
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
  list.forEach((id, i) => box.append(el("button", { type: "button", class: "pick", role: "option", tabIndex: -1, "aria-selected": String(i === 0), onclick: () => {
    const start = t.value.slice(0, at) + "@" + label(id) + " ";
    t.value = start + t.value.slice(head.length); box.classList.add("hide"); fitText(); t.focus(); t.setSelectionRange(start.length, start.length);
  } }, personAvatar(id), el("span", { class: "grow" }, el("span", { class: "cut" }, label(id)), name(id) !== label(id) ? el("span", { class: "cut muted small" }, name(id)) : null))));
}
/** Setas, Enter, Tab e Esc na lista de marcação. Devolve true se tratou a tecla. */
function mentionKey(e) {
  const box = $("mentions"), all = [...box.children];
  if (box.classList.contains("hide") || !all.length) return false;
  let i = all.findIndex(x => x.getAttribute("aria-selected") === "true");
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    all[i].setAttribute("aria-selected", "false"); i = (i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length;
    const o = all[i]; o.setAttribute("aria-selected", "true");
    box.scrollTop = Math.min(o.offsetTop - 6, Math.max(box.scrollTop, o.offsetTop + o.offsetHeight + 6 - box.clientHeight));
  } else if ((e.key === "Enter" && !e.shiftKey) || (e.key === "Tab" && !e.shiftKey)) all[i].click();
  else if (e.key === "Escape") box.classList.add("hide");
  else return false;
  e.preventDefault(); return true;
}
/** Altura do campo acompanha o texto; sem texto o botão redondo é o microfone. */
function fitText() {
  const t = $("text"), full = !!t.value.trim();
  t.style.height = "";
  if (t.value) { t.style.height = t.scrollHeight + "px"; t.style.overflowY = t.scrollHeight > t.clientHeight + 1 ? "auto" : ""; }
  $("send").classList.toggle("hide", !full); $("mic").classList.toggle("hide", full);
}
function toggleSearch(on) {
  $("searchBar").classList.toggle("hide", !on); $("searchBtn").setAttribute("aria-expanded", String(on));
  if (on) return $("search").focus();
  if ($("search").value) { $("search").value = ""; if (S.cid) renderChat(true); }
}
function toggleMenu(on) {
  $("menu").classList.toggle("hide", !on); $("more").setAttribute("aria-expanded", String(on));
  if (on) $("menuInfo").focus();
}

$("loginForm").onsubmit = login;
$("pwShow").onclick = () => {
  const show = $("pw").type === "password"; $("pw").type = show ? "text" : "password";
  $("pwShow").setAttribute("aria-pressed", String(show)); $("pwShow").setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
};
$("logout").onclick = run(logout);
$("asMaster").onclick = run(() => changeIdentity(null, null, null));
$("back").onclick = closeChat;
$("newChat").onclick = newChatDialog;
$("newGroup").onclick = newGroupDialog;
$("info").onclick = infoDialog;

$("more").onclick = () => toggleMenu($("menu").classList.contains("hide"));
$("menuInfo").onclick = () => { toggleMenu(false); infoDialog(); };
$("expTxt").onclick = () => { toggleMenu(false); run(exportChat)("txt"); };
$("expJson").onclick = () => { toggleMenu(false); run(exportChat)("json"); };
$("menu").onkeydown = e => {
  const all = [...$("menu").querySelectorAll("button:not(.hide)")], i = all.indexOf(document.activeElement);
  if (e.key === "ArrowDown") all[(i + 1) % all.length].focus();
  else if (e.key === "ArrowUp") all[(i + all.length - 1) % all.length].focus();
  else if (e.key === "Escape") { toggleMenu(false); $("more").focus(); }
  else { if (e.key === "Tab") toggleMenu(false); return; }
  e.preventDefault();
};
document.addEventListener("pointerdown", e => { if (!e.target.closest(".menuwrap")) toggleMenu(false); if (!e.target.closest("#mentions, #text")) $("mentions").classList.add("hide"); });

$("searchBtn").onclick = () => toggleSearch($("searchBar").classList.contains("hide"));
$("searchClose").onclick = () => { toggleSearch(false); $("searchBtn").focus(); };
$("search").oninput = () => renderChat(true);
$("search").onkeydown = e => { if (e.key === "Escape") { e.preventDefault(); $("searchClose").click(); } };

$("send").onmousedown = e => e.preventDefault();     // não tira o foco do texto (nem fecha o teclado do celular)
$("send").onclick = run(sendText);
$("text").onkeydown = e => {
  if (e.isComposing || mentionKey(e)) return;
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); run(sendText)(); }
  else if (e.key === "Escape" && S.reply) { S.reply = null; renderReply(); }
};
$("text").oninput = () => { fitText(); suggestMentions(); };
$("photo").onclick = () => $("file").click();
$("once").onchange = () => { if ($("once").checked) toast("A próxima foto será de visualização única."); };
$("file").onchange = run(async () => { const f = $("file").files[0]; $("file").value = ""; if (f) await sendPhoto(f); });
$("mic").onclick = run(startRecord);
$("mp3").onclick = () => $("mp3File").click();
$("mp3File").onchange = run(async () => { const f = $("mp3File").files[0]; $("mp3File").value = ""; if (f) await sendMp3(f); });
$("recSend").onclick = () => stopRecord(false);
$("recCancel").onclick = () => stopRecord(true);
$("replyCancel").onclick = () => { S.reply = null; renderReply(); $("text").focus(); };
$("chips").onwheel = e => { if (!e.deltaX && $("chips").scrollWidth > $("chips").clientWidth) { e.preventDefault(); $("chips").scrollLeft += e.deltaY; } };

/* Só descola do fim quando alguém sobe a lista; conteúdo que cresce (foto carregando) não conta. */
let lastTop = 0;
$("msgs").onscroll = () => {
  const b = $("msgs");
  if (b.scrollHeight - b.scrollTop - b.clientHeight < 80) stick = true; else if (b.scrollTop < lastTop) stick = false;
  lastTop = b.scrollTop; showToEnd();
};
const sizes = new ResizeObserver(stickToEnd); sizes.observe($("msgs")); sizes.observe($("list"));
$("toEnd").onclick = () => { stick = true; stickToEnd(); };
/* Teclado: uma parada de Tab na lista, setas andam entre as mensagens, Tab entra nas ações da mensagem. */
$("list").addEventListener("focusin", e => {
  const row = e.target.closest(".msg"); if (!row) return;
  $("list").querySelectorAll('.msg[tabindex="0"]').forEach(r => { if (r !== row) { r.tabIndex = -1; r.querySelectorAll(".acts button").forEach(b => b.tabIndex = -1); } });
  row.tabIndex = 0; row.querySelectorAll(".acts button").forEach(b => b.tabIndex = 0);
});
$("list").addEventListener("keydown", e => {
  if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.target.matches("input")) return;
  const all = [...$("list").querySelectorAll(".msg")], to = all[all.indexOf(e.target.closest(".msg")) + (e.key === "ArrowUp" ? -1 : 1)];
  e.preventDefault(); if (!to) return;
  to.focus({ preventScroll: true });
  const b = $("msgs"), r = to.getBoundingClientRect(), v = b.getBoundingClientRect();
  if (r.top < v.top + 8) b.scrollTop -= v.top + 8 - r.top; else if (r.bottom > v.bottom - 8) b.scrollTop += r.bottom - v.bottom + 8;
});
/* Toque: tocar na bolha mostra as ações dela. */
$("list").addEventListener("click", e => {
  const row = e.target.closest(".msg"), was = row?.classList.contains("open");
  if (e.target.closest(".bub button, .bub input")) return;
  $("list").querySelectorAll(".msg.open").forEach(r => r.classList.remove("open"));
  if (row && !was && matchMedia("(hover: none)").matches) row.classList.add("open");
});

$("newsBack").onclick = () => setTab("chats");
document.querySelectorAll("[data-tab]").forEach(b => b.onclick = run(async () => { setTab(b.dataset.tab); renderList(); if (tab === "news") await loadCity(); else if (tab === "stories") await loadStories(); else if (S.cid) renderChat(true); }));
$("dlg").onclick = e => { if (e.target === $("dlg")) $("dlg").close(); };

/* Celular: quando o teclado abre, a tela inteira cabe na parte visível (exceto com zoom de pinça). */
if (window.visualViewport) {
  const fit = () => {
    const v = window.visualViewport, on = v.scale < 1.05 && window.innerHeight - v.height > 1;
    document.documentElement.style.setProperty("--vh", on ? v.height + "px" : "100%");
    document.documentElement.style.setProperty("--vt", on ? v.offsetTop + "px" : "0px");
  };
  visualViewport.addEventListener("resize", fit); visualViewport.addEventListener("scroll", fit); fit();
}

