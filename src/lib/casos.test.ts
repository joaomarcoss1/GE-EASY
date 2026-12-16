import { describe, expect, it, vi } from "vitest";
import { aplicarFiltros, argsResumo, lerFiltros, qs } from "./casos";

describe("mês de recebimento", () => {
  it("combina mês e ano na lista, no resumo e nos links de exportação", () => {
    const f = lerFiltros({ mes: "2", ano: "2024" });
    const query = { is: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), contains: vi.fn(), or: vi.fn(), not: vi.fn(), ilike: vi.fn() };
    aplicarFiltros(query, f);
    expect(query.eq).toHaveBeenCalledWith("mes_recebimento", 2);
    expect(query.eq).toHaveBeenCalledWith("ano", 2024);
    expect(argsResumo(f)).toMatchObject({ p_mes: 2, p_ano: 2024 });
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
