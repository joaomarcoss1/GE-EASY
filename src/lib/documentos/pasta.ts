import { categoriaPeloNome } from "./categoria-pelo-nome";

/**
 * Regras para enviar a pasta de um cliente de uma vez (ex.: "JOÃO DA SILVA/RG/frente.jpg"): o que ignorar,
 * como o arquivo se chama no sistema, que categoria recebe e a qual cliente a pasta pertence. Puro (navegador e servidor).
 */

/** Arquivos de sistema e temporários que vêm junto com a pasta e não são documentos. */
export function arquivoIgnorado(caminho: string): boolean {
  const nome = caminho.split("/").pop() ?? "";
  return !nome || nome.startsWith(".") || nome.startsWith("~$") || /^(thumbs\.db|desktop\.ini|icon\r?)$/i.test(nome)
    || caminho.split("/").some((p) => p === "__MACOSX" || p.startsWith("."));
}

/** Partes do caminho relativo, sem vazios ("JOAO/RG/frente.jpg" → ["JOAO", "RG", "frente.jpg"]). */
export const partesDoCaminho = (caminho: string) => caminho.replace(/\\/g, "/").split("/").map((p) => p.trim()).filter(Boolean);

/**
 * Nome do documento no sistema: o caminho dentro da pasta do cliente, sem o nome da pasta do cliente
 * ("JOAO/RG/frente.jpg" → "RG/frente.jpg"; "JOAO/cpf.pdf" → "cpf.pdf"). `nivel` = quantas pastas iniciais saem.
 */
export function nomeNoSistema(caminho: string, nivel = 1): string {
  const p = partesDoCaminho(caminho);
  const resto = p.length > nivel ? p.slice(nivel) : p.slice(-1);
  return resto.join("/").slice(-255);
}

/**
 * Categoria pelo nome do arquivo; se não disser nada, pelas subpastas (da mais interna para fora), sem olhar a
 * pasta do cliente (o nome da pessoa poderia enganar: "MARIA DA TERRA" não é prova rural).
 */
export function categoriaPeloCaminho(caminho: string, nivel = 1): string | null {
  const p = partesDoCaminho(caminho);
  const arquivo = p[p.length - 1] ?? "";
  const doArquivo = categoriaPeloNome(arquivo.replace(/\.[a-z0-9]{2,5}$/i, ""));
  if (doArquivo) return doArquivo;
  const subpastas = p.slice(nivel, -1).reverse();
  for (const s of subpastas) {
    const c = categoriaPeloNome(s);
    if (c) return c;
  }
  return null;
}

/** CPF (11 dígitos, com ou sem pontuação) escrito no nome da pasta. */
export function cpfNoTexto(texto: string): string | null {
  const m = /(?<!\d)(\d{3})[.\s-]?(\d{3})[.\s-]?(\d{3})[.\s-]?(\d{2})(?!\d)/.exec(texto);
  return m ? m.slice(1).join("") : null;
}

const PARTICULAS = new Set(["de", "da", "do", "das", "dos", "e"]);
export function normalizarNome(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/\d{3}[.\s-]?\d{3}[.\s-]?\d{3}[.\s-]?\d{2}/g, " ")
    .replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
}
const palavras = (t: string) => normalizarNome(t).split(" ").filter((w) => w.length > 1 && !PARTICULAS.has(w));

export interface ClienteBasico { id: string; nome: string; documento: string | null }
export type Combinacao = { cliente: ClienteBasico; por: "cpf" | "nome" | "provavel" } | null;

/**
 * A qual cliente a pasta pertence: pelo CPF no nome da pasta; senão pelo nome igual; senão, se só um cliente tem
 * todas as palavras do nome da pasta (pelo menos duas), como provável. Na dúvida, nenhum.
 */
export function clienteDaPasta(pasta: string, clientes: ClienteBasico[]): Combinacao {
  const cpf = cpfNoTexto(pasta);
  if (cpf) {
    const c = clientes.find((x) => (x.documento ?? "").replace(/\D/g, "") === cpf);
    if (c) return { cliente: c, por: "cpf" };
  }
  const alvo = normalizarNome(pasta);
  if (!alvo) return null;
  const iguais = clientes.filter((x) => normalizarNome(x.nome) === alvo);
  if (iguais.length === 1) return { cliente: iguais[0], por: "nome" };
  if (iguais.length > 1) return null;
  const ws = palavras(pasta);
  if (ws.length < 2) return null;
  const candidatos = clientes.filter((x) => {
    const n = new Set(palavras(x.nome));
    return ws.every((w) => n.has(w));
  });
  return candidatos.length === 1 ? { cliente: candidatos[0], por: "provavel" } : null;
}

/** A pasta parece ser deste cliente? (CPF igual, ou ao menos uma palavra do nome em comum). Sem pista, true. */
export function pastaPareceDoCliente(pasta: string, cliente: { nome: string; documento: string | null }): boolean {
  const cpf = cpfNoTexto(pasta);
  const doc = (cliente.documento ?? "").replace(/\D/g, "");
  if (cpf && doc) return cpf === doc;
  const ws = palavras(pasta);
  if (!ws.length) return true;
  const n = new Set(palavras(cliente.nome));
  return ws.some((w) => n.has(w));
}
