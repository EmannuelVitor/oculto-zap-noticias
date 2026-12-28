/* Cena em modo visual novel: fundo, caixa de fala e escolhas.
   O jogador recebe só o que já chegou no chat e o texto das opções; nenhum valor passa por aqui. */
function vnOpen({ title: heading, speaker, steps, choices, onChoose, extra }) {
  let box = document.getElementById("vn");
  if (!box) { box = document.createElement("dialog"); box.id = "vn"; document.body.append(box); }
  box.classList.remove("pts");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bg = el("img", { class: "vn-bg out", alt: "" }), who = el("strong", { class: "vn-who" }), line = el("p", { class: "vn-line", "aria-live": "polite" });
  const opts = el("div", { class: "vn-choices" }), more = el("span", { class: "vn-more" }, "clique para continuar");
  const panel = el("div", { class: "vn-panel", tabIndex: 0 }, who, line, more);
  box.replaceChildren(bg, el("div", { class: "vn-top" }, el("span", { class: "cut" }, heading), ...(extra || []), el("button", { type: "button", class: "soft", onclick: () => box.close() }, "Fechar")), opts, panel);
  let queue = [], list = [], timer = null, auto = null, busy = false, full = "";
  // fade out da imagem atual, troca, fade in da próxima
  const show = url => new Promise(done => {
    if (bg.getAttribute("src") === url) return done();
    const swap = () => { bg.onload = bg.onerror = () => { bg.classList.remove("out"); setTimeout(done, still ? 0 : 500); }; bg.src = url; };
    const had = bg.hasAttribute("src");
    bg.classList.add("out"); setTimeout(swap, had && !still ? 500 : 0);
  });
  const finish = () => { clearInterval(timer); timer = null; line.textContent = full; after(); };
  const after = () => {
    more.classList.toggle("hide", !queue.length);
    if (queue.length) return;
    opts.replaceChildren(...list.map((c, i) => el("button", { type: "button", class: "choice", onclick: run(async () => {
      opts.querySelectorAll("button").forEach(b => b.disabled = true);
      try { const next = await onChoose(i); opts.textContent = ""; load(next); }
      finally { opts.querySelectorAll("button").forEach(b => b.disabled = false); }
    }) }, c.label ?? c, c.pts ? el("span", { class: "vn-pts" }, "  (" + c.pts + ")") : "")));
    if (!list.length) opts.replaceChildren(el("button", { type: "button", class: "choice", onclick: () => box.close() }, "Fim da cena"));
  };
  const advance = async () => {
    if (busy) return;
    clearTimeout(auto);
    if (timer) return finish();
    let s = queue.shift();
    while (s && s.image) {
      busy = true; opts.textContent = ""; panel.classList.add("out");
      await show(s.image);
      busy = false;
      if (!panel.isConnected || !box.open) return;
      // imagens em sequência, sem fala entre elas, passam sozinhas (ou com um clique)
      if (queue[0]?.image) { auto = setTimeout(advance, 1600); return; }
      s = queue.shift();
    }
    panel.classList.remove("out");
    if (!s) return after();
    const narration = /^\(.*\)$/s.test(s.text);
    who.textContent = narration ? "" : speaker; line.classList.toggle("narration", narration);
    full = s.text; line.textContent = ""; more.classList.add("hide");
    if (still) return finish();
    let n = 0;
    timer = setInterval(() => { line.textContent = full.slice(0, n += 2); if (n >= full.length) finish(); }, 24);
  };
  // cada parágrafo vira uma fala; linhas entre parênteses são narração
  const load = data => {
    queue = data.steps.flatMap(s => s.image ? [s] : s.text.split(/\n\s*\n|\n(?=\()|(?<=\))\n/).map(t => ({ text: t.trim() })).filter(t => t.text));
    list = data.choices; opts.textContent = ""; advance();
  };
  panel.onclick = () => { if (queue.length || timer) advance(); };
  panel.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); panel.click(); } };
  bg.onclick = () => panel.onclick();
  box.onclose = () => { clearInterval(timer); clearTimeout(auto); };
  if (!box.open) box.showModal();
  panel.focus();
  load({ steps, choices });
}

/* jogador: monta a cena a partir das mensagens que o NPC já mandou */
const vnSteps = msgs => msgs.flatMap(m => m.kind === "image" && m.media_path ? [{ image: mediaUrl(m.media_path) }]
  : m.kind === "text" && !m.deleted ? [{ text: (m.body || "").replace(/^Cena desbloqueada: [^\n]*\n+/, "") }] : []);
async function vnPlay(r) {
  const since = async () => (await fetchMsgs(r.conversation_id)).filter(m => new Date(m.created_at) >= new Date(r.created_at));
  const msgs = await since();
  const mine = msgs.map(m => m.sender_id === S.me.id).lastIndexOf(true);
  const image = msgs.slice(0, mine + 1).filter(m => m.kind === "image").pop();
  let current = r, seen = new Set(msgs.map(m => m.id));
  vnOpen({
    title: r.title, speaker: name(r.npc_id), choices: r.options,
    steps: vnSteps([...(image ? [image] : []), ...msgs.slice(mine + 1)]),
    onChoose: async i => {
      must(await sb.rpc("scene_choose", { p_run: current.id, p_choice: i }));
      const fresh = (await since()).filter(m => !seen.has(m.id));
      fresh.forEach(m => seen.add(m.id));
      current = must(await sb.from("scene_runs").select("*").eq("id", r.id))[0];
      openChat(r.conversation_id);
      return { steps: vnSteps(fresh.filter(m => m.sender_id === r.npc_id)), choices: current.status === "active" ? current.options : [] };
    },
  });
}

/* Mestre: ensaio pelo roteiro, sem enviar nada; os pontos aparecem só aqui */
function vnPreview(s) {
  const at = id => {
    const steps = []; let node, k = id;
    for (let i = 0; k && i < 20; i++) { node = s.script.nodes[k]; if (node.image) steps.push({ image: mediaUrl(node.image) }); steps.push({ text: node.text }); k = node.next; }
    return { steps, list: node.choices, choices: node.choices.map(c => ({ label: c.label, pts: c.points ? (c.points > 0 ? "+" : "") + c.points : "" })) };
  };
  let cur = at(s.script.start);
  if ($("dlg").open) $("dlg").close();
  vnOpen({
    title: s.title + " · ensaio", speaker: pname(s.npc_id), steps: cur.steps, choices: cur.choices,
    onChoose: async i => { const to = cur.list[i].to; cur = to ? at(to) : { steps: [], list: [], choices: [] }; return cur; },
    extra: [el("button", { type: "button", class: "soft", "aria-pressed": "false", onclick: e => e.currentTarget.setAttribute("aria-pressed", document.getElementById("vn").classList.toggle("pts")) }, "Pontos"), el("button", { type: "button", class: "soft", onclick: () => { document.getElementById("vn").close(); run(scenePreview)(s); } }, "Trechos")],
  });
}
