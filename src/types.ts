export type PapelUsuario = 'admin' | 'colaborador';

export type RegimeTributario =
  | 'simples_nacional'
  | 'lucro_presumido'
  | 'lucro_real'
  | 'indefinido';

export type StatusObrigacao = 'pendente' | 'em_andamento' | 'enviado' | 'dispensado';

export type CategoriaRegra = 'trabalhista' | 'federal' | 'simples' | 'anual';

export type CategoriaAba =
  | 'simples_nacional'
  | 'dms'
  | 'folha_pagamento'
  | 'pis_cofins'
  | 'irpj_csll'
  | 'sped_icms'
  | 'efd_contribuicoes'
  | 'outras';

export type ExtensaoDocumento =
  | 'pdf'
  | 'jpg'
  | 'jpeg'
  | 'png'
  | 'xml'
  | 'xls'
  | 'xlsx'
  | 'doc'
  | 'docx';

export type PeriodicidadeRegra =
  | 'mensal'
  | 'trimestral'
  | 'anual'
  | 'decimo_terceiro_1'
  | 'decimo_terceiro_2';

export type TipoDiaRegra =
  | 'dia_fixo'
  | 'dia_util_fiscal'
  | 'dia_util_salario_com_sabado'
  | 'ultimo_dia_util';

export type AjusteDiaNaoUtil = 'antecipa' | 'posterga' | 'mantem';

export type EsferaFeriado = 'nacional' | 'estadual' | 'municipal';

export type CriterioPerfil =
  | 'temEmpregados'
  | 'temProLabore'
  | 'entregaEfdReinf'
  | 'obrigaEcd'
  | 'declaraDms'
  | 'declaraSpedIcms'
  | 'temEmpregados_ou_proLabore'
  | 'dctfweb_aplicavel';

export interface StaffMember {
  uid: string;
  nome: string;
  papel: PapelUsuario;
  ativo: boolean;
  memberUids: string[];
}

export interface MemberPrivate {
  uid: string;
  email: string;
  nome: string;
  papel: PapelUsuario;
  ativo: boolean;
  adminUids: string[];
}

export interface OfficeInvite {
  id: string;
  email: string;
  nome: string;
  papel: PapelUsuario;
  ativo: boolean;
  adminUids: string[];
  createdBy: string;
}

export interface Cliente {
  id: string;
  razaoSocial: string;
  cnpj: string;
  regime: RegimeTributario;
  temEmpregados: boolean;
  temProLabore: boolean;
  entregaEfdReinf: boolean;
  obrigaEcd: boolean;
  declaraDms?: boolean;
  declaraSpedIcms?: boolean;
  responsavelId: string;
  responsavelNome: string;
  ativo: boolean;
  observacoes: string;
  memberUids: string[];
  createdBy: string;
}

export interface Obrigacao {
  id: string;
  clienteId: string;
  clienteNome: string;
  clienteCnpj: string;
  regime: RegimeTributario;
  competencia: string;
  tipo: 'recorrente' | 'avulsa';
  codigoRegra: string;
  nome: string;
  categoriaAba?: CategoriaAba;
  vencimentoOriginal: string;
  vencimentoAtual: string;
  vencimentoEditadoManual: boolean;
  status: StatusObrigacao;
  dataEnvio: string;
  recibo: string;
  observacao: string;
  responsavelId: string;
  responsavelNome: string;
  criadoPorUid?: string;
  criadoPorNome?: string;
  criadoEmIso?: string;
  concluidoPorUid?: string;
  concluidoPorNome?: string;
  dataConclusao?: string;
  alteradoPorUid: string;
  alteradoPorNome: string;
  alteradoEmIso?: string;
  memberUids: string[];
}

export interface DocumentoObrigacao {
  id: string;
  obrigacaoId: string;
  clienteId: string;
  clienteNome: string;
  clienteCnpj: string;
  competencia: string;
  categoriaAba: CategoriaAba;
  nomeArquivo: string;
  extensao: ExtensaoDocumento;
  mimeType: string;
  tamanhoBytes: number;
  totalPartes: number;
  enviadoPorUid: string;
  enviadoPorNome: string;
  enviadoEmIso: string;
  memberUids: string[];
}

export interface RegraObrigacao {
  id: string;
  codigo: string;
  nome: string;
  categoria: CategoriaRegra;
  periodicidade: PeriodicidadeRegra;
  regimes: RegimeTributario[];
  criteriosPerfil: CriterioPerfil[];
  tipoDia: TipoDiaRegra;
  diaReferencia: number;
  mesesOffset: number;
  mesFixoEntrega: number;
  ajusteDiaNaoUtil: AjusteDiaNaoUtil;
  baseLegal: string;
  ativo: boolean;
  memberUids: string[];
}

export interface Feriado {
  id: string;
  data: string;
  nome: string;
  esfera: EsferaFeriado;
  recorrenteAnual: boolean;
  ativo: boolean;
  memberUids: string[];
}

export interface AuditoriaLog {
  id: string;
  entidade: 'obrigacao' | 'cliente' | 'regra' | 'feriado' | 'equipe' | 'backup' | 'documento';
  entidadeId: string;
  acao: string;
  resumo: string;
  autorUid: string;
  autorNome: string;
  memberUids: string[];
  createdAt?: unknown;
}
