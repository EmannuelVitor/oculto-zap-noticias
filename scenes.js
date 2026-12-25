/* Cenas individuais com escolhas. O Mestre escreve e libera; o jogador escolhe no chat. */
let runs = new Map();

async function loadRuns(cid) {
  const { data } = await sb.from("scene_runs").select("*").eq("conversation_id", cid).eq("status", "active");
  runs = new Map((data || []).filter(r => r.player_id === S.me.id).map(r => [r.message_id, r]));
}
const sceneSig = m => { const r = runs.get(m.id); return r ? r.id + r.node : ""; };
function sceneDecorate(node, m) {
  const r = runs.get(m.id);
  if (r) (node.querySelector(".bub") || node).append(el("div", { class: "choices" }, ...r.options.map((label, i) =>
    el("button", { type: "button", class: "choice", onclick: run(async e => {
      const all = e.target.parentNode.querySelectorAll("button"); all.forEach(b => b.disabled = true);
      try { must(await sb.rpc("scene_choose", { p_run: r.id, p_choice: i })); await openChat(S.cid); }
      finally { all.forEach(b => b.disabled = false); }
    }) }, label))));
  return node;
}

/* roteiro em texto:  [nome]  fala  > escolha -> destino */
function parseScene(src) {
  const nodes = {}; let cur = null, start = null;
  const open = id => { if (nodes[id]) throw new Error("Trecho repetido: " + id); cur = nodes[id] = { text: "", choices: [] }; start ??= id; };
  for (const line of src.replace(/\r/g, "").split("\n")) {
    const head = /^\s*\[(.+)\]\s*$/.exec(line);
    if (head) { open(head[1].trim()); continue; }
    if (!cur) { if (!line.trim()) continue; open("inicio"); }
    const c = /^\s*>\s*(.*?)\s*(?:->\s*(.+?))?\s*$/.exec(line);
    if (c) { if (!c[1]) throw new Error("Há uma escolha sem texto."); cur.choices.push({ label: c[1], to: c[2] || null }); }
    else cur.text += line + "\n";
  }
  if (!start) throw new Error("Escreva o roteiro da cena.");
  for (const [id, n] of Object.entries(nodes)) {
    n.text = n.text.trim();
    if (!n.text) throw new Error("O trecho [" + id + "] está sem fala.");
    if (n.choices.length > 4) throw new Error("O trecho [" + id + "] tem mais de 4 escolhas.");
    for (const c of n.choices) if (c.to && !nodes[c.to]) throw new Error("Não existe o trecho [" + c.to + "].");
  }
  return { start, nodes };
}

const players = () => Object.values(S.profiles).filter(p => !p.is_npc && !p.is_spectator && p.id !== masterId).sort((a, b) => a.display_name.localeCompare(b.display_name, "pt-BR"));
const pname = id => S.profiles[id]?.display_name || "?";

async function scenesDialog() {
  const list = must(await main.from("scenes").select("*").order("created_at"));
  const done = must(await main.from("scene_runs").select("*").order("created_at", { ascending: false }).limit(20));
  // agrupadas por NPC, em ordem de rank; o Mestre abre qualquer uma, a qualquer hora
  const row = s => el("div", { class: "scene" }, el("span", { class: "rank" }, s.rank ? "Rank " + s.rank : "Avulsa"), el("span", { class: "grow cut" }, el("strong", {}, s.title)),
    btn("Ver", () => scenePreview(s)), btn("Liberar", () => sceneUnlock(s)), btn("Editar", () => sceneEditor(s)));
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
    el("p", { class: "fala" }, node.text),
    el("div", { class: "choices" }, ...node.choices.map(c => el("button", { type: "button", class: "choice", disabled: !c.to, onclick: run(() => scenePreview(s, c.to)) }, c.label + (c.to ? "" : " (encerra a cena)")))),
  ], [btn("Voltar às cenas", scenesDialog), s.script.start === id ? null : btn("Recomeçar", () => scenePreview(s))].filter(Boolean));
}
function sceneEditor(s) {
  const rank = el("select", { "aria-label": "Rank social" }, el("option", { value: "" }, "Cena avulsa (sem rank)"),
    ...Array.from({ length: 10 }, (_, i) => el("option", { value: String(i + 1), selected: s?.rank === i + 1 }, "Rank " + (i + 1))));
  const title = field("Título da cena", { value: s?.title || "", maxLength: 60 });
  const npc = el("select", { "aria-label": "NPC" }, ...cast().map(p => el("option", { value: p.id, selected: p.id === s?.npc_id }, p.display_name)));
  const src = field("Roteiro", { rows: 12, value: s?.source || "[inicio]\nVocê veio mesmo.\n> Claro que vim -> feliz\n> Só estava passando -> frio\n\n[feliz]\nQue bom.\n\n[frio]\nTá bom, então." });
  const err = el("p", { class: "warn" });
  dialog(s ? "Editar cena" : "Nova cena", [title, npc, rank, el("p", { class: "muted small" }, "[nome] abre um trecho. Uma linha com > é uma escolha; use -> para dizer qual trecho vem depois (até 4)."), src, err], [btn("Salvar", async () => {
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
