import { describe, expect, it } from "vitest";
import { compactarPendencias, complementoDoResumo, contarAtividades, cpfBR, indicadoresComValor, nomeArquivoRelatorio, periodoRelatorio, textoComplemento, totalLigacoes } from "@/lib/relatorio-trabalho/formato";

describe("relatório de trabalho", () => {
  it("período diário e mensal", () => {
    expect(periodoRelatorio("dia", "2026-11-30", "2026-12-02")).toMatchObject({ de: "2026-11-30", ate: "2026-11-30", titulo: "Relatório diário — 30/11/2026" });
    expect(periodoRelatorio("dia", "lixo", "2026-12-02")).toMatchObject({ de: "2026-12-02", ate: "2026-12-02" });
    expect(periodoRelatorio("mes", "2026-11", "2026-12-02")).toMatchObject({ de: "2026-11-01", ate: "2026-11-30", titulo: "Relatório mensal — novembro/2026" });
    // mês corrente vai só até hoje
    expect(periodoRelatorio("mes", "2026-12", "2026-12-02")).toMatchObject({ de: "2026-12-01", ate: "2026-12-02" });
    expect(periodoRelatorio("mes", "2026-02", "2026-12-02").ate).toBe("2026-02-28");
    expect(periodoRelatorio("mes", "2026-13", "2026-12-02").valor).toBe("2026-12");
  });

  it("junta documentos numa linha e mantém a ordem do resto", () => {
    const t = ["Abriu o processo (Em análise)", "Anexou: RG ou CNH", "Marcou como enviado: RG ou CNH", "Anexou: CPF", "Anexou: RG ou CNH", "Status: Em análise -> Habilitado"].join("\n");
    expect(compactarPendencias(t)).toBe(["Abriu o processo (Em análise)", "Anexou: RG ou CNH, CPF", "Marcou como enviado: RG ou CNH", "Status: Em análise -> Habilitado"].join("\n"));
    expect(compactarPendencias(null)).toBe("");
  });

  it("CPF e nome do arquivo", () => {
    expect(cpfBR("61990326330")).toBe("619.903.263-30");
    expect(cpfBR(null)).toBe("");
    expect(nomeArquivoRelatorio("mes", "2026-11", "Vitória")).toBe("relatorio-mensal-vitoria-2026-11");
    expect(nomeArquivoRelatorio("dia", "2026-11-30", "todos")).toBe("relatorio-diario-todos-2026-11-30");
  });
});

describe("contarAtividades (resumo automático)", () => {
  it("classifica cada linha pelo tipo de trabalho", () => {
    const texto = [
      "Abriu o processo (Em análise)",
      "Status: Em análise -> Pendência",
      "Status: Pendência -> Em análise",
      "Status: Exigência -> Para habilitação",
      "Status: Habilitado -> Deferido",
      "Encaminhou para Análise",
      "Anexou: RG.pdf",
      "Anexou: CPF.pdf",
      "Marcou como enviado: Procuração",
      "Pendência: falta RG",
      "Exigência resolvida: CNIS",
      "Habilitou o processo (protocolo 123)",
      "Gerou o dossiê (INSS)",
      "Ligação: atendeu",
      "Visita (rota): realizada",
      "Anotação: cliente retornou",
    ].join("\n");
    const c = contarAtividades(texto);
    expect(c).toMatchObject({
      processos_abertos: 1, analises: 1, pendencias_cumpridas: 1, exigencias_cumpridas: 2, outros_status: 1, encaminhamentos: 1,
      documentos: 2, documentos_marcados: 1, fichas: 1, habilitacoes: 1, dossies: 1, ligacoes: 1, visitas: 1, contatos: 1,
    });
  });

  it("soma no acumulado e conta itens agrupados", () => {
    const c = contarAtividades("Anexou: RG, CPF, Comprovante");
    contarAtividades("Encaminhou para Pendências", c);
    expect(c.documentos).toBe(3);
    expect(c.encaminhamentos).toBe(1);
    expect(indicadoresComValor(c).map((i) => i.k)).toEqual(["encaminhamentos", "documentos"]);
  });

  it("complemento do resumo: ligações sem cadastro e texto fora do sistema", () => {
    const e = complementoDoResumo({
      data: "2026-12-18", ligacoes: 12, visitas: 0, atividades: " Atendeu 3 no balcão ", dificuldades: null,
      ligacoes_detalhe: [{ cliente_id: null, nome: "Maria", resultado: "nao_atendeu" }, { cliente_id: "x", nome: "João", resultado: "atendeu" }],
    });
    expect(e.ligacoes_sem_cadastro).toEqual(["Maria (não atendeu)"]);
    expect(textoComplemento(e)).toBe("18/12/2026 · 12 ligação(ões) no dia · Ligações sem cadastro: Maria (não atendeu) · Fora do sistema: Atendeu 3 no balcão");
    expect(totalLigacoes(contarAtividades("Ligação: atendeu"), [e])).toBe(12);
  });
});
