import { describe, expect, it } from "vitest";
import { categoriaPeloNome } from "../documentos/categoria-pelo-nome";
import { DOC_CATEGORIAS } from "../constants";

describe("categoria do documento pelo nome do arquivo", () => {
  it("reconhece contrato, procuração e os dois juntos", () => {
    expect(categoriaPeloNome("PROCURAÇAO E CONTRATO.pdf")).toBe("contrato_procuracao");
    expect(categoriaPeloNome("Contrato assinado Maria.pdf")).toBe("contrato_assinado");
    expect(categoriaPeloNome("procuração.jpg")).toBe("procuracao");
  });
  it("reconhece documentos pessoais e do INSS", () => {
    expect(categoriaPeloNome("RG frente.jpg")).toBe("rg_cnh");
    expect(categoriaPeloNome("comprovante de residência.pdf")).toBe("comprovante_residencia");
    expect(categoriaPeloNome("CNIS.pdf")).toBe("cnis");
    expect(categoriaPeloNome("PAP INDEFERIDO.pdf")).toBe("decisao_inss");
  });
  it("sem pista no nome, não chuta", () => {
    expect(categoriaPeloNome("RAIMUNDO DA SILVA BARBOSA.pdf")).toBeNull();
    expect(categoriaPeloNome("IMG_2034.jpg")).toBeNull();
  });
  it("só sugere categorias que existem", () => {
    const validas = new Set(DOC_CATEGORIAS.map((c) => c.value));
    for (const n of ["contrato e procuracao.pdf", "laudo.pdf", "ctps.pdf", "cadunico.pdf", "certidao de obito.pdf", "autodeclaracao rural.pdf", "hipossuficiencia.pdf"]) {
      expect(validas.has(categoriaPeloNome(n)!)).toBe(true);
    }
  });
});
