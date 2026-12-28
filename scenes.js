/* Cenas individuais com escolhas. O Mestre escreve e libera; o jogador escolhe no chat. */
let runs = new Map();

/* barra de vínculo: cada rank pede pontos nas duas metades, então não dá para subir só pelo app nem só pela história */
const PER_RANK = 6, MAX_RANK = 10;
const rankOf = (app, story) => Math.max(0, Math.min(MAX_RANK, Math.floor(Math.min(app, story) / PER_RANK)));
const rankNote = r => r >= 10 ? "casamento liberado" : r >= 8 ? "intimidade liberada" : r >= 6 ? "namoro liberado" : "";
function bondBar(app, story) {
  const rank = rankOf(app, story);
  const half = (label, v) => { const have = rank >= MAX_RANK ? PER_RANK : Math.max(0, Math.min(PER_RANK, v - rank * PER_RANK));
    return el("div", { class: "half" }, el("span", {}, label + " " + have + "/" + PER_RANK), el("progress", { max: PER_RANK, value: have })); };
  return el("div", { class: "bond" }, el("strong", {}, "Rank " + rank + (rankNote(rank) ? " · " + rankNote(rank) : "")), half("História", story), half("App", app));
}
/* na conversa privada com um NPC, o jogador vê a própria barra */
// o servidor manda só o rank e cada lado em terços (0 a 3): nenhum ponto chega ao jogador
function rankBar(t) {
  const half = (label, v) => el("div", { class: "half" }, el("small", {}, label), el("progress", { max: 3, value: v, "aria-label": label }));
  return el("div", { class: "bond" }, el("strong", {}, "Rank " + t.rank + (rankNote(t.rank) ? " · " + rankNote(t.rank) : "")),
    half("História", t.story), half("App", t.app));
}
async function loadBond(cid) {
  $("bond")?.remove();
  const c = S.convs[cid], other = c && c.type === "dm" ? S.profiles[others(cid)[0]] : null;
  if (!other?.is_npc || S.me.is_npc || master || S.me.is_spectator) return;
  const { data, error } = await sb.rpc("my_rank", { p_npc: other.id });
  if (error || !data?.[0] || S.cid !== cid) return;
  const bar = rankBar(data[0]); bar.id = "bond"; $("bond")?.remove(); $("stage").before(bar);
}

async function loadRuns(cid) {
  run(loadBond)(cid);
  const { data } = await sb.from("scene_runs").select("*").eq("conversation_id", cid).eq("status", "active");
  runs = new Map((data || []).filter(r => r.player_id === S.me.id).map(r => [r.message_id, r]));
}
const sceneSig = m => { const r = runs.get(m.id); return r ? r.id + r.node : ""; };
function sceneDecorate(node, m) {
  const r = runs.get(m.id);
  if (r) (node.querySelector(".bub") || node).append(el("div", { class: "choices" },
    el("button", { type: "button", class: "choice", onclick: run(() => vnPlay(r)) }, "Abrir cena")));
  return node;
}

/* roteiro em texto:  [nome]  fala  > escolha -> destino +2   => continua   !imagem caminho */
function parseScene(src) {
  const nodes = {}; let cur = null, start = null;
  const open = id => { if (nodes[id]) throw new Error("Trecho repetido: " + id); cur = nodes[id] = { text: "", choices: [], next: null, image: null }; start ??= id; };
  for (const line of src.replace(/\r/g, "").split("\n")) {
    const head = /^\s*\[(.+)\]\s*$/.exec(line);
    if (head) { open(head[1].trim()); continue; }
    if (!cur) { if (!line.trim()) continue; open("inicio"); }
    const then = /^\s*=>\s*(.+?)\s*$/.exec(line), img = /^\s*!imagem\s+(\S+)\s*$/i.exec(line);
    if (then) { cur.next = then[1]; continue; }
    if (img) { cur.image = img[1]; continue; }
    if (/^\s*>/.test(line)) {
      let rest = line.replace(/^\s*>\s*/, "").trim(), points = 0;
      const p = /\s+([+-]\d{1,2})$/.exec(rest);
      if (p) { points = Number(p[1]); rest = rest.slice(0, p.index); }
      const c = /^(.*?)\s*(?:->\s*(.+?))?$/.exec(rest);
      if (!c[1]) throw new Error("Há uma escolha sem texto.");
      cur.choices.push({ label: c[1], to: c[2] || null, points });
    } else cur.text += line + "\n";
  }
  if (!start) throw new Error("Escreva o roteiro da cena.");
  for (const [id, n] of Object.entries(nodes)) {
    n.text = n.text.trim();
    if (!n.text && !(n.image && n.next)) throw new Error("O trecho [" + id + "] está sem fala.");
    if (n.choices.length > 4) throw new Error("O trecho [" + id + "] tem mais de 4 escolhas.");
    for (const c of n.choices) if (c.to && !nodes[c.to]) throw new Error("Não existe o trecho [" + c.to + "].");
    if (n.next && !nodes[n.next]) throw new Error("Não existe o trecho [" + n.next + "].");
    if (n.next && n.choices.length) throw new Error("O trecho [" + id + "] tem escolhas e => ao mesmo tempo.");
    for (let k = n.next, seen = new Set([id]); k; k = nodes[k]?.next) { if (seen.has(k)) throw new Error("O => de [" + id + "] dá voltas sem parar."); seen.add(k); }
  }
  return { start, nodes };
}

const players = () => Object.values(S.profiles).filter(p => !p.is_npc && !p.is_spectator && p.id !== masterId).sort((a, b) => a.display_name.localeCompare(b.display_name, "pt-BR"));
const pname = id => S.profiles[id]?.display_name || "?";

/* vínculos: o Mestre vê as barras e dá os pontos da história */
async function bondsDialog() {
  const log = must(await main.from("bond_log").select("*").order("created_at"));
  const sum = (p, n, src) => log.filter(x => x.player_id === p && x.npc_id === n && x.source === src).reduce((a, x) => a + x.points, 0);
  const who = el("select", { "aria-label": "Jogador" }, ...players().map(p => el("option", { value: p.id }, p.display_name)));
  const npc = el("select", { "aria-label": "NPC" }, ...cast().map(p => el("option", { value: p.id }, p.display_name)));
  const note = field("Motivo (opcional)", { maxLength: 100 }), box = el("div", {});
  // edição direta: nível e progresso de cada metade, gravados como ajuste no histórico
  const level = el("select", { "aria-label": "Nível de relacionamento" }, ...Array.from({ length: MAX_RANK + 1 }, (_, i) => el("option", { value: String(i) }, "Rank " + i + (rankNote(i) ? " · " + rankNote(i) : ""))));
  const num = label => el("input", { type: "number", min: 0, max: 60, step: 1, "aria-label": label });
  const hist = num("Progresso em História"), app = num("Progresso no App");
  const draw = () => {
    const a = sum(who.value, npc.value, "app"), h = sum(who.value, npc.value, "story"), r = rankOf(a, h);
    box.replaceChildren(bondBar(a, h));
    level.value = String(r); app.value = Math.max(0, a - r * PER_RANK); hist.value = Math.max(0, h - r * PER_RANK);
  };
  const save = btn("Salvar nível", async () => {
    if (!who.value || !npc.value) return;
    const base = Number(level.value) * PER_RANK, clamp = v => Math.max(0, Math.min(60, Math.round(Number(v) || 0)));
    const rows = [["story", hist], ["app", app]].map(([source, input]) => ({ player_id: who.value, npc_id: npc.value, source,
      points: base + clamp(input.value) - sum(who.value, npc.value, source), note: "Nível definido pelo Mestre", seen: true })).filter(r => r.points);
    if (rows.length) { for (const r of rows) { must(await main.from("bond_log").insert(r)); log.push(r); } }
    draw(); toast("Nível salvo.");
  }, "primary");
  who.onchange = npc.onchange = draw; draw();
  const give = n => btn((n > 0 ? "+" : "") + n, async () => {
    if (!who.value || !npc.value) return;
    const row = { player_id: who.value, npc_id: npc.value, source: "story", points: n, note: note.value.trim() || null, seen: true };
    must(await main.from("bond_log").insert(row)); log.push(row); note.value = ""; draw(); toast("Pontos de história registrados.");
  });
  dialog("Vínculos", [who, npc, box,
    el("h3", {}, "Definir nível"), level, el("div", { class: "row wrap" }, el("label", { class: "half" }, "História", hist), el("label", { class: "half" }, "App", app)), block(save),
    el("h3", {}, "Pontos pela ação na história"), note, block(give(1), give(2), give(3), give(-1))]);
}
async function scenesDialog() {
  const list = must(await main.from("scenes").select("*").order("created_at"));
  const done = must(await main.from("scene_runs").select("*").order("created_at", { ascending: false }).limit(20));
  // agrupadas por NPC, em ordem de rank; o Mestre abre qualquer uma, a qualquer hora
  const row = s => el("div", { class: "scene" }, el("span", { class: "rank" }, s.rank ? "Rank " + s.rank : "Avulsa"), el("span", { class: "grow cut" }, el("strong", {}, s.title)),
    btn("Ver", () => vnPreview(s)), btn("Liberar", () => sceneUnlock(s)), btn("Editar", () => sceneEditor(s)));
  const byNpc = [...new Set(list.map(s => s.npc_id))].sort((a, b) => pname(a).localeCompare(pname(b), "pt-BR"));
  dialog("Cenas", [
    block(btn("Nova cena", () => sceneEditor(), "primary")),
    ...byNpc.flatMap(id => [el("h3", {}, pname(id)), ...list.filter(s => s.npc_id === id).sort((a, b) => (a.rank || 99) - (b.rank || 99)).map(row)]),
    list.length ? null : el("p", { class: "muted" }, "Nenhuma cena criada."),
    done.length ? el("h3", {}, "Escolhas dos jogadores") : null,
    ...done.map(r => el("p", { class: "small" }, el("strong", {}, pname(r.player_id) + " · " + r.title), el("br"),
      (r.history.join(" → ") || "ainda não escolheu") + (r.status === "done" ? " (terminou)" : ""))),
  ]);
}
/* leitura do Mestre: segue as escolhas ou pula para qualquer trecho; nada é enviado */
function scenePreview(s, id = s.script.start) {
  const node = s.script.nodes[id];
  dialog((s.rank ? "Rank " + s.rank + " · " : "") + s.title, [
    el("p", { class: "muted small" }, pname(s.npc_id) + " · só você está vendo"),
    block(...Object.keys(s.script.nodes).map(k => btn(k, () => scenePreview(s, k), k === id ? "primary" : "soft"))),
    node.image ? el("img", { class: "cena-img", src: mediaUrl(node.image), alt: "Imagem do trecho" }) : null,
    el("p", { class: "fala" }, node.text),
    el("div", { class: "choices" }, node.next ? el("button", { type: "button", class: "choice", onclick: run(() => scenePreview(s, node.next)) }, "Continua") : null,
      ...node.choices.map(c => el("button", { type: "button", class: "choice", disabled: !c.to, onclick: run(() => scenePreview(s, c.to)) }, c.label + (c.points ? "  (" + (c.points > 0 ? "+" : "") + c.points + ")" : "") + (c.to ? "" : " (encerra a cena)")))),
  ], [btn("Voltar às cenas", scenesDialog), s.script.start === id ? null : btn("Recomeçar", () => scenePreview(s))].filter(Boolean));
}
function sceneEditor(s) {
  const rank = el("select", { "aria-label": "Rank social" }, el("option", { value: "" }, "Cena avulsa (sem rank)"),
    ...Array.from({ length: 10 }, (_, i) => el("option", { value: String(i + 1), selected: s?.rank === i + 1 }, "Rank " + (i + 1))));
  const title = field("Título da cena", { value: s?.title || "", maxLength: 60 });
  const npc = el("select", { "aria-label": "NPC" }, ...cast().map(p => el("option", { value: p.id, selected: p.id === s?.npc_id }, p.display_name)));
  const src = field("Roteiro", { rows: 12, value: s?.source || "[inicio]\nVocê veio mesmo.\n> Claro que vim -> feliz\n> Só estava passando -> frio\n\n[feliz]\nQue bom.\n\n[frio]\nTá bom, então." });
  const err = el("p", { class: "warn" });
  const file = el("input", { type: "file", accept: "image/png,image/jpeg,image/webp", "aria-label": "Anexar imagem ao trecho onde está o cursor" });
  file.onchange = run(async () => {
    const f = file.files[0]; if (!f) return;
    if (f.size > 8 * 1024 * 1024) { err.textContent = "Imagem maior que 8 MB."; return; }
    err.textContent = "Enviando imagem…";
    const path = masterId + "/cena-" + Date.now() + "." + (f.type.split("/")[1] || "jpg");
    must(await main.storage.from("media").upload(path, f, { contentType: f.type }));
    const at = src.value.indexOf("\n", src.selectionStart), pos = at < 0 ? src.value.length : at;
    src.value = src.value.slice(0, pos) + "\n!imagem " + path + src.value.slice(pos);
    err.textContent = ""; file.value = "";
  });
  dialog(s ? "Editar cena" : "Nova cena", [title, npc, rank, el("p", { class: "muted small" }, "[nome] abre um trecho. Uma linha com > é uma escolha; use -> para dizer qual trecho vem depois e +2 no fim para os pontos. => nome continua sozinho. Para uma imagem, clique no trecho e anexe."), src, file, err], [btn("Salvar", async () => {
    let script;
    try { if (!title.value.trim() || !npc.value) throw new Error("Dê um título e escolha o NPC."); script = parseScene(src.value); }
    catch (e) { err.textContent = e.message; return; }
    const row = { title: title.value.trim(), npc_id: npc.value, rank: rank.value ? Number(rank.value) : null, source: src.value, script };
    must(s ? await main.from("scenes").update(row).eq("id", s.id) : await main.from("scenes").insert(row));
    await scenesDialog();
  }, "primary")]);
}
function sceneUnlock(s) {
  dialog("Liberar: " + s.title, [el("p", { class: "muted" }, "O jogador recebe o aviso no privado com " + pname(s.npc_id) + "."),
    ...players().map(p => el("button", { type: "button", class: "pick", onclick: run(async () => {
      must(await main.rpc("admin_scene_unlock", { p_scene: s.id, p_player: p.id }));
      $("dlg").close(); toast("Cena liberada para " + p.display_name + ".");
    }) }, avatar(p, p.display_name, p.color), el("span", { class: "grow cut" }, p.display_name)))]);
}
