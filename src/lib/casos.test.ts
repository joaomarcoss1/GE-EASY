import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { intervaloMes, periodoRecebimento, consultarResumo } from "./casos-mes";
import { aplicarFiltros, argsResumo, lerFiltros, qs } from "./casos";

describe("mês de recebimento", () => {
  it("combina mês e ano na lista, no resumo e nos links de exportação", () => {
    const f = lerFiltros({ mes: "2", ano: "2024" });
    const query = { is: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), contains: vi.fn(), or: vi.fn().mockReturnThis(), not: vi.fn(), ilike: vi.fn() };
    aplicarFiltros(query, f, intervaloMes(2024, 2));
    expect(query.or).toHaveBeenCalledWith("and(recebido_em.gte.2024-02-01,recebido_em.lt.2024-03-01)");
    expect(query.eq).not.toHaveBeenCalled();
    expect(qs(f, { formato: "pdf" })).toBe("?ano=2024&mes=2&formato=pdf");
  });

  it.each(["1", "12"])("aceita o mês %s sem limitar o ano", (mes) => {
    expect(lerFiltros({ mes })).toMatchObject({ mes: Number(mes), ano: null });
  });

  it.each([undefined, "0", "13", "2.5", "abc"])("ignora mês ausente ou inválido (%s)", (mes) => {
    const f = lerFiltros({ mes });
    expect(argsResumo(f)).not.toHaveProperty("p_mes");
    expect(qs(f)).toBe("");
  });
});

describe("resumo do período sem migração de banco", () => {
  function banco(respostas: Response[]) {
    const fetch = vi.fn<(url: RequestInfo | URL) => Promise<Response>>(async () => respostas.shift()!);
    return { db: createClient("https://example.test", "teste", { global: { fetch } }), fetch };
  }

  it("usa dezembro de 2026 mesmo com ano da planilha diferente e conta clientes distintos", async () => {
    const caso = { ano: 2025, cliente_id: "a", recebido_em: "2026-12-31", tipo: "A", status: "habilitado",
      corretores: ["ANA"], corretor_principal: "ANA", habilitado_em: "2026-12-31" };
    const { db, fetch } = banco([Response.json([caso, { ...caso, assinaturas: "faltando" }])]);
    const f = lerFiltros({ ano: "2026", mes: "12", status: "habilitado" });
    const resultado = await consultarResumo(db, f, await periodoRecebimento(db, f));
    const params = new URL(String(fetch.mock.calls[0][0])).searchParams;
    expect(params.get("or")).toBe("(and(recebido_em.gte.2026-12-01,recebido_em.lt.2027-01-01))");
    expect(params.has("ano")).toBe(false);
    expect(params.get("status")).toBe("eq.habilitado");
    expect(resultado.data).toMatchObject({ total: 2, clientes: 1, por_ano: { 2026: 2 },
      indicadores: { habilitados: 2, sem_assinatura: 1 }, por_corretor: [{ chave: "ANA", principal: 2 }] });
  });

  it("inclui apenas o mês escolhido em cada ano com datas na base", async () => {
    const { db } = banco(["2025-01-01", "2026-05-30"].map(recebido_em => Response.json([{ recebido_em }])));
    expect(await periodoRecebimento(db, lerFiltros({ mes: "3" }))).toBe(
      "and(recebido_em.gte.2025-03-01,recebido_em.lt.2025-04-01),and(recebido_em.gte.2026-03-01,recebido_em.lt.2026-04-01)");
  });

  it("preserva o erro de consulta em vez de informar um total zero", async () => {
    const { db } = banco([Response.json({ message: "erro" }, { status: 500 })]);
    const f = lerFiltros({ ano: "2026", mes: "12" });
    const resultado = await consultarResumo(db, f, await periodoRecebimento(db, f));
    expect(resultado.error).toBeTruthy();
    expect(resultado.data).toBeNull();
  });
});
