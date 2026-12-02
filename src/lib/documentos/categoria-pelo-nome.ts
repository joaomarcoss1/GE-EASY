/**
 * Sugere a categoria do documento pelo nome do arquivo (ex.: "PROCURAÇÃO E CONTRATO.pdf" → contrato e procuração).
 * Devolve null quando o nome não diz o que é: aí vale a categoria escolhida na tela.
 * O contrato e a procuração anexados marcam as assinaturas do processo no banco (gatilho em documentos).
 */
export function categoriaPeloNome(nomeArquivo: string): string | null {
  const n = nomeArquivo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const tem = (re: RegExp) => re.test(n);
  const contrato = tem(/contrat/);
  const procuracao = tem(/procura|substabelec/);
  if (contrato && procuracao) return "contrato_procuracao";
  if (procuracao) return "procuracao";
  if (contrato) return "contrato_assinado";
  if (tem(/hipossufic/)) return "declaracao_hipossuficiencia";
  if (tem(/autodeclara/)) return "autodeclaracao_rural";
  if (tem(/\bcnis\b/)) return "cnis";
  if (tem(/certid.*nasc|nascimento/)) return "certidao_nascimento";
  if (tem(/certid.*obito|obito/)) return "certidao_obito";
  if (tem(/casamento|uniao estavel/)) return "vinculo_dependente";
  if (tem(/ctps|carteira de trabalho/)) return "ctps";
  if (tem(/cadunico|cad unico|nis\b/)) return "cadunico";
  if (tem(/laudo|atestado|pericia|receita medica|exame/)) return "laudo";
  if (tem(/indeferid|deferid|carta de conces|decisao|exigencia inss|comunicado/)) return "decisao_inss";
  if (tem(/comprovante.*(resid|endere)|conta de (luz|agua|energia)|fatura (de )?(luz|agua|energia)|\bendereco\b/)) return "comprovante_residencia";
  if (tem(/comprovante.*renda|holerite|contracheque|extrato.*(bancario|pagamento)/)) return "comprovante_renda";
  if (tem(/\brg\b|\bcnh\b|identidade|habilitacao/)) return "rg_cnh";
  if (tem(/\bcpf\b|\bcnpj\b/)) return "cpf_cnpj";
  if (tem(/rura(l|is)\b|sindicato|terra|roca|itr\b/)) return "prova_rural";
  return null;
}
