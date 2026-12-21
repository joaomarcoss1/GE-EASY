import type { Permission } from "@/lib/rbac";

/**
 * Funções juntadas: telas parecidas viram UM item no menu e aparecem como abas umas das outras.
 * Os endereços antigos continuam valendo (nada é apagado); cada aba só aparece para quem tem a permissão.
 * Não crie item novo no menu para o que cabe como aba ou filtro de uma função daqui.
 */
export interface AbaFuncao {
  href: string;
  label: string;
  /** basta ter uma delas (sem permissão = todos) */
  permissoes?: Permission[];
  master?: boolean;
}

export const FUNCOES_AGRUPADAS: { nome: string; abas: AbaFuncao[] }[] = [
  {
    nome: "Fichas",
    abas: [
      { href: "/administrativo/pendencias", label: "Pendências", permissoes: ["fichas.pendencias"] },
      { href: "/administrativo/exigencias", label: "Exigências", permissoes: ["fichas.exigencias"] },
    ],
  },
  {
    nome: "Clientes",
    abas: [
      { href: "/clientes", label: "Clientes", permissoes: ["clientes.view"] },
      { href: "/administrativo/base", label: "Base e redistribuição", permissoes: ["clientes.ver_todos"] },
    ],
  },
  {
    nome: "Relatórios de trabalho",
    abas: [
      { href: "/relatorios/trabalho", label: "Por funcionário", permissoes: ["clientes.view"] },
      { href: "/relatorios/equipe", label: "Geral da equipe", permissoes: ["metas.ver_equipe"] },
      { href: "/relatorios/assessores", label: "Processos", permissoes: ["clientes.ver_todos"] },
      { href: "/consultores", label: "Produção dos assessores", permissoes: ["consultores.manage"] },
      { href: "/comercial/resumo-diario", label: "Resumo diário dos assessores", permissoes: ["clientes.view"] },
    ],
  },
  {
    nome: "Painel do comercial",
    abas: [
      { href: "/consultor", label: "Carteira e documentação", permissoes: ["clientes.view"] },
      { href: "/comercial", label: "Consórcios e seguros", permissoes: ["comercial.view"] },
    ],
  },
  {
    nome: "Rotas e visitas",
    abas: [
      { href: "/rotas", label: "Rotas", permissoes: ["rotas.ver", "rotas.executar"] },
      { href: "/visitas", label: "Visitas (check-in)", permissoes: ["visitas.checkin"] },
    ],
  },
  {
    nome: "Leads e atendimentos",
    abas: [
      { href: "/leads", label: "Leads", permissoes: ["leads.view", "leads.distribuir"] },
      { href: "/atendimentos", label: "Atendimentos e triagem", permissoes: ["atendimentos.view"] },
      { href: "/oportunidades", label: "Funil de vendas", permissoes: ["comercial.view"] },
    ],
  },
  {
    nome: "Relatórios gerenciais",
    abas: [
      { href: "/relatorios", label: "Gerenciais", permissoes: ["relatorios.view"] },
      { href: "/relatorios/mensal", label: "Relatório mensal", permissoes: ["relatorios.view"] },
      { href: "/relatorios/operacional", label: "Operacional", permissoes: ["relatorios.view"] },
    ],
  },
  {
    nome: "Financeiro",
    abas: [
      { href: "/financeiro", label: "Contas e fluxo", permissoes: ["financeiro.view"] },
      { href: "/financeiro/gestao", label: "Aprovações e conciliação", permissoes: ["financeiro.view"] },
      { href: "/financeiro/relatorios", label: "DRE e fluxo de caixa", permissoes: ["financeiro.view"] },
    ],
  },
];

interface Acesso {
  permissoes?: readonly string[];
  admin_master?: boolean;
}

export const podeVerAba = (a: AbaFuncao, acesso: Acesso) =>
  (!a.master || !!acesso.admin_master) && (!a.permissoes?.length || a.permissoes.some((p) => acesso.permissoes?.includes(p)));

/** Função (grupo) da tela atual, com as abas que a pessoa pode ver. */
export function funcaoDaTela(pathname: string, acesso: Acesso) {
  const g = FUNCOES_AGRUPADAS.find((f) => f.abas.some((a) => a.href === pathname));
  if (!g) return null;
  const abas = g.abas.filter((a) => podeVerAba(a, acesso));
  return abas.length > 1 ? { nome: g.nome, abas } : null;
}

/** Para o menu: o link do item leva à primeira aba da função que a pessoa pode abrir. */
export function primeiraAbaVisivel(href: string, acesso: Acesso): string | null {
  const g = FUNCOES_AGRUPADAS.find((f) => f.abas.some((a) => a.href === href));
  if (!g) return null;
  return g.abas.find((a) => podeVerAba(a, acesso))?.href ?? null;
}

/** A tela atual pertence à mesma função do item do menu (para deixá-lo marcado). */
export function mesmaFuncao(pathname: string, href: string) {
  return FUNCOES_AGRUPADAS.some((f) => f.abas.some((a) => a.href === pathname) && f.abas.some((a) => a.href === href));
}
