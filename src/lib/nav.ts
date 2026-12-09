import type { Permission } from "@/lib/rbac";
import type { Area } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  permission?: Permission;
  /** Só para o administrador master da empresa */
  master?: boolean;
  /** Só para o dono da plataforma */
  plataforma?: boolean;
}
interface NavGroup {
  label: string;
  items: NavItem[];
  /** Grupo recolhido por padrão no menu (módulos secundários) */
  collapsed?: boolean;
  /** Área (departamento) do grupo; sem área = itens gerais, sempre visíveis */
  area?: Area;
}

/** Rotas ainda em construção (ocultas do menu até a página existir) */
const EM_CONSTRUCAO = new Set<string>([]);

/**
 * Menu por área de trabalho (entrada por departamento). Com uma área escolhida, o menu mostra os itens
 * gerais + os da área; sem escolha, todas as áreas a que o usuário tem acesso. O menu só organiza a
 * interface: cada item continua exigindo a funcionalidade no servidor e no banco.
 */
const ALL_NAV: NavGroup[] = [
  {
    label: "Principal",
    items: [
      { href: "/dashboard", label: "Painel geral", icon: "LayoutDashboard" },
      { href: "/agenda", label: "Agenda", icon: "CalendarDays" },
      { href: "/tarefas", label: "Tarefas e demandas", icon: "ListChecks" },
      { href: "/administrativo/encaminhados", label: "Encaminhados para mim", icon: "ClipboardList", permission: "clientes.view" },
      { href: "/ponto", label: "Meu ponto", icon: "Clock", permission: "ponto.registrar" },
    ],
  },
  {
    label: "Comercial",
    area: "consultor",
    items: [
      { href: "/consultor", label: "Painel do comercial", icon: "BriefcaseBusiness", permission: "clientes.view" },
      { href: "/comercial/clientes/novo", label: "Cadastrar cliente", icon: "UserPlus", permission: "clientes.write" },
      { href: "/campo", label: "App de campo", icon: "Smartphone", permission: "rotas.executar" },
      { href: "/rotas", label: "Minhas rotas", icon: "Route", permission: "rotas.executar" },
      { href: "/leads", label: "Meus leads", icon: "UserPlus", permission: "leads.view" },
      { href: "/whatsapp", label: "WhatsApp", icon: "MessageCircle", permission: "whatsapp.atender" },
      { href: "/clientes", label: "Clientes", icon: "Users", permission: "clientes.view" },
      { href: "/visitas", label: "Visitas & check-in", icon: "MapPin", permission: "visitas.checkin" },
      { href: "/oportunidades", label: "Funil de vendas", icon: "KanbanSquare", permission: "comercial.view" },
      { href: "/consorcios", label: "Consórcios", icon: "Landmark", permission: "comercial.view" },
      { href: "/seguros", label: "Seguros", icon: "ShieldCheck", permission: "comercial.view" },
      { href: "/comissoes", label: "Comissões", icon: "BadgePercent", permission: "comissoes.view" },
      { href: "/metas/processos", label: "Metas", icon: "Target", permission: "clientes.view" },
      { href: "/comercial", label: "Painel comercial", icon: "TrendingUp", permission: "comercial.view" },
      { href: "/assessores", label: "Assessores", icon: "UserCheck", permission: "consultores.manage" },
      { href: "/comercial/meu-resumo", label: "Meu resumo do dia", icon: "ClipboardList", permission: "clientes.view" },
      { href: "/comercial/resumo-diario", label: "Resumo diário", icon: "CalendarCheck", permission: "clientes.view" },
      { href: "/consultores", label: "Produção dos assessores", icon: "TrendingUp", permission: "consultores.manage" },
    ],
  },
  {
    label: "Administrativo",
    area: "administrativo",
    items: [
      { href: "/administrativo", label: "Painel administrativo", icon: "ClipboardList", permission: "clientes.ver_todos" },
      { href: "/administrativo/documentacao", label: "Central de documentação", icon: "FileCheck2", permission: "documentacao.analisar" },
      { href: "/administrativo/base", label: "Base de clientes", icon: "Database", permission: "clientes.ver_todos" },
      { href: "/administrativo/processos", label: "Processos dos clientes", icon: "FolderSearch", permission: "clientes.ver_todos" },
      { href: "/administrativo/pendencias", label: "Pendências (fichas)", icon: "ClipboardList", permission: "fichas.pendencias" },
      { href: "/administrativo/exigencias", label: "Exigências (fichas)", icon: "ClipboardList", permission: "fichas.exigencias" },
      { href: "/administrativo/prazos", label: "Prazos dos processos", icon: "AlarmClock", permission: "clientes.view" },
      { href: "/metas/processos", label: "Metas", icon: "Target", permission: "clientes.view" },
      { href: "/comercial/meu-resumo", label: "Meu resumo do dia", icon: "ClipboardList", permission: "clientes.view" },
      { href: "/administrativo/habilitacoes", label: "Habilitações por mês", icon: "CalendarCheck", permission: "clientes.ver_todos" },
      { href: "/administrativo/inconsistencias", label: "Inconsistências", icon: "ShieldAlert", permission: "clientes.ver_todos" },
      { href: "/relatorios/trabalho", label: "Relatório de trabalho", icon: "FileSpreadsheet", permission: "clientes.view" },
      { href: "/relatorios/assessores", label: "Relatório por assessor", icon: "FileBarChart", permission: "clientes.ver_todos" },
      { href: "/relatorios/equipe", label: "Relatório da equipe", icon: "Users", permission: "metas.ver_equipe" },
      { href: "/rotas", label: "Rotas", icon: "Route", permission: "rotas.ver" },
      { href: "/rotas/mapa", label: "Mapa do campo", icon: "Map", permission: "rotas.ver" },
      { href: "/rotas/despesas", label: "Despesas de rota", icon: "Receipt", permission: "despesas.aprovar" },
      { href: "/rotas/veiculos", label: "Veículos e combustível", icon: "Car", permission: "rotas.definir" },
      { href: "/leads", label: "Leads", icon: "UserPlus", permission: "leads.distribuir" },
      { href: "/whatsapp", label: "WhatsApp", icon: "MessageCircle", permission: "whatsapp.atender" },
      { href: "/whatsapp/campanhas", label: "Campanhas de WhatsApp", icon: "Megaphone", permission: "whatsapp.campanhas" },
      { href: "/whatsapp/metricas", label: "Métricas de atendimento", icon: "PieChart", permission: "whatsapp.supervisionar" },
      { href: "/clientes", label: "Clientes", icon: "Users", permission: "clientes.view" },
      { href: "/atendimentos", label: "Atendimentos", icon: "MessagesSquare", permission: "atendimentos.view" },
      { href: "/documentos", label: "Documentos", icon: "FolderOpen" },
      { href: "/modelos", label: "Modelos de documentos", icon: "FileSignature", permission: "modelos.view" },
    ],
  },
  {
    label: "Jurídico",
    area: "juridico",
    items: [
      { href: "/juridico", label: "Painel jurídico", icon: "Scale", permission: "processos.view" },
      { href: "/processos", label: "Processos", icon: "Gavel", permission: "processos.view" },
      { href: "/publicacoes", label: "Publicações", icon: "Newspaper", permission: "publicacoes.view" },
      { href: "/prazos", label: "Prazos", icon: "AlarmClock", permission: "processos.view" },
      { href: "/audiencias", label: "Audiências", icon: "CalendarClock", permission: "processos.view" },
      { href: "/atendimentos", label: "Atendimentos", icon: "MessagesSquare", permission: "atendimentos.view" },
      { href: "/clientes", label: "Clientes", icon: "Users", permission: "clientes.view" },
      { href: "/contratos", label: "Contratos de honorários", icon: "FileText", permission: "contratos.view" },
      { href: "/horas", label: "Controle de horas", icon: "Timer", permission: "horas.lancar" },
      { href: "/modelos", label: "Modelos de documentos", icon: "FileSignature", permission: "modelos.view" },
      { href: "/documentos", label: "Documentos", icon: "FolderOpen" },
    ],
  },
  {
    label: "RH",
    area: "rh",
    items: [
      { href: "/rh", label: "Funcionários", icon: "IdCard", permission: "rh.funcionarios.ver" },
      { href: "/ponto?tab=aprovacoes", label: "Gestão do ponto", icon: "CalendarCheck", permission: "ponto.gerir" },
      { href: "/rh/folha", label: "Pré-folha", icon: "FileSpreadsheet", permission: "folha.gerir" },
      { href: "/departamentos", label: "Departamentos", icon: "Building2", permission: "departamentos.view" },
    ],
  },
  {
    label: "Financeiro",
    area: "financeiro",
    items: [
      { href: "/financeiro", label: "Financeiro", icon: "Wallet", permission: "financeiro.view" },
      { href: "/financeiro/gestao", label: "Aprovações e conciliação", icon: "Banknote", permission: "financeiro.view" },
      { href: "/financeiro/relatorios", label: "DRE e fluxo de caixa", icon: "FileBarChart", permission: "financeiro.view" },
      { href: "/contratos", label: "Contratos de honorários", icon: "FileText", permission: "contratos.view" },
      { href: "/comissoes", label: "Comissões", icon: "BadgePercent", permission: "comissoes.view" },
      { href: "/horas", label: "Controle de horas", icon: "Timer", permission: "horas.lancar" },
      { href: "/relatorios", label: "Relatórios", icon: "BarChart3", permission: "relatorios.view" },
      { href: "/relatorios/mensal", label: "Relatório mensal", icon: "FileBarChart", permission: "relatorios.view" },
      { href: "/relatorios/operacional", label: "Relatório operacional", icon: "PieChart", permission: "relatorios.view" },
    ],
  },
  {
    label: "Sistema",
    items: [
      { href: "/acessos", label: "Acessos", icon: "KeyRound", master: true },
      { href: "/auditoria", label: "Auditoria", icon: "History", permission: "auditoria.view" },
      { href: "/lixeira", label: "Lixeira", icon: "Trash2", permission: "lixeira.gerir" },
      { href: "/whatsapp/configuracao", label: "WhatsApp e Lead Ads", icon: "MessageCircle", permission: "whatsapp.configurar" },
      { href: "/departamentos", label: "Departamentos", icon: "Building2", permission: "departamentos.manage" },
      { href: "/configuracoes", label: "Configurações", icon: "Settings" },
      { href: "/plataforma", label: "Plataforma", icon: "Globe", plataforma: true },
    ],
  },
];

const NAV: NavGroup[] = ALL_NAV.map((g) => ({ ...g, items: g.items.filter((i) => !EM_CONSTRUCAO.has(i.href)) }));

interface Acesso {
  permissoes?: readonly string[];
  admin_master?: boolean;
}

/** Itens visíveis para o usuário (permissão, master, plataforma). */
function itemVisivel(i: NavItem, acesso: Acesso, plataformaAdmin: boolean) {
  if (i.plataforma) return plataformaAdmin;
  if (i.master) return !!acesso.admin_master;
  return !i.permission || !!acesso.permissoes?.includes(i.permission);
}

/** Grupos do menu para a área ativa (ou todas as áreas do usuário, se nenhuma foi escolhida). */
export function menuDaArea(acesso: Acesso, areas: readonly Area[], areaAtiva: Area | null, plataformaAdmin: boolean): NavGroup[] {
  const vistos = new Set<string>(); // o mesmo link em várias áreas aparece uma vez só
  return NAV.filter((g) => !g.area || (areaAtiva ? g.area === areaAtiva : areas.includes(g.area)))
    .map((g) => ({ ...g, items: g.items.filter((i) => itemVisivel(i, acesso, plataformaAdmin) && !vistos.has(i.href) && !!vistos.add(i.href)) }))
    .filter((g) => g.items.length > 0);
}
