import { describe, expect, it } from "vitest";
import { motivosGpsSuspeito } from "../campo/gps";
import { chaveDependencia, classificarResposta, compararVersao, proximaTentativa, trocarCliente } from "../campo/agenda-fila";

const CLI = "11111111-1111-4111-8111-111111111111";
const ROTA = "22222222-2222-4222-8222-222222222222";

describe("fila offline do app de campo", () => {
  it("registros do mesmo cliente ou rota ficam em ordem; os demais não esperam", () => {
    expect(chaveDependencia("pre_cadastro", CLI, {})).toBe(`cli:${CLI}`);
    expect(chaveDependencia("documento", "x", { cliente_id: CLI })).toBe(`cli:${CLI}`);
    expect(chaveDependencia("marcar_enviado", "x", { cliente_id: CLI })).toBe(`cli:${CLI}`);
    for (const t of ["iniciar_rota", "checkin", "finalizar_rota", "checklist", "assinatura_rota"] as const) {
      expect(chaveDependencia(t, "x", { rota_id: ROTA })).toBe(`rota:${ROTA}`);
    }
    expect(chaveDependencia("despesa", "x", {})).toBeNull();
    expect(chaveDependencia("despesa", "x", { rota_id: ROTA })).toBe(`rota:${ROTA}`);
    expect(chaveDependencia("ponto", "x", {})).toBe("ponto");
  });

  it("nova tentativa com intervalo crescente e teto de 30 minutos", () => {
    const t0 = Date.parse("2026-12-23T12:00:00Z");
    expect(proximaTentativa(1, t0)).toBe("2026-12-23T12:00:30.000Z");
    expect(proximaTentativa(2, t0)).toBe("2026-12-23T12:01:00.000Z");
    expect(proximaTentativa(3, t0)).toBe("2026-12-23T12:02:00.000Z");
    expect(proximaTentativa(50, t0)).toBe("2026-12-23T12:30:00.000Z");
  });

  it("CPF repetido: documentos do cliente novo passam para o cliente existente (e o arquivo sobe de novo)", () => {
    const p = { id: "d", cliente_id: "novo", categoria: "rg", storage_path: "empresas/e/clientes/novo/d.pdf" };
    expect(trocarCliente("documento", p, "novo", CLI)).toEqual({ id: "d", cliente_id: CLI, categoria: "rg" });
    expect(trocarCliente("documento", p, "outro", CLI)).toBeNull();
    expect(trocarCliente("checkin", { cliente_id: "novo" }, "novo", CLI)).toBeNull();
    expect(trocarCliente("marcar_enviado", { cliente_id: "qualquer" }, null, CLI)).toEqual({ cliente_id: CLI });
  });

  it("classifica a resposta do servidor sem perder registros", () => {
    expect(classificarResposta(null, null)).toEqual({ tipo: "tentar_depois" });
    expect(classificarResposta(503, { mensagem: "Falha temporária" })).toEqual({ tipo: "tentar_depois" });
    expect(classificarResposta(200, null)).toEqual({ tipo: "tentar_depois" });
    expect(classificarResposta(410, { mensagem: "Aparelho revogado." })).toEqual({ tipo: "revogado" });
    expect(classificarResposta(401, { error: "Sessão expirada. Entre novamente." })).toEqual({ tipo: "sessao", motivo: "entrar", mensagem: "Sessão expirada. Entre novamente." });
    expect(classificarResposta(403, { error: "Conclua a autenticação em dois fatores." })).toMatchObject({ tipo: "sessao", motivo: "bloqueio" });
    expect(classificarResposta(200, { status: "rejeitado", mensagem: "CPF inválido." })).toEqual({ tipo: "retido" });
    expect(classificarResposta(200, { status: "ok" })).toEqual({ tipo: "concluido" });
    expect(classificarResposta(200, { status: "duplicado" })).toEqual({ tipo: "concluido" });
  });

  it("compara versões numericamente", () => {
    expect(compararVersao("1.10.0", "1.9.0")).toBeGreaterThan(0);
    expect(compararVersao("1.1.0", "1.1.0")).toBe(0);
    expect(compararVersao("1.0", "1.0.1")).toBeLessThan(0);
  });
});

describe("GPS suspeito", () => {
  const agora = Date.parse("2026-12-23T12:00:00Z");
  it("leitura normal não levanta suspeita", () => {
    expect(motivosGpsSuspeito({ lat: -9.6658123, lng: -35.7352987, precisao: 12, em: "2026-12-23T11:59:50Z" }, agora)).toEqual([]);
  });
  it("aponta precisão zero, coordenada redonda e leitura antiga", () => {
    expect(motivosGpsSuspeito({ lat: -9.6658, lng: -35.7353, precisao: 0, em: "2026-12-23T11:45:00Z" }, agora)).toEqual(["sem precisão informada", "coordenada arredondada", "leitura antiga"]);
  });
});
