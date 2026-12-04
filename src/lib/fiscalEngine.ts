import type {
  Cliente,
  CriterioPerfil,
  DocumentoObrigacao,
  Feriado,
  Obrigacao,
  RegimeTributario,
  RegraObrigacao,
  StatusObrigacao,
} from '../types';

export const FUSO_BR = 'America/Sao_Paulo';

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseIsoDate(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function formatarDataBR(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '—';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function parseDataBRParaIso(brDate: string): string | null {
  const trimmed = brDate.trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  return toIsoDate(year, month, day);
}

export function formatarCompetenciaBR(competencia: string): string {
  if (/^\d{4}-\d{2}$/.test(competencia)) {
    const [y, m] = competencia.split('-');
    return `${m}/${y}`;
  }
  return competencia;
}

export function normalizarRegimeCliente(regime: string | undefined): RegimeTributario {
  if (regime === 'simples_nacional' || regime === 'lucro_presumido' || regime === 'lucro_real') {
    return regime;
  }
  return 'indefinido';
}

export function formatarRegimeBR(
  regime: RegimeTributario | string | undefined,
  compacto = false
): string {
  const norm = normalizarRegimeCliente(regime);
  if (norm === 'simples_nacional') return compacto ? 'Simples' : 'Simples Nacional';
  if (norm === 'lucro_presumido') return compacto ? 'Presumido' : 'Lucro Presumido';
  if (norm === 'lucro_real') return 'Lucro Real';
  return compacto ? 'Indefinido' : 'Indefinido (Revisar)';
}

export function chaveUnicaObrigacao(codigoRegra: string): string {
  const cod = (codigoRegra || '').trim().toUpperCase();
  if (cod === 'PGDAS_D' || cod === 'DAS' || cod === 'PGDAS_D_DAS') {
    return 'PGDAS_D_DAS';
  }
  return cod;
}

export function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_BR,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function competenciaAtualSaoPaulo(): string {
  return hojeSaoPaulo().slice(0, 7);
}

export function competenciaAnterior(competencia: string): string {
  const [y, m] = competencia.split('-').map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${pad2(m - 1)}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function dayOfWeek(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Dom .. 6=Sáb
}

export function addMonths(year: number, month: number, offset: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + offset;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  return { year: nextYear, month: nextMonth };
}

export function addDaysIso(iso: string, delta: number): string {
  const { year, month, day } = parseIsoDate(iso);
  const dt = new Date(Date.UTC(year, month - 1, day + delta));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function diferencaDiasIso(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86_400_000);
}

export function isFeriado(isoDate: string, feriados: Pick<Feriado, 'data' | 'recorrenteAnual' | 'ativo'>[]): boolean {
  const mmdd = isoDate.slice(5);
  return feriados.some((f) => {
    if (!f.ativo) return false;
    if (f.data === isoDate) return true;
    return f.recorrenteAnual && f.data.slice(5) === mmdd;
  });
}

export function isDiaUtilFiscal(isoDate: string, feriados: Pick<Feriado, 'data' | 'recorrenteAnual' | 'ativo'>[]): boolean {
  const { year, month, day } = parseIsoDate(isoDate);
  const dow = dayOfWeek(year, month, day);
  if (dow === 0 || dow === 6) return false;
  return !isFeriado(isoDate, feriados);
}

export function isDiaUtilSalario(isoDate: string, feriados: Pick<Feriado, 'data' | 'recorrenteAnual' | 'ativo'>[]): boolean {
  const { year, month, day } = parseIsoDate(isoDate);
  const dow = dayOfWeek(year, month, day);
  if (dow === 0) return false; // Sábado conta! Apenas domingo e feriados não contam.
  return !isFeriado(isoDate, feriados);
}

export function calcularDataNoMes(
  targetYear: number,
  targetMonth: number,
  regra: Pick<RegraObrigacao, 'tipoDia' | 'diaReferencia' | 'ajusteDiaNaoUtil'>,
  feriados: Pick<Feriado, 'data' | 'recorrenteAnual' | 'ativo'>[]
): string {
  const maxDay = daysInMonth(targetYear, targetMonth);

  if (regra.tipoDia === 'ultimo_dia_util') {
    for (let d = maxDay; d >= 1; d--) {
      const candidate = toIsoDate(targetYear, targetMonth, d);
      if (isDiaUtilFiscal(candidate, feriados)) {
        return candidate;
      }
    }
    return toIsoDate(targetYear, targetMonth, maxDay);
  }

  if (regra.tipoDia === 'dia_util_fiscal') {
    const alvo = Math.max(1, regra.diaReferencia);
    let count = 0;
    for (let d = 1; d <= maxDay; d++) {
      const candidate = toIsoDate(targetYear, targetMonth, d);
      if (isDiaUtilFiscal(candidate, feriados)) {
        count++;
        if (count === alvo) return candidate;
      }
    }
    return calcularDataNoMes(targetYear, targetMonth, { ...regra, tipoDia: 'ultimo_dia_util' }, feriados);
  }

  if (regra.tipoDia === 'dia_util_salario_com_sabado') {
    const alvo = Math.max(1, regra.diaReferencia);
    let count = 0;
    for (let d = 1; d <= maxDay; d++) {
      const candidate = toIsoDate(targetYear, targetMonth, d);
      if (isDiaUtilSalario(candidate, feriados)) {
        count++;
        if (count === alvo) return candidate;
      }
    }
    return toIsoDate(targetYear, targetMonth, maxDay);
  }

  // tipoDia === 'dia_fixo'
  const clampedDay = Math.min(Math.max(1, regra.diaReferencia), maxDay);
  let base = toIsoDate(targetYear, targetMonth, clampedDay);

  if (regra.ajusteDiaNaoUtil === 'mantem' || isDiaUtilFiscal(base, feriados)) {
    return base;
  }

  const step = regra.ajusteDiaNaoUtil === 'antecipa' ? -1 : 1;
  let guard = 0;
  while (!isDiaUtilFiscal(base, feriados) && guard < 15) {
    base = addDaysIso(base, step);
    guard++;
  }
  return base;
}

export function regraAplicaNaCompetencia(
  regra: Pick<RegraObrigacao, 'periodicidade' | 'mesFixoEntrega' | 'ativo'>,
  competenciaMensal: string // YYYY-MM
): { aplica: boolean; competenciaRegistro: string; anoEntrega: number; mesEntrega: number } {
  if (!regra.ativo) {
    return { aplica: false, competenciaRegistro: competenciaMensal, anoEntrega: 0, mesEntrega: 0 };
  }
  const [yStr, mStr] = competenciaMensal.split('-');
  const year = Number(yStr);
  const month = Number(mStr);

  if (regra.periodicidade === 'mensal') {
    return { aplica: true, competenciaRegistro: competenciaMensal, anoEntrega: year, mesEntrega: month };
  }

  if (regra.periodicidade === 'trimestral') {
    if (![3, 6, 9, 12].includes(month)) {
      return { aplica: false, competenciaRegistro: competenciaMensal, anoEntrega: 0, mesEntrega: 0 };
    }
    const quarter = Math.ceil(month / 3);
    return { aplica: true, competenciaRegistro: `${year}-Q${quarter}`, anoEntrega: year, mesEntrega: month };
  }

  if (regra.periodicidade === 'anual') {
    if (month !== regra.mesFixoEntrega) {
      return { aplica: false, competenciaRegistro: competenciaMensal, anoEntrega: 0, mesEntrega: 0 };
    }
    // Obrigações anuais entregues no ano seguinte referem-se ao ano-calendário anterior
    return { aplica: true, competenciaRegistro: String(year - 1), anoEntrega: year, mesEntrega: month };
  }

  if (regra.periodicidade === 'decimo_terceiro_1') {
    if (month !== (regra.mesFixoEntrega || 11)) {
      return { aplica: false, competenciaRegistro: competenciaMensal, anoEntrega: 0, mesEntrega: 0 };
    }
    return { aplica: true, competenciaRegistro: `${year}-11`, anoEntrega: year, mesEntrega: month };
  }

  if (regra.periodicidade === 'decimo_terceiro_2') {
    if (month !== (regra.mesFixoEntrega || 12)) {
      return { aplica: false, competenciaRegistro: competenciaMensal, anoEntrega: 0, mesEntrega: 0 };
    }
    return { aplica: true, competenciaRegistro: `${year}-12`, anoEntrega: year, mesEntrega: month };
  }

  return { aplica: false, competenciaRegistro: competenciaMensal, anoEntrega: 0, mesEntrega: 0 };
}

export function calcularVencimentoRegra(
  regra: Pick<
    RegraObrigacao,
    'periodicidade' | 'tipoDia' | 'diaReferencia' | 'mesesOffset' | 'mesFixoEntrega' | 'ajusteDiaNaoUtil' | 'ativo'
  >,
  competenciaMensal: string,
  feriados: Pick<Feriado, 'data' | 'recorrenteAnual' | 'ativo'>[]
): { competenciaRegistro: string; vencimento: string } | null {
  const info = regraAplicaNaCompetencia(regra, competenciaMensal);
  if (!info.aplica) return null;

  const { year: targetYear, month: targetMonth } = addMonths(
    info.anoEntrega,
    info.mesEntrega,
    regra.mesesOffset
  );

  const vencimento = calcularDataNoMes(targetYear, targetMonth, regra, feriados);
  return {
    competenciaRegistro: info.competenciaRegistro,
    vencimento,
  };
}

export function clienteDeclaraDms(
  cliente?: Pick<Cliente, 'declaraDms'> | null
): boolean {
  const val = cliente?.declaraDms as unknown;
  if (val === true) return true;
  if (typeof val === 'string') {
    const norm = val.trim().toLowerCase();
    return norm === 'true' || norm === 'sim' || norm === 's' || norm === '1';
  }
  return false;
}

export function clienteDeclaraSpedIcms(
  cliente?: Pick<Cliente, 'declaraSpedIcms'> | null
): boolean {
  const val = cliente?.declaraSpedIcms as unknown;
  if (val === true) return true;
  if (typeof val === 'string') {
    const norm = val.trim().toLowerCase();
    return norm === 'true' || norm === 'sim' || norm === 's' || norm === '1';
  }
  return false;
}

export function clienteAtendeCriterio(cliente: Cliente, criterio: CriterioPerfil): boolean {
  const regime = normalizarRegimeCliente(cliente.regime);
  switch (criterio) {
    case 'temEmpregados':
      return Boolean(cliente.temEmpregados);
    case 'temProLabore':
      return Boolean(cliente.temProLabore);
    case 'entregaEfdReinf':
      return Boolean(cliente.entregaEfdReinf);
    case 'obrigaEcd':
      return Boolean(cliente.obrigaEcd || regime === 'lucro_real');
    case 'declaraDms':
      return clienteDeclaraDms(cliente);
    case 'declaraSpedIcms':
      return clienteDeclaraSpedIcms(cliente);
    case 'temEmpregados_ou_proLabore':
      return Boolean(cliente.temEmpregados || cliente.temProLabore);
    case 'dctfweb_aplicavel':
      return (
        regime === 'lucro_presumido' ||
        regime === 'lucro_real' ||
        Boolean(cliente.temEmpregados) ||
        Boolean(cliente.temProLabore) ||
        Boolean(cliente.entregaEfdReinf)
      );
    default:
      return false;
  }
}

const CODIGOS_REGRA_SIMPLES_EXCLUSIVO = new Set(['PGDAS_D', 'DAS', 'PGDAS_D_DAS', 'DEFIS']);
const CODIGOS_REGRA_PRESUMIDO_REAL_EXCLUSIVO = new Set([
  'PIS_COFINS',
  'EFD_CONTRIBUICOES',
  'IRPJ_CSLL_TRIM',
  'ECD',
  'ECF',
]);

export function clienteElegivelRegra(cliente: Cliente, regra: RegraObrigacao): boolean {
  if (!cliente.ativo || !regra.ativo) return false;
  const regime = normalizarRegimeCliente(cliente.regime);
  const cod = (regra.codigo || '').trim().toUpperCase();

  // Trava absoluta de regime: nunca gerar obrigação exclusiva para outro regime,
  // mesmo se uma regra no banco tiver sido editada ou importada incorretamente.
  if (CODIGOS_REGRA_SIMPLES_EXCLUSIVO.has(cod) || regra.categoria === 'simples') {
    if (regime !== 'simples_nacional') return false;
  }
  if (CODIGOS_REGRA_PRESUMIDO_REAL_EXCLUSIVO.has(cod)) {
    if (regime !== 'lucro_presumido' && regime !== 'lucro_real') return false;
  }

  if (regime === 'indefinido') {
    // Se o regime estiver vazio/indefinido, NUNCA gerar obrigações exclusivas de um regime.
    // Somente obrigações universais aos 3 regimes e explicitamente marcadas no perfil do cliente.
    const universal =
      regra.regimes.includes('simples_nacional') &&
      regra.regimes.includes('lucro_presumido') &&
      regra.regimes.includes('lucro_real');
    if (!universal) return false;
    if (!regra.criteriosPerfil || regra.criteriosPerfil.length === 0) return false;
    return regra.criteriosPerfil.every((c) => clienteAtendeCriterio(cliente, c));
  }

  if (!regra.regimes.includes(regime)) return false;
  if (!regra.criteriosPerfil || regra.criteriosPerfil.length === 0) return true;
  return regra.criteriosPerfil.every((c) => clienteAtendeCriterio(cliente, c));
}

export function gerarIdDeterministicoObrigacao(
  clienteId: string,
  competenciaRegistro: string,
  codigoRegra: string
): string {
  const safeComp = competenciaRegistro.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeCode = chaveUnicaObrigacao(codigoRegra).replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${clienteId}__${safeComp}__${safeCode}`.slice(0, 128);
}

export interface PlanoGeracaoObrigacoes {
  novas: Array<{ id: string; data: Omit<Obrigacao, 'id'> }>;
  ignoradasExistentes: number;
  clientesComRegimeIndefinido: Cliente[];
}

export function agoraIsoSaoPaulo(): string {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: FUSO_BR,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date());
  return parts.replace(' ', 'T');
}

export function formatarDataHoraBR(isoDateTime?: string): string {
  if (!isoDateTime) return '—';
  const [datePart, timePart] = isoDateTime.split('T');
  const dataBr = formatarDataBR(datePart);
  if (dataBr === '—') return '—';
  if (!timePart) return dataBr;
  return `${dataBr} ${timePart.slice(0, 5)}`;
}

export interface CategoriaAbaInfo {
  id: Exclude<import('../types').CategoriaAba, 'outras'>;
  label: string;
  titulo: string;
  descricao: string;
  tarefaPadrao: string;
}

export const CATEGORIAS_ABAS: CategoriaAbaInfo[] = [
  {
    id: 'simples_nacional',
    label: 'Simples Nacional',
    titulo: 'Simples Nacional',
    descricao: 'PGDAS-D / DAS, DEFIS e demais obrigações vinculadas ao regime do Simples Nacional.',
    tarefaPadrao: 'PGDAS-D / DAS',
  },
  {
    id: 'dms',
    label: 'DMS',
    titulo: 'DMS — Declaração Municipal de Serviços',
    descricao: 'Declarações municipais de serviços prestados e tomados, por cliente e competência.',
    tarefaPadrao: 'DMS (Declaração Municipal de Serviços)',
  },
  {
    id: 'folha_pagamento',
    label: 'Folha de Pagamento',
    titulo: 'Folha de Pagamento e Encargos',
    descricao: 'Folha mensal, complementar, pró-labore, eSocial, FGTS Digital, INSS/IRRF e 13º salário.',
    tarefaPadrao: 'Folha de Pagamento / Recibos',
  },
  {
    id: 'pis_cofins',
    label: 'PIS e COFINS',
    titulo: 'PIS e COFINS',
    descricao: 'Apurações, guias DARF e comprovantes de pagamento de PIS e COFINS.',
    tarefaPadrao: 'DARF PIS / COFINS',
  },
  {
    id: 'irpj_csll',
    label: 'Impostos IRPJ e CSLL',
    titulo: 'Impostos IRPJ e CSLL',
    descricao: 'Apurações trimestrais ou mensais, declarações e guias DARF de IRPJ e CSLL.',
    tarefaPadrao: 'DARF IRPJ / CSLL',
  },
  {
    id: 'sped_icms',
    label: 'SPED e ICMS',
    titulo: 'SPED Fiscal e ICMS',
    descricao: 'EFD-ICMS/IPI (SPED Fiscal), GIA, DIFAL, guias de ICMS, arquivos transmitidos e recibos.',
    tarefaPadrao: 'SPED Fiscal (EFD-ICMS/IPI)',
  },
  {
    id: 'efd_contribuicoes',
    label: 'EFD Contribuições',
    titulo: 'EFD-Contribuições',
    descricao: 'Escrituração digital de PIS/COFINS, arquivos transmitidos, recibos e comprovantes.',
    tarefaPadrao: 'EFD-Contribuições',
  },
];

export const NOME_CATEGORIA_ABA: Record<import('../types').CategoriaAba, string> = {
  simples_nacional: 'Simples Nacional',
  dms: 'DMS',
  folha_pagamento: 'Folha de Pagamento',
  pis_cofins: 'PIS e COFINS',
  irpj_csll: 'Impostos IRPJ e CSLL',
  sped_icms: 'SPED e ICMS',
  efd_contribuicoes: 'EFD Contribuições',
  outras: 'Outras',
};

export function isObrigacaoDms(
  ob: Pick<Obrigacao, 'categoriaAba' | 'codigoRegra' | 'nome'>
): boolean {
  const cod = (ob.codigoRegra || '').trim().toUpperCase();
  const nome = (ob.nome || '').trim().toLowerCase();
  return (
    ob.categoriaAba === 'dms' ||
    cod === 'DMS' ||
    nome.includes('dms') ||
    nome.includes('declaração municipal') ||
    nome.includes('declaracao municipal')
  );
}

export function classificarCategoriaObrigacao(
  ob: Pick<Obrigacao, 'categoriaAba' | 'codigoRegra' | 'nome' | 'regime'>,
  regimeClienteAtual?: RegimeTributario,
  declaraDmsClienteAtual?: boolean
): import('../types').CategoriaAba {
  const regimeEfetivo = normalizarRegimeCliente(regimeClienteAtual ?? ob.regime);

  if (ob.categoriaAba) {
    // Impede que empresa fora do Simples Nacional continue listada na aba Simples Nacional
    if (ob.categoriaAba === 'simples_nacional' && regimeEfetivo !== 'simples_nacional') {
      return 'outras';
    }
    // Impede que empresa sem DMS no cadastro continue listada na aba DMS
    if (ob.categoriaAba === 'dms' && declaraDmsClienteAtual === false) {
      return 'outras';
    }
    return ob.categoriaAba;
  }

  const cod = (ob.codigoRegra || '').toUpperCase();
  const nome = (ob.nome || '').toLowerCase();

  if (
    cod === 'DMS' ||
    nome.includes('dms') ||
    nome.includes('declaração municipal') ||
    nome.includes('declaracao municipal')
  ) {
    return declaraDmsClienteAtual === false ? 'outras' : 'dms';
  }

  if (
    cod === 'EFD_CONTRIBUICOES' ||
    nome.includes('efd-contribui') ||
    nome.includes('efd contribui')
  ) {
    return 'efd_contribuicoes';
  }

  if (
    cod === 'SPED_FISCAL' ||
    cod === 'ICMS' ||
    nome.includes('sped') ||
    nome.includes('efd-icms') ||
    nome.includes('efd icms') ||
    nome.includes('icms') ||
    nome.includes('difal') ||
    nome.includes('gia')
  ) {
    return 'sped_icms';
  }

  if (
    cod === 'SALARIOS' ||
    cod === 'ESOCIAL' ||
    cod === 'FGTS_DIGITAL' ||
    cod === 'DARF_INSS_IRRF' ||
    cod === 'DECIMO_TERCEIRO_1' ||
    cod === 'DECIMO_TERCEIRO_2' ||
    cod === 'DCTFWEB_13' ||
    nome.includes('folha') ||
    nome.includes('salário') ||
    nome.includes('salario') ||
    nome.includes('pró-labore') ||
    nome.includes('pro-labore') ||
    nome.includes('pro labore') ||
    nome.includes('fgts') ||
    nome.includes('esocial') ||
    nome.includes('13º') ||
    nome.includes('inss')
  ) {
    return 'folha_pagamento';
  }

  if (cod === 'PIS_COFINS' || nome.includes('pis') || nome.includes('cofins')) {
    return 'pis_cofins';
  }

  if (cod === 'IRPJ_CSLL_TRIM' || nome.includes('irpj') || nome.includes('csll')) {
    return 'irpj_csll';
  }

  if (
    cod === 'PGDAS_D_DAS' ||
    cod === 'PGDAS_D' ||
    cod === 'DAS' ||
    cod === 'DEFIS' ||
    cod === 'SIMPLES_NACIONAL' ||
    nome.includes('pgdas') ||
    nome.includes('defis') ||
    (regimeEfetivo === 'simples_nacional' && !nome.includes('dctfweb') && !nome.includes('reinf'))
  ) {
    return regimeEfetivo === 'simples_nacional' ? 'simples_nacional' : 'outras';
  }

  return 'outras';
}

export function planejarGeracaoMensal(params: {
  competenciaMensal: string; // YYYY-MM
  clientes: Cliente[];
  regras: RegraObrigacao[];
  feriados: Feriado[];
  obrigacoesExistentesIds: Set<string>;
  obrigacoesExistentes?: Array<
    Pick<Obrigacao, 'id' | 'clienteId' | 'competencia' | 'codigoRegra'>
  >;
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): PlanoGeracaoObrigacoes {
  const {
    competenciaMensal,
    clientes,
    regras,
    feriados,
    obrigacoesExistentesIds,
    obrigacoesExistentes,
    autorUid,
    autorNome,
    memberUids,
  } = params;

  const novas: Array<{ id: string; data: Omit<Obrigacao, 'id'> }> = [];
  const clientesComRegimeIndefinido: Cliente[] = [];
  let ignoradasExistentes = 0;
  const agoraIso = agoraIsoSaoPaulo();
  const safeMemberUids = Array.from(new Set([autorUid, ...memberUids])).slice(0, 10);
  const safeAutorNome =
    (autorNome || '').trim().length >= 2
      ? autorNome.trim().slice(0, 120)
      : 'Usuário Contábil';

  const chavesExistentes = new Set<string>();
  if (obrigacoesExistentes) {
    for (const ob of obrigacoesExistentes) {
      chavesExistentes.add(
        `${ob.clienteId}__${ob.competencia}__${chaveUnicaObrigacao(ob.codigoRegra)}`
      );
    }
  }
  const chavesPlanejadasNoLote = new Set<string>();

  for (const cliente of clientes) {
    if (!cliente.ativo) continue;

    const regimeCliente = normalizarRegimeCliente(cliente.regime);
    if (regimeCliente === 'indefinido') {
      clientesComRegimeIndefinido.push(cliente);
    }

    const safeClienteNome =
      (cliente.razaoSocial || '').trim().length >= 2
        ? cliente.razaoSocial.trim().slice(0, 180)
        : 'Cliente';
    const safeClienteCnpj = (cliente.cnpj || '').trim().slice(0, 18);
    const safeRespId = (cliente.responsavelId || autorUid).trim().slice(0, 128);
    const safeRespNome =
      (cliente.responsavelNome || '').trim().length >= 2
        ? cliente.responsavelNome.trim().slice(0, 120)
        : safeAutorNome;

    for (const regra of regras) {
      if (!clienteElegivelRegra(cliente, regra)) continue;

      const calc = calcularVencimentoRegra(regra, competenciaMensal, feriados);
      if (!calc) continue;

      const codigoCanonico = chaveUnicaObrigacao(regra.codigo);
      const id = gerarIdDeterministicoObrigacao(
        cliente.id,
        calc.competenciaRegistro,
        codigoCanonico
      );
      const chaveUnica = `${cliente.id}__${calc.competenciaRegistro}__${codigoCanonico}`;

      if (chavesPlanejadasNoLote.has(chaveUnica)) {
        // Evita gerar PGDAS-D e DAS em duplicidade caso a base ainda tenha regras legadas
        continue;
      }

      if (obrigacoesExistentesIds.has(id) || chavesExistentes.has(chaveUnica)) {
        ignoradasExistentes++;
        chavesPlanejadasNoLote.add(chaveUnica);
        continue;
      }

      chavesPlanejadasNoLote.add(chaveUnica);

      const nomeCanonico =
        codigoCanonico === 'PGDAS_D_DAS'
          ? 'PGDAS-D / DAS'
          : (regra.nome || '').trim().length >= 2
            ? regra.nome.trim().slice(0, 140)
            : codigoCanonico.slice(0, 140);

      const categoriaAba = classificarCategoriaObrigacao({
        codigoRegra: codigoCanonico,
        nome: nomeCanonico,
        regime: regimeCliente,
      });

      novas.push({
        id,
        data: {
          clienteId: cliente.id,
          clienteNome: safeClienteNome,
          clienteCnpj: safeClienteCnpj,
          regime: regimeCliente,
          competencia: calc.competenciaRegistro.slice(0, 12),
          tipo: 'recorrente',
          codigoRegra: codigoCanonico.slice(0, 64),
          nome: nomeCanonico,
          categoriaAba,
          vencimentoOriginal: calc.vencimento,
          vencimentoAtual: calc.vencimento,
          vencimentoEditadoManual: false,
          status: 'pendente',
          dataEnvio: '',
          recibo: '',
          observacao: '',
          responsavelId: safeRespId,
          responsavelNome: safeRespNome,
          criadoPorUid: autorUid,
          criadoPorNome: safeAutorNome,
          criadoEmIso: agoraIso,
          concluidoPorUid: '',
          concluidoPorNome: '',
          dataConclusao: '',
          alteradoPorUid: autorUid,
          alteradoPorNome: safeAutorNome,
          alteradoEmIso: agoraIso,
          memberUids: safeMemberUids,
        },
      });
    }
  }

  return { novas, ignoradasExistentes, clientesComRegimeIndefinido };
}

export type ClassificacaoPrazo = 'atrasada' | 'vencendo_5_dias' | 'no_prazo' | 'enviada' | 'dispensada';

export function classificarObrigacao(
  obrigacao: Pick<Obrigacao, 'status' | 'vencimentoAtual'>,
  referenciaHojeIso: string = hojeSaoPaulo()
): ClassificacaoPrazo {
  if (obrigacao.status === 'enviado') return 'enviada';
  if (obrigacao.status === 'dispensado') return 'dispensada';

  const diasRestantes = diferencaDiasIso(referenciaHojeIso, obrigacao.vencimentoAtual);
  if (diasRestantes < 0) return 'atrasada';
  if (diasRestantes <= 5) return 'vencendo_5_dias';
  return 'no_prazo';
}

export function resumirDistribuicaoCategorias(
  itens: Array<Pick<Obrigacao, 'categoriaAba' | 'codigoRegra' | 'nome' | 'regime'>>
): Array<{ id: Exclude<import('../types').CategoriaAba, 'outras'>; label: string; count: number }> {
  const counts = new Map<Exclude<import('../types').CategoriaAba, 'outras'>, number>();
  for (const cat of CATEGORIAS_ABAS) {
    counts.set(cat.id, 0);
  }
  for (const item of itens) {
    const cat = classificarCategoriaObrigacao(item);
    if (cat !== 'outras') {
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
  }
  return CATEGORIAS_ABAS.map((cat) => ({
    id: cat.id,
    label: cat.label,
    count: counts.get(cat.id) || 0,
  }));
}

export interface ConsolidacaoPgdasDas {
  cliente: Cliente;
  competencia: string;
  destinoId: string;
  destinoExiste: boolean;
  destinoPayload: Omit<Obrigacao, 'id'>;
  origensObsoletas: Obrigacao[];
  documentosReligar: DocumentoObrigacao[];
  resumoConsolidacao: string;
}

export interface PlanoSaneamentoTributario {
  clientesRegimeIndefinido: Cliente[];
  obrigacoesRegimeIncompativelRemover: Obrigacao[];
  obrigacoesRegimeIncompativelDispensar: Array<{ ob: Obrigacao; motivo: string }>;
  obrigacoesAtualizarRegime: Array<{ ob: Obrigacao; novoRegime: RegimeTributario }>;
  consolidacoesPgdasDas: ConsolidacaoPgdasDas[];
  totalDocumentosPreservados: number;
  pendenciasTotal: number;
}

const CODIGOS_EXCLUSIVOS_SIMPLES = new Set([
  'PGDAS_D',
  'DAS',
  'PGDAS_D_DAS',
  'DEFIS',
  'SIMPLES_NACIONAL',
]);
const CODIGOS_EXCLUSIVOS_PRESUMIDO_REAL = new Set([
  'PIS_COFINS',
  'EFD_CONTRIBUICOES',
  'IRPJ_CSLL_TRIM',
  'ECD',
  'ECF',
]);

export function isObrigacaoDasGuiaSimples(
  ob: Pick<Obrigacao, 'codigoRegra' | 'nome'>
): boolean {
  const cod = (ob.codigoRegra || '').trim().toUpperCase();
  const nomeLower = (ob.nome || '').trim().toLowerCase();
  return (
    cod === 'DAS' ||
    nomeLower === 'das (guia simples nacional)' ||
    nomeLower.startsWith('das - documento de arrecadação') ||
    nomeLower.startsWith('das - documento de arrecadacao')
  );
}

function isObrigacaoPgdasOuDas(ob: Obrigacao): boolean {
  const cod = (ob.codigoRegra || '').toUpperCase();
  return (
    (ob.tipo === 'recorrente' && (cod === 'PGDAS_D' || cod === 'DAS' || cod === 'PGDAS_D_DAS')) ||
    isObrigacaoDasGuiaSimples(ob)
  );
}

function isObrigacaoExclusivaSimples(ob: Obrigacao): boolean {
  const cod = (ob.codigoRegra || '').toUpperCase();
  const nomeLower = (ob.nome || '').toLowerCase();
  return (
    CODIGOS_EXCLUSIVOS_SIMPLES.has(cod) ||
    ob.categoriaAba === 'simples_nacional' ||
    nomeLower.includes('pgdas') ||
    nomeLower.includes('defis') ||
    nomeLower.includes('simples nacional') ||
    /\bdas\b/.test(nomeLower)
  );
}

function statusLegivel(status: StatusObrigacao): string {
  if (status === 'enviado') return 'Concluída';
  if (status === 'em_andamento') return 'Em andamento';
  if (status === 'dispensado') return 'Dispensado';
  return 'Pendente';
}

export function planejarSaneamentoTributario(params: {
  clientes: Cliente[];
  obrigacoes: Obrigacao[];
  documentos: DocumentoObrigacao[];
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): PlanoSaneamentoTributario {
  const { clientes, obrigacoes, documentos, autorUid, autorNome, memberUids } = params;
  const clientesMap = new Map(clientes.map((c) => [c.id, c]));
  const docsPorOb = new Map<string, DocumentoObrigacao[]>();
  for (const docItem of documentos) {
    const arr = docsPorOb.get(docItem.obrigacaoId) || [];
    arr.push(docItem);
    docsPorOb.set(docItem.obrigacaoId, arr);
  }

  const clientesRegimeIndefinido = clientes.filter(
    (c) => c.ativo && normalizarRegimeCliente(c.regime) === 'indefinido'
  );

  const obrigacoesRegimeIncompativelRemover: Obrigacao[] = [];
  const obrigacoesRegimeIncompativelDispensar: Array<{ ob: Obrigacao; motivo: string }> = [];
  const obrigacoesAtualizarRegime: Array<{ ob: Obrigacao; novoRegime: RegimeTributario }> = [];
  const gruposSimplesPgdas = new Map<string, { cliente: Cliente; competencia: string; itens: Obrigacao[] }>();

  for (const ob of obrigacoes) {
    const cli = clientesMap.get(ob.clienteId);
    if (!cli) continue;
    const regimeReal = normalizarRegimeCliente(cli.regime);
    const regimeNaObrigacao = normalizarRegimeCliente(ob.regime);
    const cod = (ob.codigoRegra || '').toUpperCase();
    const docs = docsPorOb.get(ob.id) || [];

    // 1. Verifica incompatibilidade de regime e de perfil (ex: DMS para quem não declara DMS)
    const ehExclusivaSimples = isObrigacaoExclusivaSimples(ob);
    const ehExclusivaPresumidoReal = CODIGOS_EXCLUSIVOS_PRESUMIDO_REAL.has(cod);
    const dmsIncompativel = isObrigacaoDms(ob) && !clienteDeclaraDms(cli);

    const incompativelComSimples = regimeReal === 'simples_nacional' && ehExclusivaPresumidoReal;
    const incompativelComPresumidoOuReal =
      (regimeReal === 'lucro_presumido' || regimeReal === 'lucro_real') && ehExclusivaSimples;
    const incompativelComIndefinido =
      regimeReal === 'indefinido' && (ehExclusivaSimples || ehExclusivaPresumidoReal);

    if (
      incompativelComSimples ||
      incompativelComPresumidoOuReal ||
      incompativelComIndefinido ||
      dmsIncompativel
    ) {
      if (
        ob.status === 'dispensado' &&
        (!dmsIncompativel || ob.categoriaAba === 'outras') &&
        (docs.length > 0 || ob.recibo?.trim() || ob.observacao?.trim())
      ) {
        // Já tratada anteriormente com histórico preservado; ainda sincroniza regime se desatualizado
        if (regimeNaObrigacao !== regimeReal) {
          obrigacoesAtualizarRegime.push({ ob, novoRegime: regimeReal });
        }
        continue;
      }
      const temHistoricoOuAnexo =
        docs.length > 0 ||
        ob.status === 'enviado' ||
        ob.status === 'em_andamento' ||
        Boolean(ob.recibo?.trim()) ||
        Boolean(ob.observacao?.trim());

      if (temHistoricoOuAnexo) {
        if (ob.status !== 'dispensado' || (dmsIncompativel && ob.categoriaAba === 'dms')) {
          obrigacoesRegimeIncompativelDispensar.push({
            ob,
            motivo: dmsIncompativel
              ? 'Cliente não declara DMS no cadastro'
              : `Regime do cliente é ${formatarRegimeBR(regimeReal)}`,
          });
        }
      } else {
        obrigacoesRegimeIncompativelRemover.push(ob);
      }
      continue;
    }

    // 2. Obrigação válida cujo campo ob.regime está desatualizado em relação ao cadastro do cliente
    if (regimeNaObrigacao !== regimeReal) {
      obrigacoesAtualizarRegime.push({ ob, novoRegime: regimeReal });
    }

    // 3. Agrupa PGDAS-D / DAS de empresas legitimamente do Simples Nacional
    if (regimeReal === 'simples_nacional' && isObrigacaoPgdasOuDas(ob)) {
      const key = `${cli.id}__${ob.competencia}`;
      const existing = gruposSimplesPgdas.get(key) || {
        cliente: cli,
        competencia: ob.competencia,
        itens: [],
      };
      existing.itens.push(ob);
      gruposSimplesPgdas.set(key, existing);
    }
  }

  const consolidacoesPgdasDas: ConsolidacaoPgdasDas[] = [];
  const safeUids = Array.from(new Set([autorUid, ...memberUids])).slice(0, 10);
  const safeAutorNome =
    (autorNome || '').trim().length >= 2 ? autorNome.trim().slice(0, 120) : 'Usuário Contábil';
  const agoraIso = agoraIsoSaoPaulo();
  let totalDocumentosPreservados = 0;

  for (const grupo of gruposSimplesPgdas.values()) {
    const { cliente, competencia, itens } = grupo;
    const destinoId = gerarIdDeterministicoObrigacao(cliente.id, competencia, 'PGDAS_D_DAS');

    // Já está unificado corretamente?
    if (
      itens.length === 1 &&
      itens[0].id === destinoId &&
      itens[0].codigoRegra === 'PGDAS_D_DAS' &&
      itens[0].nome === 'PGDAS-D / DAS'
    ) {
      continue;
    }

    const destinoExistenteObj = itens.find((i) => i.id === destinoId);
    const origensObsoletas = itens.filter((i) => i.id !== destinoId);

    const itensRelevantes = destinoExistenteObj
      ? itens.filter(
          (i) =>
            i.id === destinoId ||
            (docsPorOb.get(i.id) || []).length > 0 ||
            i.status !== 'pendente' ||
            Boolean(i.recibo?.trim()) ||
            Boolean(i.observacao?.trim())
        )
      : itens;

    const ativos = itensRelevantes.filter((i) => i.status !== 'dispensado');
    let statusConsolidado: StatusObrigacao = 'pendente';
    if (ativos.length === 0) {
      statusConsolidado = 'dispensado';
    } else if (ativos.every((i) => i.status === 'enviado')) {
      statusConsolidado = 'enviado';
    } else if (ativos.some((i) => i.status === 'enviado' || i.status === 'em_andamento')) {
      statusConsolidado = 'em_andamento';
    }

    const recibos = Array.from(
      new Set(itens.map((i) => i.recibo.trim()).filter((x) => x.length > 0))
    )
      .join(' | ')
      .slice(0, 120);

    const obsExistentes = Array.from(
      new Set(itens.map((i) => i.observacao.trim()).filter((x) => x.length > 0))
    );
    const resumoConsolidacao =
      itens.length > 1
        ? `Unificado de ${itens.map((i) => `${i.nome} (${statusLegivel(i.status)})`).join(' + ')}`
        : `Padronizado para PGDAS-D / DAS (${statusLegivel(itens[0].status)})`;
    const observacaoFinal = [...obsExistentes, resumoConsolidacao].join(' | ').slice(0, 600);

    const datasEnvio = itens
      .map((i) => i.dataEnvio.trim())
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort((a, b) => b.localeCompare(a));

    const concluidos = itens.filter((i) => i.status === 'enviado');
    const ultimoConcluido = concluidos[concluidos.length - 1];

    const manual = itens.find((i) => i.vencimentoEditadoManual);
    const referenciaVenc = manual || destinoExistenteObj || itens[0];

    const documentosReligar: DocumentoObrigacao[] = [];
    for (const origem of origensObsoletas) {
      const docs = docsPorOb.get(origem.id) || [];
      documentosReligar.push(...docs);
    }
    totalDocumentosPreservados += documentosReligar.length;

    const destinoPayload: Omit<Obrigacao, 'id'> = {
      clienteId: cliente.id,
      clienteNome:
        (cliente.razaoSocial || '').trim().length >= 2
          ? cliente.razaoSocial.trim().slice(0, 180)
          : 'Cliente',
      clienteCnpj: (cliente.cnpj || '').trim().slice(0, 18),
      regime: 'simples_nacional',
      competencia,
      tipo: 'recorrente',
      codigoRegra: 'PGDAS_D_DAS',
      nome: 'PGDAS-D / DAS',
      categoriaAba: 'simples_nacional',
      vencimentoOriginal: referenciaVenc.vencimentoOriginal,
      vencimentoAtual: referenciaVenc.vencimentoAtual,
      vencimentoEditadoManual: Boolean(manual?.vencimentoEditadoManual),
      status: statusConsolidado,
      dataEnvio:
        statusConsolidado === 'enviado'
          ? datasEnvio[0] || hojeSaoPaulo()
          : datasEnvio[0] || '',
      recibo: recibos,
      observacao: observacaoFinal,
      responsavelId: (referenciaVenc.responsavelId || cliente.responsavelId || autorUid).slice(0, 128),
      responsavelNome:
        (referenciaVenc.responsavelNome || cliente.responsavelNome || safeAutorNome).slice(0, 120),
      criadoPorUid: destinoExistenteObj?.criadoPorUid || itens[0].criadoPorUid || autorUid,
      criadoPorNome: destinoExistenteObj?.criadoPorNome || itens[0].criadoPorNome || safeAutorNome,
      criadoEmIso: destinoExistenteObj?.criadoEmIso || itens[0].criadoEmIso || agoraIso,
      concluidoPorUid:
        statusConsolidado === 'enviado' ? ultimoConcluido?.concluidoPorUid || autorUid : '',
      concluidoPorNome:
        statusConsolidado === 'enviado' ? ultimoConcluido?.concluidoPorNome || safeAutorNome : '',
      dataConclusao:
        statusConsolidado === 'enviado' ? ultimoConcluido?.dataConclusao || agoraIso : '',
      alteradoPorUid: autorUid,
      alteradoPorNome: safeAutorNome,
      alteradoEmIso: agoraIso,
      memberUids: Array.from(new Set([autorUid, ...safeUids, ...referenciaVenc.memberUids])).slice(
        0,
        10
      ),
    };

    consolidacoesPgdasDas.push({
      cliente,
      competencia,
      destinoId,
      destinoExiste: Boolean(destinoExistenteObj),
      destinoPayload,
      origensObsoletas,
      documentosReligar,
      resumoConsolidacao,
    });
  }

  const pendenciasTotal =
    obrigacoesRegimeIncompativelRemover.length +
    obrigacoesRegimeIncompativelDispensar.length +
    obrigacoesAtualizarRegime.length +
    consolidacoesPgdasDas.length;

  return {
    clientesRegimeIndefinido,
    obrigacoesRegimeIncompativelRemover,
    obrigacoesRegimeIncompativelDispensar,
    obrigacoesAtualizarRegime,
    consolidacoesPgdasDas,
    totalDocumentosPreservados,
    pendenciasTotal,
  };
}
