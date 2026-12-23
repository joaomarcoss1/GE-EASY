import { describe, expect, it } from "vitest";
import { FOTOS_CHECKLIST, ITENS_CHECKLIST, validarChecklist, type DadosChecklist } from "../campo/checklist";

const todosOk = Object.fromEntries(ITENS_CHECKLIST.map((i) => [i.chave, "ok"])) as DadosChecklist["itens"];
const base: DadosChecklist = {
  momento: "saida", km: 45210, tanque: "1/2", itens: todosOk, observacao: "", avaria: "nao", avariaDescricao: "", temAssinatura: false,
  fotos: FOTOS_CHECKLIST.map((f) => f.campo),
};

describe("checklist do veículo", () => {
  it("completo passa", () => {
    expect(validarChecklist(base)).toBeNull();
  });
  it("exige as fotos dos 4 lados e do painel", () => {
    expect(validarChecklist({ ...base, fotos: ["foto"] })).toMatch(/Frente/);
  });
  it("exige conferir todos os itens e explicar o problema", () => {
    expect(validarChecklist({ ...base, itens: { pneus: "ok" } })).toMatch(/Estepe/);
    expect(validarChecklist({ ...base, itens: { ...todosOk, estepe: "problema" } })).toMatch(/observação/);
    expect(validarChecklist({ ...base, itens: { ...todosOk, estepe: "problema" }, observacao: "Estepe furado" })).toBeNull();
  });
  it("dano já existente pode ser registrado na saída, com descrição, foto e assinatura", () => {
    expect(validarChecklist({ ...base, avaria: "" })).toMatch(/já tem algum dano/);
    const comDano = { ...base, avaria: "sim" as const, avariaDescricao: "Risco na porta traseira direita" };
    expect(validarChecklist(comDano)).toMatch(/foto da avaria/);
    expect(validarChecklist({ ...comDano, fotos: [...base.fotos, "foto_avaria_1"] })).toMatch(/Assine/);
    expect(validarChecklist({ ...comDano, fotos: [...base.fotos, "foto_avaria_1"], temAssinatura: true })).toBeNull();
  });
  it("km de chegada não pode ser menor que o de saída", () => {
    expect(validarChecklist({ ...base, momento: "chegada", km: 100, kmSaida: 200 })).toMatch(/menor que a de saída/);
  });
});
