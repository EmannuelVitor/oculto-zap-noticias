"use strict";
/* Funções que existiam só no celular: contatos, perfil, painel do Mestre, Cidade, stories e avisos. */

const PALETTE = ["#7c3aed", "#db2777", "#0891b2", "#16a34a", "#ea580c", "#ca8a04", "#4f46e5", "#475569"];
const STORY_BGS = ["#7c3aed", "#db2777", "#0891b2", "#16a34a", "#ea580c", "#1e293b", "#9f1239", "#065f46"];
const X = { stories: [], views: [], city: "news", filter: "all", query: "", beat: null };

const btn = (text, onclick, cls = "soft") => el("button", { type: "button", class: cls, onclick: run(onclick) }, text);
const field = (ph, props = {}) => el(props.rows ? "textarea" : "input", { placeholder: ph, "aria-label": ph, autocomplete: "off", ...props });
const block = (...kids) => el("div", { class: "row wrap" }, ...kids);
const online = id => { const t = S.profiles[id]?.last_seen; return !!t && Date.now() - new Date(t).getTime() < 150000; };
async function reloadProfiles() { await refresh(); $("meAv").replaceChildren(avatar(S.me, S.me.display_name, S.me.color)); $("who").textContent = S.me.display_name; renderRail(); }
function swatches(list, current, pick) {
  const box = el("div", { class: "swatches" });
  list.forEach(c => { const b = el("button", { type: "button", class: "swatch", "aria-label": "Cor " + c, "aria-pressed": String(c === current), onclick: () => {
    box.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); pick(c); } }); b.style.background = c; box.append(b); });
  return box;
}
async function shrink(file, max = 1600) {
  const img = await createImageBitmap(file), k = Math.min(1, max / Math.max(img.width, img.height));
  const cv = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise(r => cv.toBlob(r, "image/jpeg", 0.82));
}
function chooseImage(then) {
  const i = el("input", { type: "file", accept: "image/*" });
  i.onchange = run(async () => { if (i.files[0]) await then(i.files[0]); });
  i.click();
}

/* ------------------------------------------------------------------ contatos */
async function contactsDialog() {
  const mine = must(await sb.from("contacts").select("*").eq("owner", S.me.id));
  const saved = new Set(mine.map(c => c.contact));
  const again = async () => { await refresh(); await contactsDialog(); };
  const num = field("Número do contato");
  const add = async id => { must(await sb.from("contacts").upsert({ owner: S.me.id, contact: id })); toast("Contato adicionado."); await again(); };
  const byNumber = async () => {
    const u = num.value.replace(/\D/g, ""); if (!u) return;
    const p = must(await sb.from("profiles").select("*").eq("username", u))[0];
    if (!p) throw new Error("Número não encontrado. Confira com o jogador.");
    if (p.id === S.me.id) throw new Error("Esse é você.");
    S.profiles[p.id] = p; await add(p.id);
  };
  const who = p => el("span", { class: "grow" }, el("span", { class: "cut" }, name(p.id) + (online(p.id) ? " · online" : "")), el("span", { class: "cut muted small" }, fmtPhone(p.username) + (p.bio ? " · " + p.bio : "")));
  const row = (p, ...right) => el("div", { class: "person" }, avatar(p, name(p.id), p.color), who(p), ...right);
  const list = mine.map(c => [c, S.profiles[c.contact]]).filter(x => x[1]).sort((a, b) => name(a[1].id).localeCompare(name(b[1].id)));
  const rest = people().filter(p => !saved.has(p.id));
  dialog("Contatos", [
    block(num, btn("Adicionar", byNumber, "primary")),
    el("h3", {}, "Meus contatos (" + list.length + ")"),
    ...list.map(([c, p]) => row(p,
      btn("Conversar", () => startDm(p.id)),
      btn("Apelido", () => {
        const nick = field("Apelido (vazio = nome original)", { value: c.nickname || "", maxLength: 30 });
        dialog("Apelido para " + p.display_name, [block(nick)], [btn("Salvar", async () => { must(await sb.from("contacts").update({ nickname: nick.value.trim() || null }).eq("owner", S.me.id).eq("contact", p.id)); await again(); }, "primary")]);
        nick.focus();
      }),
      iconBtn("trash", "Remover " + name(p.id) + " dos contatos", run(async () => { if (!await ask("Remover " + name(p.id) + " dos contatos?", "Remover")) return; must(await sb.from("contacts").delete().eq("owner", S.me.id).eq("contact", p.id)); await again(); })))),
    rest.length ? el("h3", {}, "Outros") : null,
    ...rest.map(p => row(p, btn("Conversar", () => startDm(p.id)), btn("Adicionar", () => add(p.id)))),
  ]);
}

/* -------------------------------------------------------------------- perfil */
/** Recorte quadrado: arraste para posicionar, barra para aproximar. */
async function cropDialog(file) {
  const img = await createImageBitmap(file), N = 320;
  const cv = el("canvas", { width: N, height: N, class: "crop" }), g = cv.getContext("2d");
  const zoom = el("input", { type: "range", min: "1", max: "4", step: "0.01", value: "1", "aria-label": "Zoom" });
  let x = 0, y = 0, drag = null;
  const draw = () => {
    const k = (N / Math.min(img.width, img.height)) * Number(zoom.value), w = img.width * k, h = img.height * k;
    x = Math.min(0, Math.max(N - w, x)); y = Math.min(0, Math.max(N - h, y));
    g.drawImage(img, x, y, w, h);
  };
  { const k = N / Math.min(img.width, img.height); x = (N - img.width * k) / 2; y = (N - img.height * k) / 2; }
  let last = 1;
  zoom.oninput = () => { const f = Number(zoom.value) / last; last = Number(zoom.value); x = N / 2 - (N / 2 - x) * f; y = N / 2 - (N / 2 - y) * f; draw(); };
  cv.onpointerdown = e => { drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => { if (!drag) return; const r = N / cv.getBoundingClientRect().width; x += (e.clientX - drag[0]) * r; y += (e.clientY - drag[1]) * r; drag = [e.clientX, e.clientY]; draw(); };
  cv.onpointerup = () => { drag = null; };
  draw();
  dialog("Recortar foto", [cv, block(zoom)], [btn("Usar foto", async () => {
    const out = el("canvas", { width: 512, height: 512 }); out.getContext("2d").drawImage(cv, 0, 0, 512, 512);
    const blob = await new Promise(r => out.toBlob(r, "image/jpeg", 0.85));
    const path = await upload("media", blob, "jpg");
    must(await sb.from("profiles").update({ avatar_path: path }).eq("id", S.me.id));
    await reloadProfiles(); profileDialog();
  }, "primary")]);
}
function profileDialog() {
  const me = S.me;
  if (me.is_spectator) return dialog("Modo espectador", [el("p", {}, "Você acompanha os grupos e a Cidade, sem enviar nada.")]);
  let color = me.color;
  const nm = field("Nome de exibição", { value: me.display_name, maxLength: 30 }), bio = field("Recado", { value: me.bio || "", maxLength: 80 });
  const notif = !("Notification" in window) ? null : Notification.permission === "granted" ? el("p", { class: "muted small" }, "Avisos no computador ativados (com o site aberto).")
    : btn("Ativar avisos no computador", async () => { if (await Notification.requestPermission() !== "granted") throw new Error("O navegador não permitiu os avisos."); profileDialog(); });
  dialog("Meu perfil", [
    el("div", { class: "profile" }, avatar(me, me.display_name, me.color), el("span", { class: "muted" }, fmtPhone(me.username)), btn("Trocar foto", () => chooseImage(cropDialog))),
    block(nm), block(bio), swatches(PALETTE, color, c => { color = c; }),
    notif,
    master ? block(btn("Criar NPC", newNpcDialog), btn("Painel do mestre", adminDialog)) : null,
  ], [btn("Salvar perfil", async () => {
    must(await sb.from("profiles").update({ display_name: nm.value.trim() || me.username, bio: bio.value.trim(), color }).eq("id", me.id));
    await reloadProfiles(); $("dlg").close(); toast("Perfil salvo.");
  }, "primary")]);
}

/* ----------------------------------------------------------- painel do mestre */
/* Tudo aqui usa sempre a sessão do Mestre, mesmo quando ele está num NPC. */
function newNpcDialog() {
  const nm = field("Nome (opcional)", { maxLength: 30 }), num = field("Número desconhecido (vazio = aleatório)", { inputMode: "numeric" });
  dialog("Criar NPC", [el("p", { class: "muted small" }, "Um NPC é uma conta só sua. Para os jogadores ele aparece como um número desconhecido."), block(nm), block(num)], [btn("Criar", async () => {
    const d = num.value.replace(/\D/g, ""), dname = nm.value.trim();
    if (num.value.trim() && (d.length < 8 || d.length > 15)) throw new Error("O número precisa ter de 8 a 15 dígitos.");
    must(!d && dname ? await main.rpc("admin_create_npc", { dname }) : await main.rpc("admin_create_npc_numero", { dname, phone: d }));
    await reloadProfiles(); $("dlg").close(); toast("NPC criado.");
  }, "primary")]);
  nm.focus();
}
function adminDialog(result = "") {
  if (!master) return;
  const qty = field("Quantidade (1 a 20)", { inputMode: "numeric", value: "1", maxLength: 2 }), num = field("Número (vazio = aleatório)"), nm = field("Nome (opcional)", { maxLength: 30 }), pw = field("Senha (vazio = aleatória)", { maxLength: 40 });
  const out = el("pre", { class: "result" + (result ? "" : " hide") }, result);
  const create = btn("Criar contas", async () => {
    const n = Math.min(20, Math.max(1, parseInt(qty.value, 10) || 1)), lines = [];
    create.disabled = true;
    try {
      for (let i = 0; i < n; i++) {
        const r = must(await main.rpc("admin_create_user", { phone: n === 1 ? num.value : "", pw: n === 1 ? pw.value : "", dname: nm.value }));
        lines.push(fmtPhone(r.phone) + "  senha: " + r.password);
        out.textContent = lines.join("\n"); out.classList.remove("hide");
      }
    } finally { create.disabled = false; await reloadProfiles(); }
  }, "primary");
  const users = Object.values(S.profiles).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  dialog("Painel do mestre", [
    el("h3", {}, "Espectador"), el("p", { class: "muted small" }, "Lê todos os grupos e a Cidade. Não envia nada e não vê conversas privadas."),
    block(btn("Criar conta de espectador", async () => {
      const r = must(await main.rpc("admin_create_spectator", { dname: "Espectador" }));
      await reloadProfiles(); adminDialog("Espectador: " + fmtPhone(r.phone) + "  senha: " + r.password);
    })),
    el("h3", {}, "Criar contas"), block(qty, num), block(nm, pw), block(create),
    el("p", { class: "muted small" }, "Anote as senhas na hora: elas não aparecem de novo."), out,
    el("h3", {}, "Perfis (" + users.length + ")"),
    ...users.map(u => el("div", { class: "person" }, avatar(u, u.display_name, u.color),
      el("span", { class: "grow" }, el("span", { class: "cut" }, u.display_name), el("span", { class: "cut muted small" }, fmtPhone(u.username) + (u.is_admin ? " · Mestre" : u.is_npc ? " · NPC" : u.is_spectator ? " · Espectador" : ""))),
      u.is_admin ? null : btn("Senha", () => {
        const np = field("Nova senha (vazio = aleatória)", { maxLength: 40 });
        dialog("Nova senha para " + u.display_name, [block(np)], [btn("Definir", async () => { const r = must(await main.rpc("admin_set_password", { target: u.id, pw: np.value })); adminDialog(fmtPhone(u.username) + "  nova senha: " + r); }, "primary")]);
        np.focus();
      }),
      u.is_admin || u.id === S.me.id ? null : iconBtn("trash", "Apagar o perfil de " + u.display_name, run(async () => {
        if (!await ask("Apagar o perfil de " + u.display_name + "? Isso não pode ser desfeito.", "Apagar")) return;
        must(await main.rpc("admin_delete_user", { target: u.id }));
        delete S.profiles[u.id]; npcClients.delete(u.id); await reloadProfiles(); adminDialog();
      })))),
  ]);
}

/* -------------------------------------------------------------------- cidade */
const fmtWhenFull = t => new Date(t).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const gameMonth = t => { const m = new Date(t).toLocaleDateString("pt-BR", { month: "long" }); return m[0].toUpperCase() + m.slice(1) + " de 2016"; };
const removeBtn = (table, id, what) => iconBtn("trash", "Apagar", run(async () => { if (!await ask("Apagar " + what + "?", "Apagar")) return; must(await sb.from(table).delete().eq("id", id)); await loadCity(); }));
const empty = text => el("div", { class: "blank" }, icon("news"), el("strong", {}, text));

async function loadCity() {
  const sub = X.city, box = $("newsList");
  document.querySelectorAll("[data-city]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.city === sub)));
  $("newsForm").classList.toggle("hide", !(sub === "news" && staff()));
  $("cityAdd").classList.toggle("hide", !(sub !== "news" && staff()));
  $("cityAdd").textContent = sub === "events" ? "Criar evento" : "Nova missão";
  let nodes = [];
  if (sub === "news") {
    const items = must(await sb.from("news").select("*").order("created_at", { ascending: false }).limit(50));
    nodes = items.map(n => el("article", { class: "card story" },
      el("div", { class: "row" }, el("span", { class: "grow small" }, (n.source || "Jornal da Cidade") + " · " + gameMonth(n.created_at) + (new Date(n.created_at) > new Date() ? " · agendada para " + fmtWhenFull(n.created_at) : "")),
        staff() ? btn("Enviar", () => shareNews(n)) : null, staff() ? removeBtn("news", n.id, "a notícia \"" + n.title + "\"") : null),
      el("h4", {}, n.title),
      /^https:\/\//.test(n.image_url || "") ? el("img", { src: n.image_url, alt: "", loading: "lazy", referrerPolicy: "no-referrer" }) : null,
      n.body ? el("p", {}, n.body) : null));
    if (!items.length) nodes = [empty("Nenhuma notícia publicada")];
  } else if (sub === "events") {
    const [items, follows] = [must(await sb.from("events").select("*").order("starts_at")), must(await sb.from("event_follows").select("*"))];
    const mine = new Set(follows.map(f => f.event_id)), old = e => new Date(e.starts_at) < Date.now() - 3 * 3600e3;
    const card = e => el("article", { class: "card story" + (old(e) ? " dim" : "") },
      el("div", { class: "row" }, el("span", { class: "grow small" }, fmtWhenFull(e.starts_at)), staff() ? removeBtn("events", e.id, "o evento \"" + e.title + "\"") : null),
      el("h4", {}, e.title), e.description ? el("p", {}, e.description) : null,
      S.me.is_spectator ? null : mine.has(e.id) ? btn("Remover do meu calendário", async () => { must(await sb.from("event_follows").delete().eq("event_id", e.id)); await loadCity(); })
        : old(e) ? null : btn("Adicionar ao meu calendário", async () => { must(await sb.from("event_follows").insert({ event_id: e.id })); await loadCity(); }));
    const group = (t, l) => l.length ? [el("h3", {}, t), ...l.map(card)] : [];
    nodes = [...group("Meu calendário", items.filter(e => mine.has(e.id))), ...group("Eventos disponíveis", items.filter(e => !mine.has(e.id) && !old(e))), ...group("Passados", items.filter(e => !mine.has(e.id) && old(e)).reverse())];
    if (!nodes.length) nodes = [empty("Nenhum evento publicado")];
  } else {
    const items = must(await sb.from("quests").select("*").order("created_at", { ascending: false }));
    const label = { ativa: "Ativa", concluida: "Concluída", falhou: "Falhou" };
    const set = (id, status) => async () => { must(await sb.from("quests").update({ status }).eq("id", id)); await loadCity(); };
    nodes = items.sort((a, b) => (a.status !== "ativa") - (b.status !== "ativa")).map(q => el("article", { class: "card story" + (q.status !== "ativa" ? " dim" : "") },
      el("div", { class: "row" }, el("span", { class: "grow small" }, label[q.status] || q.status), staff() ? removeBtn("quests", q.id, "a missão \"" + q.title + "\"") : null),
      el("h4", {}, q.title), q.description ? el("p", {}, q.description) : null, q.reward ? el("p", { class: "reward" }, "Recompensa: " + q.reward) : null,
      staff() ? block(...(q.status === "ativa" ? [btn("Concluir", set(q.id, "concluida")), btn("Falhou", set(q.id, "falhou"))] : [btn("Reativar", set(q.id, "ativa"))])) : null));
    if (!nodes.length) nodes = [empty("Nenhuma missão")];
  }
  if (X.city === sub) box.replaceChildren(...nodes);
}
function cityAddDialog() {
  const quest = X.city === "quests";
  const t = field("Título", { maxLength: 120 }), d = field("Descrição", { rows: 4, maxLength: 2000 });
  const extra = quest ? field("Recompensa (opcional)", { maxLength: 200 }) : field("Data e hora", { type: "datetime-local" });
  dialog(quest ? "Nova missão" : "Criar evento", [block(t), block(d), block(extra)], [btn("Publicar", async () => {
    if (!t.value.trim()) throw new Error("Dê um título.");
    if (!quest && !extra.value) throw new Error("Escolha a data e a hora.");
    must(await sb.from(quest ? "quests" : "events").insert(quest ? { title: t.value.trim(), description: d.value.trim(), reward: extra.value.trim() }
      : { title: t.value.trim(), description: d.value.trim(), starts_at: new Date(extra.value).toISOString() }));
    $("dlg").close(); await loadCity();
  }, "primary")]);
  t.focus();
}
async function publishNews() {
  const t = $("title").value.trim(), image = $("image").value.trim(), when = $("when").value;
  if (!t) throw new Error("Dê um título à notícia.");
  if (image && !image.startsWith("https://")) throw new Error("O link da imagem precisa começar com https://");
  const row = { title: t, body: $("body").value.trim() };
  if ($("source").value.trim()) row.source = $("source").value.trim();
  if (image) row.image_url = image;
  if (when) row.created_at = new Date(when).toISOString();
  $("publish").disabled = true;
  try { must(await sb.from("news").insert(row)); } finally { $("publish").disabled = false; }
  $("newsForm").reset(); toast(when && new Date(when) > new Date() ? "Notícia agendada." : "Notícia publicada."); await loadCity();
}
function shareNews(n) {
  const convs = Object.values(S.convs).sort((a, b) => title(a).localeCompare(title(b)));
  const withDm = new Set(convs.filter(c => c.type === "dm").map(c => others(c.id)[0]));
  const rest = people().filter(p => !p.is_npc && !withDm.has(p.id));
  const item = (kind, id, text) => { const box = el("input", { type: "checkbox" }); return { kind, id, box, row: el("label", { class: "person" }, el("span", { class: "grow cut" }, text), box) }; };
  const items = [...convs.map(c => item("conv", c.id, title(c) + (c.type === "group" ? " (grupo)" : ""))), ...rest.map(p => item("user", p.id, name(p.id)))];
  dialog("Enviar notícia", [el("p", { class: "muted small" }, n.title), ...items.map(i => i.row)], [btn("Enviar", async () => {
    const chosen = items.filter(i => i.box.checked); if (!chosen.length) return toast("Marque para quem enviar.");
    const body = (n.source || "Jornal da Cidade") + "\n" + n.title + (n.body ? "\n\n" + n.body : ""), ids = [];
    for (const i of chosen) ids.push(i.kind === "conv" ? i.id : must(await sb.rpc("get_or_create_dm", { other: i.id })));
    for (const cid of new Set(ids)) must(await sb.from("messages").insert({ conversation_id: cid, kind: "text", body }));
    await refresh(); $("dlg").close(); toast("Notícia compartilhada.");
  }, "primary")]);
}

/* ------------------------------------------------------------------- stories */
const seen = s => s.user_id === S.me.id || X.views.some(v => v.story_id === s.id && v.viewer_id === S.me.id);
async function loadStories() {
  const since = new Date(Date.now() - 864e5).toISOString();
  X.stories = must(await sb.from("stories").select("*").gt("created_at", since).order("created_at"));
  X.views = must(await sb.from("story_views").select("*"));
  renderStories();
}
function renderStories() {
  const of = id => X.stories.filter(s => s.user_id === id);
  const row = (id, text) => {
    const l = of(id), p = S.profiles[id], fresh = l.some(s => !seen(s));
    const b = el("button", { type: "button", class: "person", onclick: run(() => l.length ? viewStory(id) : newStory()) }, avatar(p, name(id), p?.color),
      el("span", { class: "grow" }, el("span", { class: "cut strong" }, text), el("span", { class: "cut muted small" }, l.length ? fmtWhen(l[l.length - 1].created_at) + " · " + l.length + " story(s)" : "Clique para adicionar")));
    if (l.length) b.classList.add(fresh ? "ring" : "ring-seen");
    return b;
  };
  const users = [...new Set(X.stories.map(s => s.user_id))].filter(id => id !== S.me.id && S.profiles[id]).sort((a, b) => of(a).every(seen) - of(b).every(seen));
  $("storyList").replaceChildren(row(S.me.id, "Meu story"), el("h3", {}, "Atualizações recentes"),
    ...(users.length ? users.map(id => row(id, name(id))) : [el("p", { class: "muted" }, "Você só vê stories de quem está na sua lista de contatos. Eles somem em 24 horas.")]));
  const pending = X.stories.some(s => !seen(s));
  document.querySelector('[data-tab="stories"]').classList.toggle("dot", pending);
}
function viewStory(uid, index) {
  const list = X.stories.filter(s => s.user_id === uid);
  if (!list.length) return $("dlg").close();
  let i = index ?? Math.max(0, list.findIndex(s => !seen(s)));
  let timer;
  const show = () => {
    clearTimeout(timer);
    const s = list[i], own = uid === S.me.id;
    if (!seen(s)) { X.views.push({ story_id: s.id, viewer_id: S.me.id }); sb.from("story_views").insert({ story_id: s.id, viewer_id: S.me.id }).then(() => renderStories()); }
    const stage = el("div", { class: "stage" });
    if (s.kind === "image" && s.media_path) stage.append(el("img", { src: mediaUrl(s.media_path), alt: "" }), s.body ? el("p", { class: "caption" }, s.body) : "");
    else { stage.style.background = hex(s.bg); stage.append(el("p", { class: "big" }, s.body || "")); }
    const viewers = X.views.filter(v => v.story_id === s.id && v.viewer_id !== uid);
    dialog((own ? "Seu story" : name(uid)) + " · " + (i + 1) + "/" + list.length, [stage, own ? el("p", { class: "muted small" }, viewers.length ? "Visto por " + viewers.map(v => name(v.viewer_id)).join(", ") : "Ninguém viu ainda.") : null], [
      btn("Anterior", () => { if (i > 0) { i--; show(); } }), btn("Próximo", () => next()),
      own ? btn("Apagar", async () => { clearTimeout(timer); if (!await ask("Apagar este story?", "Apagar")) return show(); must(await sb.from("stories").delete().eq("id", s.id)); $("dlg").close(); await loadStories(); }, "soft warn") : null,
    ].filter(Boolean));
    $("dlg").onclose = () => { if (!$("dlg").open) { clearTimeout(timer); renderStories(); } };
    timer = setTimeout(next, 6000);
  };
  const next = () => { if (i < list.length - 1) { i++; show(); } else $("dlg").close(); };
  show();
}
function newStory() {
  let bg = STORY_BGS[0], photo = null;
  const text = field("Escreva algo", { rows: 4, maxLength: 280 }), caption = field("Legenda (opcional)", { maxLength: 120 });
  const chosen = el("p", { class: "muted small" }, "Sem foto: o story será de texto.");
  dialog("Novo story", [block(text), swatches(STORY_BGS, bg, c => { bg = c; }),
    block(btn("Escolher foto", () => chooseImage(async f => { photo = await shrink(f); chosen.textContent = "Foto escolhida: " + f.name; }))), chosen, block(caption),
    el("p", { class: "muted small" }, "Some em 24 horas e só aparece para quem tem você nos contatos.")], [btn("Publicar", async () => {
    if (photo) { const path = await upload("media", photo, "jpg"); must(await sb.from("stories").insert({ kind: "image", media_path: path, body: caption.value.trim() || null })); }
    else { if (!text.value.trim()) throw new Error("Escreva algo ou escolha uma foto."); must(await sb.from("stories").insert({ kind: "text", body: text.value.trim(), bg })); }
    $("dlg").close(); toast("Story publicado."); await loadStories();
  }, "primary")]);
  text.focus();
}

/* --------------------------------------------------------- avisos e presença */
function updateTitle() {
  const n = document.querySelectorAll("#convList .badge").length;
  document.title = (n ? "(" + n + ") " : "") + "Oculto-zap";
}
function notify(m) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (m.kind === "system" || m.sender_id === S.me.id || (!document.hidden && m.conversation_id === S.cid)) return;
  const c = S.convs[m.conversation_id]; if (!c) return;
  const n = new Notification(title(c), { body: (c.type === "group" ? name(m.sender_id) + ": " : "") + (preview(m) || "Nova mensagem"), tag: m.conversation_id });
  n.onclick = () => { window.focus(); run(openChat)(m.conversation_id); n.close(); };
}
async function beat() {
  if (!S.me) return;
  if (!S.me.is_spectator) await sb.from("profiles").update({ last_seen: new Date().toISOString() }).eq("id", S.me.id);
  const fresh = (await sb.from("profiles").select("*")).data;
  if (fresh) { fresh.forEach(p => { S.profiles[p.id] = p; }); if (S.cid) renderChat(); }
}
/** Chamado a cada entrada (inclusive ao trocar de personagem). */
function onEnter() {
  X.stories = []; X.views = [];
  clearInterval(X.beat); X.beat = setInterval(run(beat), 60000); run(beat)();
  run(loadStories)();
}

/* -------------------------------------------------------------- entrar/criar */
function signupDialog() {
  const num = field("Número de celular", { inputMode: "numeric" }), nm = field("Nome de exibição", { maxLength: 30 }), pw = field("Senha", { type: "password", maxLength: 60, autocomplete: "new-password" }), inv = field("Código de convite", { maxLength: 60 });
  dialog("Criar conta", [block(num), block(nm), block(pw), block(inv)], [btn("Criar conta", async () => {
    const u = num.value.replace(/\D/g, "");
    if (u.length < 8 || u.length > 15) throw new Error("Digite um número com 8 a 15 dígitos.");
    const { data, error } = await main.auth.signUp({ email: u + "@oculto-zap.app", password: pw.value, options: { data: { username: u, display_name: nm.value.trim(), invite: inv.value.trim() } } });
    if (error) throw new Error(/database/i.test(error.message) ? "Convite inválido, número já cadastrado ou limite de contas atingido." : error.message);
    if (!data.session) throw new Error("A conta foi criada, mas não consegui entrar.");
    $("dlg").close(); sb = main; await enterApp();
  }, "primary")]);
  num.focus();
}

$("signup").onclick = signupDialog;
$("meBtn").onclick = run(profileDialog);
$("contactsBtn").onclick = run(contactsDialog);
$("cityAdd").onclick = cityAddDialog;
$("storyAdd").onclick = newStory;
$("storyBack").onclick = () => setTab("chats");
$("newsForm").onsubmit = e => { e.preventDefault(); run(publishNews)(); };
document.querySelectorAll("[data-city]").forEach(b => b.onclick = run(async () => { X.city = b.dataset.city; await loadCity(); }));
document.querySelectorAll("[data-filter]").forEach(b => b.onclick = () => { X.filter = b.dataset.filter; document.querySelectorAll("[data-filter]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); renderList(); });
$("convSearch").oninput = () => { X.query = $("convSearch").value.trim().toLowerCase(); renderList(); };

/* recarregar a aba mantém a sessão */
run(async () => {
  try { const { data } = await main.auth.getSession(); if (data.session) await enterApp(); }
  finally { if ($("app").classList.contains("hide")) $("login").classList.remove("hide"); }
})();
