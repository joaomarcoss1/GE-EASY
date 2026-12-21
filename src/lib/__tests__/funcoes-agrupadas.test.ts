import { describe, expect, it } from "vitest";
import { FUNCOES_AGRUPADAS, funcaoDaTela, mesmaFuncao } from "../funcoes-agrupadas";
import { menuDaArea } from "../nav";

const links = (permissoes: string[]) => menuDaArea({ permissoes }, ["administrativo", "consultor"], null, false).flatMap((g) => g.items.map((i) => i.href));

describe("funções juntadas", () => {
  it("cada tela pertence a uma função só", () => {
    const hrefs = FUNCOES_AGRUPADAS.flatMap((f) => f.abas.map((a) => a.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("quem só cuida de exigências entra direto nas fichas de exigência", () => {
    const l = links(["fichas.exigencias", "clientes.view"]);
    expect(l).toContain("/administrativo/exigencias");
    expect(l).not.toContain("/administrativo/pendencias");
  });

  it("abas aparecem só com 2+ permitidas e o menu não repete a função", () => {
    expect(funcaoDaTela("/administrativo/pendencias", { permissoes: ["fichas.pendencias"] })).toBeNull();
    expect(funcaoDaTela("/administrativo/pendencias", { permissoes: ["fichas.pendencias", "fichas.exigencias"] })?.abas).toHaveLength(2);
    const l = links(["fichas.pendencias", "fichas.exigencias", "clientes.view", "clientes.ver_todos", "leads.view", "atendimentos.view", "comercial.view"]);
    expect(l.filter((h) => h.includes("/administrativo/pendencias") || h.includes("/administrativo/exigencias"))).toEqual(["/administrativo/pendencias"]);
    expect(l).not.toContain("/administrativo/base");
    expect(l).not.toContain("/oportunidades");
    expect(mesmaFuncao("/administrativo/base", "/clientes")).toBe(true);
  });
});
