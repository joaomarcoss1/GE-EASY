import { describe, expect, it } from "vitest";
import { eventoDeStatus, montarEventos, type Fontes } from "../linha-do-tempo/eventos";
import { diasEntre, resumoPrazos } from "../linha-do-tempo/pdf";

const st = (v: string | null) => ({ em_analise: "Em análise", pendencia: "Pendência", exigencia: "Exigência", habilitado: "Habilitado" } as Record<string, string>)[v ?? ""] ?? String(v);
const base: Fontes = {
  caso: { cliente_id: "c", recebido_em: "2025-07-01", created_at: "2025-11-05T13:00:00Z", habilitado_em: "2025-07-28", habilitado_por: "v", pendencia_cumprida_em: null, pendencia_cumprida_por: null, exigencia_cumprida_em: null, exigencia_cumprida_por: null, concedido_em: "2025-11-20", concedido_por: null, exigencia_prazo: null, pericia_em: null, avaliacao_em: null, protocolo_inss: "123" },
  historico: [{ de: null, para: "em_analise", usuario_id: "a", em: "2025-11-05T13:00:00Z" }, { de: "em_analise", para: "pendencia", usuario_id: "a", em: "2025-07-08T15:00:00Z" }],
  encaminhamentos: [], fichas: [], documentos: [{ nome: "Contrato.pdf", categoria: "contrato_assinado", created_at: "2025-07-03T12:00:00Z", enviado_por: null, marcado_enviado: false, marcado_enviado_em: null, marcado_enviado_por: null }, { nome: "RG.pdf", categoria: "rg", created_at: "2025-07-03T12:05:00Z", enviado_por: null, marcado_enviado: false, marcado_enviado_em: null, marcado_enviado_por: null }],
  dossies: [], notas: [], nome: (id) => (id === "v" ? "Vitória" : id === "a" ? "Aline" : null), status: st, setor: (v) => String(v),
};

describe("linha do tempo", () => {
  it("classifica trocas de status", () => {
    expect(eventoDeStatus("em_analise", "pendencia", st).tipo).toBe("analise");
    expect(eventoDeStatus("pendencia", "em_analise", st).tipo).toBe("pendencia");
    expect(eventoDeStatus("exigencia", "habilitado", st).tipo).toBe("habilitacao");
    expect(eventoDeStatus("habilitado", "indeferido", st).tipo).toBe("indeferido");
  });

  it("monta os eventos em ordem, com entrada retroativa e datas do processo", () => {
    const ev = montarEventos(base);
    expect(ev.map((e) => e.tipo)).toEqual(["entrada", "contrato", "documento", "analise", "habilitacao", "deferido"]);
    expect(ev[0].detalhe).toContain("05/11/2025");
    expect(ev[4].por).toBe("Vitória");
    const r = resumoPrazos(ev);
    expect(r.map((x) => x.dias)).toEqual([7, 27, 142, 142]);
    expect(diasEntre("2025-07-01", "2025-07-08")).toBe(7);
  });
});
