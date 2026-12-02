import { describe, expect, it } from "vitest";
import { arquivoIgnorado, categoriaPeloCaminho, clienteDaPasta, cpfNoTexto, nomeNoSistema, pastaPareceDoCliente } from "@/lib/documentos/pasta";

const clientes = [
  { id: "1", nome: "JOÃO DA SILVA SOUSA", documento: "12345678900" },
  { id: "2", nome: "Maria da Terra Lima", documento: "98765432100" },
  { id: "3", nome: "MARIA DE JESUS", documento: null },
  { id: "4", nome: "Maria de Jesus Costa", documento: null },
];

describe("pasta do cliente", () => {
  it("ignora arquivos de sistema", () => {
    expect(arquivoIgnorado("JOAO/.DS_Store")).toBe(true);
    expect(arquivoIgnorado("JOAO/Thumbs.db")).toBe(true);
    expect(arquivoIgnorado("JOAO/~$contrato.docx")).toBe(true);
    expect(arquivoIgnorado("__MACOSX/JOAO/rg.pdf")).toBe(true);
    expect(arquivoIgnorado("JOAO/rg.pdf")).toBe(false);
  });

  it("nome no sistema guarda as subpastas, sem a pasta do cliente", () => {
    expect(nomeNoSistema("JOAO/RG/frente.jpg")).toBe("RG/frente.jpg");
    expect(nomeNoSistema("JOAO/cpf.pdf")).toBe("cpf.pdf");
    expect(nomeNoSistema("CLIENTES/JOAO/RG/frente.jpg", 2)).toBe("RG/frente.jpg");
    expect(nomeNoSistema("solto.pdf")).toBe("solto.pdf");
  });

  it("categoria pelo arquivo ou pela subpasta, nunca pelo nome do cliente", () => {
    expect(categoriaPeloCaminho("JOAO/procuração assinada.pdf")).toBe("procuracao");
    expect(categoriaPeloCaminho("JOAO/RG/frente.jpg")).toBe("rg_cnh");
    expect(categoriaPeloCaminho("JOAO/Provas rurais/foto1.jpg")).toBe("prova_rural");
    expect(categoriaPeloCaminho("MARIA DA TERRA/foto.jpg")).toBeNull();
    expect(categoriaPeloCaminho("CLIENTES/MARIA DA TERRA/Contrato/scan.pdf", 2)).toBe("contrato_assinado");
  });

  it("CPF no nome da pasta", () => {
    expect(cpfNoTexto("JOAO - 123.456.789-00")).toBe("12345678900");
    expect(cpfNoTexto("JOAO 12345678900")).toBe("12345678900");
    expect(cpfNoTexto("JOAO 2024")).toBeNull();
  });

  it("reconhece o cliente pelo CPF, nome igual ou nome parecido único", () => {
    expect(clienteDaPasta("qualquer 123.456.789-00", clientes)).toMatchObject({ cliente: { id: "1" }, por: "cpf" });
    expect(clienteDaPasta("joao da silva sousa", clientes)).toMatchObject({ cliente: { id: "1" }, por: "nome" });
    expect(clienteDaPasta("JOAO SOUSA", clientes)).toMatchObject({ cliente: { id: "1" }, por: "provavel" });
    expect(clienteDaPasta("MARIA DE JESUS", clientes)).toMatchObject({ cliente: { id: "3" }, por: "nome" });
    // duas Marias de Jesus parecidas: não chuta
    expect(clienteDaPasta("MARIA JESUS", clientes)).toBeNull();
    expect(clienteDaPasta("RG", clientes)).toBeNull();
  });

  it("avisa quando a pasta parece de outra pessoa", () => {
    expect(pastaPareceDoCliente("JOAO SILVA", clientes[0])).toBe(true);
    expect(pastaPareceDoCliente("PEDRO ALVES", clientes[0])).toBe(false);
    expect(pastaPareceDoCliente("JOAO 987.654.321-00", clientes[0])).toBe(false);
  });
});
