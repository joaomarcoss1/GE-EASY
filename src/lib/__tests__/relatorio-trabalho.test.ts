import { describe, expect, it } from "vitest";
import { compactarPendencias, cpfBR, nomeArquivoRelatorio, periodoRelatorio } from "@/lib/relatorio-trabalho/formato";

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
