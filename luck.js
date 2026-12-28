/* Sorte dos personagens: só o Mestre tira e vê; o jogador não recebe nada. */
const LUCK = { azar: "Azar", neutro: "Neutralidade", sorte: "Sorte" };

async function luckDialog() {
  const state = new Map(must(await main.from("luck").select("*")).map(x => [x.player_id, x.result]));
  const act = async (fn, p) => {
    const got = must(await main.rpc(fn, { p_player: p.id }));
    toast(p.display_name + ": " + (got ? LUCK[got] : "azar removido"));
    await luckDialog();
  };
  dialog("Tarot", [
    el("p", { class: "muted small" }, "A tiragem da Bella. Só você vê o resultado."),
    ...players().map(p => el("div", { class: "scene" },
      el("span", { class: "grow cut" }, el("strong", {}, p.display_name)),
      el("span", { class: "rank" }, LUCK[state.get(p.id)] || "Sem tiragem"),
      state.get(p.id) === "azar" ? btn("Remover azar", () => act("admin_luck_clear", p)) : null,
      btn("Tirar", () => act("admin_luck_draw", p)))),
  ]);
}
