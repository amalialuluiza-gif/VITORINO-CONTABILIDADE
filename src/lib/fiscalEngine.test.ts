import { describe, expect, it } from 'vitest';
import { FERIADOS_PADRAO, REGRAS_PADRAO } from './defaultRules';
import { parseRegimePt } from './csvUtils';
import {
  calcularVencimentoRegra,
  classificarCategoriaObrigacao,
  classificarObrigacao,
  clienteDeclaraDms,
  clienteElegivelRegra,
  formatarDataBR,
  isObrigacaoDasGuiaSimples,
  planejarGeracaoMensal,
  planejarSaneamentoTributario,
  resumirDistribuicaoCategorias,
} from './fiscalEngine';
import type {
  Cliente,
  DocumentoObrigacao,
  Feriado,
  Obrigacao,
  RegraObrigacao,
} from '../types';

const feriadosTeste: Feriado[] = FERIADOS_PADRAO.map((f, idx) => ({
  ...f,
  id: `fer_${idx}`,
  memberUids: ['u1'],
}));

const regrasTeste: RegraObrigacao[] = REGRAS_PADRAO.map((r, idx) => ({
  ...r,
  id: `reg_${idx}`,
  memberUids: ['u1'],
}));

function getRegra(codigo: string): RegraObrigacao {
  const regra = regrasTeste.find((r) => r.codigo === codigo);
  if (!regra) throw new Error(`Regra ${codigo} não encontrada`);
  return regra;
}

describe('Motor de Cálculo de Vencimentos (Agenda Tributária Brasil)', () => {
  it('Salários: 5º dia útil contando sábado e pulando feriado nacional', () => {
    const res = calcularVencimentoRegra(getRegra('SALARIOS'), '2026-04', feriadosTeste);
    expect(res?.vencimento).toBe('2026-05-07');
    expect(formatarDataBR(res!.vencimento)).toBe('07/05/2026');
  });

  it('eSocial e EFD-Reinf: dia 15 em fim de semana POSTERGA para o 1º dia útil seguinte', () => {
    const esocial = calcularVencimentoRegra(getRegra('ESOCIAL'), '2026-07', feriadosTeste);
    const reinf = calcularVencimentoRegra(getRegra('EFD_REINF'), '2026-07', feriadosTeste);
    expect(esocial?.vencimento).toBe('2026-08-17');
    expect(reinf?.vencimento).toBe('2026-08-17');
  });

  it('FGTS Digital e DARF INSS/IRRF: dia 20 no domingo ANTECIPA para sexta-feira (18/09/2026)', () => {
    const fgts = calcularVencimentoRegra(getRegra('FGTS_DIGITAL'), '2026-08', feriadosTeste);
    const darf = calcularVencimentoRegra(getRegra('DARF_INSS_IRRF'), '2026-08', feriadosTeste);
    expect(fgts?.vencimento).toBe('2026-09-18');
    expect(darf?.vencimento).toBe('2026-09-18');
  });

  it('PGDAS-D / DAS unificada: dia 20 no domingo POSTERGA para segunda-feira (21/09/2026)', () => {
    const pgdasDas = calcularVencimentoRegra(getRegra('PGDAS_D_DAS'), '2026-08', feriadosTeste);
    expect(pgdasDas?.vencimento).toBe('2026-09-21');
    expect(pgdasDas?.competenciaRegistro).toBe('2026-08');
  });

  it('FGTS Digital e PGDAS-D / DAS em novembro/2026: feriado 20/11 antecipa FGTS (19/11) e posterga DAS (23/11)', () => {
    const fgts = calcularVencimentoRegra(getRegra('FGTS_DIGITAL'), '2026-10', feriadosTeste);
    const pgdasDas = calcularVencimentoRegra(getRegra('PGDAS_D_DAS'), '2026-10', feriadosTeste);
    expect(fgts?.vencimento).toBe('2026-11-19');
    expect(pgdasDas?.vencimento).toBe('2026-11-23');
  });

  it('DCTFWeb/MIT: último dia útil do mês seguinte (29/05/2026)', () => {
    const dctf = calcularVencimentoRegra(getRegra('DCTFWEB_MIT'), '2026-04', feriadosTeste);
    expect(dctf?.vencimento).toBe('2026-05-29');
  });

  it('EFD-Contribuições: 10º dia útil do 2º mês subsequente (sábado não conta)', () => {
    const efd = calcularVencimentoRegra(getRegra('EFD_CONTRIBUICOES'), '2026-03', feriadosTeste);
    expect(efd?.vencimento).toBe('2026-05-15');
  });

  it('PIS/Cofins: dia 25 no domingo ANTECIPA para sexta-feira (23/10/2026)', () => {
    const pis = calcularVencimentoRegra(getRegra('PIS_COFINS'), '2026-09', feriadosTeste);
    expect(pis?.vencimento).toBe('2026-10-23');
  });

  it('IRPJ/CSLL Trimestral: apenas no fechamento do trimestre, último dia útil do mês seguinte', () => {
    expect(calcularVencimentoRegra(getRegra('IRPJ_CSLL_TRIM'), '2026-02', feriadosTeste)).toBeNull();
    const q1 = calcularVencimentoRegra(getRegra('IRPJ_CSLL_TRIM'), '2026-03', feriadosTeste);
    expect(q1?.competenciaRegistro).toBe('2026-Q1');
    expect(q1?.vencimento).toBe('2026-04-30');
  });

  it('Anuais (DEFIS março, ECD junho, ECF julho) referenciam o ano-calendário anterior', () => {
    const defis = calcularVencimentoRegra(getRegra('DEFIS'), '2026-03', feriadosTeste);
    const ecd = calcularVencimentoRegra(getRegra('ECD'), '2026-06', feriadosTeste);
    const ecf = calcularVencimentoRegra(getRegra('ECF'), '2026-07', feriadosTeste);
    expect(defis).toEqual({ competenciaRegistro: '2025', vencimento: '2026-03-31' });
    expect(ecd).toEqual({ competenciaRegistro: '2025', vencimento: '2026-06-30' });
    expect(ecf).toEqual({ competenciaRegistro: '2025', vencimento: '2026-07-31' });
  });

  it('13º Salário e DCTFWeb Anual: 30/11 e 20/12 antecipando em dia não útil', () => {
    const p1 = calcularVencimentoRegra(getRegra('DECIMO_TERCEIRO_1'), '2026-11', feriadosTeste);
    const p2 = calcularVencimentoRegra(getRegra('DECIMO_TERCEIRO_2'), '2026-12', feriadosTeste);
    const dctf13 = calcularVencimentoRegra(getRegra('DCTFWEB_13'), '2026-12', feriadosTeste);
    expect(p1?.vencimento).toBe('2026-11-30');
    expect(p2?.vencimento).toBe('2026-12-18');
    expect(dctf13?.vencimento).toBe('2026-12-18');
  });

  it('Geração mensal respeita perfil do cliente, unifica PGDAS-D / DAS e NÃO duplica existentes', () => {
    const clientes: Cliente[] = [
      {
        id: 'cli_simples',
        razaoSocial: 'Padaria Sol Ltda',
        cnpj: '11.222.333/0001-81',
        regime: 'simples_nacional',
        temEmpregados: false,
        temProLabore: true,
        entregaEfdReinf: false,
        obrigaEcd: false,
        responsavelId: 'u1',
        responsavelNome: 'Amália',
        ativo: true,
        observacoes: '',
        memberUids: ['u1'],
        createdBy: 'u1',
      },
    ];

    const plano1 = planejarGeracaoMensal({
      competenciaMensal: '2026-08',
      clientes,
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: new Set(),
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });

    const codigosGerados = plano1.novas.map((n) => n.data.codigoRegra);
    expect(codigosGerados).toContain('ESOCIAL');
    expect(codigosGerados).toContain('DARF_INSS_IRRF');
    expect(codigosGerados).toContain('PGDAS_D_DAS');
    expect(codigosGerados).not.toContain('PGDAS_D');
    expect(codigosGerados).not.toContain('DAS');
    expect(codigosGerados).toContain('DCTFWEB_MIT');
    expect(codigosGerados).not.toContain('SALARIOS');
    expect(codigosGerados).not.toContain('FGTS_DIGITAL');
    expect(codigosGerados).not.toContain('EFD_REINF');

    const pgdasItems = plano1.novas.filter((n) => n.data.codigoRegra === 'PGDAS_D_DAS');
    expect(pgdasItems).toHaveLength(1);
    expect(pgdasItems[0].data.nome).toBe('PGDAS-D / DAS');
    expect(pgdasItems[0].data.categoriaAba).toBe('simples_nacional');

    const existentes = new Set([plano1.novas[0].id]);
    const plano2 = planejarGeracaoMensal({
      competenciaMensal: '2026-08',
      clientes,
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: existentes,
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });
    expect(plano2.ignoradasExistentes).toBe(1);
    expect(plano2.novas.length).toBe(plano1.novas.length - 1);
  });

  it('Classificação de contadores: atrasada, vencendo em até 5 dias, no prazo, enviada', () => {
    expect(classificarObrigacao({ status: 'pendente', vencimentoAtual: '2026-12-01' }, '2026-12-03')).toBe('atrasada');
    expect(classificarObrigacao({ status: 'em_andamento', vencimentoAtual: '2026-12-08' }, '2026-12-03')).toBe('vencendo_5_dias');
    expect(classificarObrigacao({ status: 'pendente', vencimentoAtual: '2026-12-15' }, '2026-12-03')).toBe('no_prazo');
    expect(classificarObrigacao({ status: 'enviado', vencimentoAtual: '2026-12-01' }, '2026-12-03')).toBe('enviada');
  });

  it('Classificação automática para as 7 abas centralizadas por tipo de obrigação', () => {
    expect(
      classificarCategoriaObrigacao({
        codigoRegra: 'PGDAS_D_DAS',
        nome: 'PGDAS-D / DAS',
        regime: 'simples_nacional',
      })
    ).toBe('simples_nacional');

    expect(
      classificarCategoriaObrigacao({
        codigoRegra: 'AVULSA',
        nome: 'DMS - Declaração Municipal de Serviços',
        regime: 'lucro_presumido',
      })
    ).toBe('dms');

    expect(
      classificarCategoriaObrigacao({
        codigoRegra: 'FGTS_DIGITAL',
        nome: 'FGTS Digital (Guia GFD)',
        regime: 'lucro_presumido',
      })
    ).toBe('folha_pagamento');

    expect(
      classificarCategoriaObrigacao({
        codigoRegra: 'PIS_COFINS',
        nome: 'DARF PIS / Cofins',
        regime: 'lucro_real',
      })
    ).toBe('pis_cofins');

    expect(
      classificarCategoriaObrigacao({
        codigoRegra: 'IRPJ_CSLL_TRIM',
        nome: 'IRPJ / CSLL Trimestral (Quota Única)',
        regime: 'lucro_presumido',
      })
    ).toBe('irpj_csll');

    expect(
      classificarCategoriaObrigacao({
        codigoRegra: 'AVULSA',
        nome: 'SPED Fiscal EFD-ICMS/IPI + Guia ICMS',
        regime: 'lucro_presumido',
      })
    ).toBe('sped_icms');

    expect(
      classificarCategoriaObrigacao({
        codigoRegra: 'EFD_CONTRIBUICOES',
        nome: 'EFD-Contribuições (PIS/Cofins)',
        regime: 'lucro_real',
      })
    ).toBe('efd_contribuicoes');
  });

  it('Geração mensal inclui DMS e SPED Fiscal apenas quando cliente declaraDms / declaraSpedIcms', () => {
    const clienteComDmsSped: Cliente = {
      id: 'cli_dms_sped',
      razaoSocial: 'Comércio & Serviços Alfa Ltda',
      cnpj: '22.333.444/0001-55',
      regime: 'simples_nacional',
      temEmpregados: false,
      temProLabore: false,
      entregaEfdReinf: false,
      obrigaEcd: false,
      declaraDms: true,
      declaraSpedIcms: true,
      responsavelId: 'u1',
      responsavelNome: 'Amália',
      ativo: true,
      observacoes: '',
      memberUids: ['u1'],
      createdBy: 'u1',
    };

    const clienteSemDmsSped: Cliente = {
      ...clienteComDmsSped,
      id: 'cli_sem_dms_sped',
      declaraDms: false,
      declaraSpedIcms: false,
    };

    const plano = planejarGeracaoMensal({
      competenciaMensal: '2026-08',
      clientes: [clienteComDmsSped, clienteSemDmsSped],
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: new Set(),
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });

    const codigosCom = plano.novas
      .filter((n) => n.data.clienteId === 'cli_dms_sped')
      .map((n) => n.data.codigoRegra);
    const codigosSem = plano.novas
      .filter((n) => n.data.clienteId === 'cli_sem_dms_sped')
      .map((n) => n.data.codigoRegra);

    expect(codigosCom).toContain('DMS');
    expect(codigosCom).toContain('SPED_FISCAL');
    expect(codigosSem).not.toContain('DMS');
    expect(codigosSem).not.toContain('SPED_FISCAL');
  });
});

describe('Classificação Tributária Estrita e Unificação PGDAS-D / DAS', () => {
  const empresaASimples: Cliente = {
    id: 'emp_a_simples',
    razaoSocial: 'Empresa A - Padaria Simples ME',
    cnpj: '11.111.111/0001-11',
    regime: 'simples_nacional',
    temEmpregados: true,
    temProLabore: true,
    entregaEfdReinf: false,
    obrigaEcd: false,
    declaraDms: true,
    declaraSpedIcms: false,
    responsavelId: 'u1',
    responsavelNome: 'Amália',
    ativo: true,
    observacoes: '',
    memberUids: ['u1'],
    createdBy: 'u1',
  };

  const empresaBPresumido: Cliente = {
    id: 'emp_b_presumido',
    razaoSocial: 'Empresa B - Serviços Presumido ME',
    cnpj: '22.222.222/0001-22',
    regime: 'lucro_presumido',
    temEmpregados: true,
    temProLabore: true,
    entregaEfdReinf: true,
    obrigaEcd: true,
    declaraDms: true,
    declaraSpedIcms: true,
    responsavelId: 'u2',
    responsavelNome: 'Carlos',
    ativo: true,
    observacoes: '',
    memberUids: ['u1'],
    createdBy: 'u1',
  };

  const empresaCReal: Cliente = {
    id: 'emp_c_real',
    razaoSocial: 'Empresa C - Indústria Lucro Real EPP',
    cnpj: '33.333.333/0001-33',
    regime: 'lucro_real',
    temEmpregados: true,
    temProLabore: true,
    entregaEfdReinf: true,
    obrigaEcd: false,
    declaraDms: false,
    declaraSpedIcms: true,
    responsavelId: 'u2',
    responsavelNome: 'Carlos',
    ativo: true,
    observacoes: '',
    memberUids: ['u1'],
    createdBy: 'u1',
  };

  const empresaDIndefinido: Cliente = {
    id: 'emp_d_indefinido',
    razaoSocial: 'Empresa D - Cadastro Sem Regime ME',
    cnpj: '44.444.444/0001-44',
    regime: 'indefinido',
    temEmpregados: false,
    temProLabore: false,
    entregaEfdReinf: false,
    obrigaEcd: false,
    declaraDms: true,
    declaraSpedIcms: false,
    responsavelId: 'u1',
    responsavelNome: 'Amália',
    ativo: true,
    observacoes: '',
    memberUids: ['u1'],
    createdBy: 'u1',
  };

  it('Parser de CSV nunca presume Simples Nacional para ME/EPP/vazio e identifica Lucro Real corretamente', () => {
    expect(parseRegimePt('Simples Nacional')).toBe('simples_nacional');
    expect(parseRegimePt('SN')).toBe('simples_nacional');
    expect(parseRegimePt('Lucro Presumido')).toBe('lucro_presumido');
    expect(parseRegimePt('LP')).toBe('lucro_presumido');
    expect(parseRegimePt('Lucro Real')).toBe('lucro_real');
    expect(parseRegimePt('LR')).toBe('lucro_real');
    expect(parseRegimePt('ME')).toBe('indefinido');
    expect(parseRegimePt('EPP')).toBe('indefinido');
    expect(parseRegimePt('')).toBe('indefinido');
  });

  it('Empresa A (Simples), Empresa B (Presumido), Empresa C (Real) e Empresa D (Indefinido) recebem apenas suas obrigações corretas', () => {
    const carteira = [empresaASimples, empresaBPresumido, empresaCReal, empresaDIndefinido];

    const planoNov = planejarGeracaoMensal({
      competenciaMensal: '2026-11',
      clientes: carteira,
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: new Set(),
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });

    const codigosPor = (clienteId: string) =>
      planoNov.novas
        .filter((n) => n.data.clienteId === clienteId)
        .map((n) => n.data.codigoRegra);

    // Empresa A (Simples Nacional): recebe PGDAS_D_DAS unificada (1 único registro), sem PIS/COFINS/EFD/IRPJ
    const codA = codigosPor(empresaASimples.id);
    expect(codA.filter((c) => c === 'PGDAS_D_DAS')).toHaveLength(1);
    expect(codA).not.toContain('PIS_COFINS');
    expect(codA).not.toContain('EFD_CONTRIBUICOES');
    expect(codA).not.toContain('IRPJ_CSLL_TRIM');

    // Empresa B (Lucro Presumido): NUNCA recebe PGDAS-D / DAS nem DEFIS
    const codB = codigosPor(empresaBPresumido.id);
    expect(codB).not.toContain('PGDAS_D_DAS');
    expect(codB).not.toContain('PGDAS_D');
    expect(codB).not.toContain('DAS');
    expect(codB).toContain('PIS_COFINS');
    expect(codB).toContain('EFD_CONTRIBUICOES');
    expect(codB).toContain('SPED_FISCAL');
    expect(codB).toContain('DMS');

    // Empresa C (Lucro Real): NUNCA recebe Simples; recebe PIS/COFINS, EFD-Contribuições, SPED, DCTFWeb
    const codC = codigosPor(empresaCReal.id);
    expect(codC).not.toContain('PGDAS_D_DAS');
    expect(codC).not.toContain('PGDAS_D');
    expect(codC).not.toContain('DAS');
    expect(codC).toContain('PIS_COFINS');
    expect(codC).toContain('EFD_CONTRIBUICOES');
    expect(codC).toContain('SPED_FISCAL');
    expect(codC).toContain('DCTFWEB_MIT');

    // Empresa D (Indefinido): sinalizada para revisão, recebe apenas DMS (explícito e universal), sem obrigações de regime
    const codD = codigosPor(empresaDIndefinido.id);
    expect(planoNov.clientesComRegimeIndefinido.map((c) => c.id)).toContain(empresaDIndefinido.id);
    expect(codD).not.toContain('PGDAS_D_DAS');
    expect(codD).not.toContain('PIS_COFINS');
    expect(codD).not.toContain('DCTFWEB_MIT');
    expect(codD).toContain('DMS');

    // Conferência de março (DEFIS só Simples), junho (ECD Presumido/Real), dezembro (IRPJ/CSLL Presumido/Real)
    const planoMar = planejarGeracaoMensal({
      competenciaMensal: '2026-03',
      clientes: carteira,
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: new Set(),
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });
    const defisClientes = planoMar.novas
      .filter((n) => n.data.codigoRegra === 'DEFIS')
      .map((n) => n.data.clienteId);
    expect(defisClientes).toEqual([empresaASimples.id]);

    const planoJun = planejarGeracaoMensal({
      competenciaMensal: '2026-06',
      clientes: carteira,
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: new Set(),
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });
    const ecdClientes = planoJun.novas
      .filter((n) => n.data.codigoRegra === 'ECD')
      .map((n) => n.data.clienteId);
    expect(ecdClientes).toContain(empresaBPresumido.id);
    expect(ecdClientes).toContain(empresaCReal.id);
    expect(ecdClientes).not.toContain(empresaASimples.id);
  });

  it('Idempotência rigorosa: regerar competência e presença de legado PGDAS_D não cria duplicidade', () => {
    const plano1 = planejarGeracaoMensal({
      competenciaMensal: '2026-11',
      clientes: [empresaASimples, empresaBPresumido, empresaCReal],
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: new Set(),
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });

    const existentes: Obrigacao[] = plano1.novas.map((item) => ({
      ...item.data,
      id: item.id,
    }));

    // Regeração repetida -> 0 novas
    const planoRepetido = planejarGeracaoMensal({
      competenciaMensal: '2026-11',
      clientes: [empresaASimples, empresaBPresumido, empresaCReal],
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: new Set(existentes.map((o) => o.id)),
      obrigacoesExistentes: existentes,
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });
    expect(planoRepetido.novas).toHaveLength(0);

    // Mesmo se existir registro legado PGDAS_D no banco (ID antigo), chaveUnicaObrigacao impede gerar PGDAS_D_DAS duplicada
    const legadoPgdas: Obrigacao = {
      ...existentes.find((o) => o.codigoRegra === 'PGDAS_D_DAS')!,
      id: `${empresaASimples.id}__2026-11__PGDAS_D`,
      codigoRegra: 'PGDAS_D',
      nome: 'PGDAS-D (Apuração Simples Nacional)',
    };
    const semPgdasNovo = existentes.filter((o) => o.codigoRegra !== 'PGDAS_D_DAS');
    const comLegado = [...semPgdasNovo, legadoPgdas];

    const planoComLegado = planejarGeracaoMensal({
      competenciaMensal: '2026-11',
      clientes: [empresaASimples],
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: new Set(comLegado.map((o) => o.id)),
      obrigacoesExistentes: comLegado,
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });
    expect(planoComLegado.novas.some((n) => n.data.codigoRegra === 'PGDAS_D_DAS')).toBe(false);
  });

  it('Saneamento da base existente: unifica PGDAS-D + DAS preservando 100% dos anexos e corrige obrigações erradas de Lucro Presumido/Real', () => {
    const baseObPgdas: Obrigacao = {
      id: 'emp_a_simples__2026-10__PGDAS_D',
      clienteId: empresaASimples.id,
      clienteNome: empresaASimples.razaoSocial,
      clienteCnpj: empresaASimples.cnpj,
      regime: 'simples_nacional',
      competencia: '2026-10',
      tipo: 'recorrente',
      codigoRegra: 'PGDAS_D',
      nome: 'PGDAS-D (Apuração Simples Nacional)',
      categoriaAba: 'simples_nacional',
      vencimentoOriginal: '2026-11-23',
      vencimentoAtual: '2026-11-23',
      vencimentoEditadoManual: false,
      status: 'enviado',
      dataEnvio: '2026-11-18',
      recibo: 'REC-PGDAS-01',
      observacao: 'Extrato transmitido',
      responsavelId: 'u1',
      responsavelNome: 'Amália',
      alteradoPorUid: 'u1',
      alteradoPorNome: 'Amália',
      memberUids: ['u1'],
    };

    const baseObDas: Obrigacao = {
      ...baseObPgdas,
      id: 'emp_a_simples__2026-10__DAS',
      codigoRegra: 'DAS',
      nome: 'DAS - Documento de Arrecadação (Simples)',
      status: 'pendente',
      dataEnvio: '',
      recibo: '',
      observacao: 'Guia aguardando pagamento',
    };

    // Obrigação errada sem histórico para Empresa B (Lucro Presumido) -> deve remover
    const erradaPresumidoPendente: Obrigacao = {
      ...baseObPgdas,
      id: 'emp_b_presumido__2026-10__PGDAS_D',
      clienteId: empresaBPresumido.id,
      clienteNome: empresaBPresumido.razaoSocial,
      clienteCnpj: empresaBPresumido.cnpj,
      regime: 'simples_nacional',
      status: 'pendente',
      dataEnvio: '',
      recibo: '',
      observacao: '',
    };

    // Obrigação errada COM documento para Empresa C (Lucro Real) -> deve preservar e dispensar, nunca deletar anexo
    const erradaRealComDoc: Obrigacao = {
      ...baseObPgdas,
      id: 'emp_c_real__2026-10__DAS',
      clienteId: empresaCReal.id,
      clienteNome: empresaCReal.razaoSocial,
      clienteCnpj: empresaCReal.cnpj,
      regime: 'simples_nacional',
      codigoRegra: 'DAS',
      status: 'enviado',
    };

    const docs: DocumentoObrigacao[] = [
      {
        id: 'doc_extrato',
        obrigacaoId: baseObPgdas.id,
        clienteId: empresaASimples.id,
        clienteNome: empresaASimples.razaoSocial,
        clienteCnpj: empresaASimples.cnpj,
        competencia: '2026-10',
        categoriaAba: 'simples_nacional',
        nomeArquivo: 'extrato_pgdas.pdf',
        extensao: 'pdf',
        mimeType: 'application/pdf',
        tamanhoBytes: 1024,
        totalPartes: 1,
        enviadoPorUid: 'u1',
        enviadoPorNome: 'Amália',
        enviadoEmIso: '2026-11-18T10:00:00',
        memberUids: ['u1'],
      },
      {
        id: 'doc_guia_das',
        obrigacaoId: baseObDas.id,
        clienteId: empresaASimples.id,
        clienteNome: empresaASimples.razaoSocial,
        clienteCnpj: empresaASimples.cnpj,
        competencia: '2026-10',
        categoriaAba: 'simples_nacional',
        nomeArquivo: 'guia_das.pdf',
        extensao: 'pdf',
        mimeType: 'application/pdf',
        tamanhoBytes: 2048,
        totalPartes: 1,
        enviadoPorUid: 'u1',
        enviadoPorNome: 'Amália',
        enviadoEmIso: '2026-11-18T10:05:00',
        memberUids: ['u1'],
      },
      {
        id: 'doc_preservado_real',
        obrigacaoId: erradaRealComDoc.id,
        clienteId: empresaCReal.id,
        clienteNome: empresaCReal.razaoSocial,
        clienteCnpj: empresaCReal.cnpj,
        competencia: '2026-10',
        categoriaAba: 'simples_nacional',
        nomeArquivo: 'comprovante_antigo.pdf',
        extensao: 'pdf',
        mimeType: 'application/pdf',
        tamanhoBytes: 512,
        totalPartes: 1,
        enviadoPorUid: 'u1',
        enviadoPorNome: 'Amália',
        enviadoEmIso: '2026-11-18T11:00:00',
        memberUids: ['u1'],
      },
    ];

    const saneamento = planejarSaneamentoTributario({
      clientes: [empresaASimples, empresaBPresumido, empresaCReal, empresaDIndefinido],
      obrigacoes: [baseObPgdas, baseObDas, erradaPresumidoPendente, erradaRealComDoc],
      documentos: docs,
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });

    // Empresa A: 1 consolidação PGDAS-D / DAS unindo os 2 registros e religando os 2 documentos
    expect(saneamento.consolidacoesPgdasDas).toHaveLength(1);
    const cons = saneamento.consolidacoesPgdasDas[0];
    expect(cons.destinoId).toBe('emp_a_simples__2026-10__PGDAS_D_DAS');
    expect(cons.destinoPayload.nome).toBe('PGDAS-D / DAS');
    expect(cons.destinoPayload.status).toBe('em_andamento'); // PGDAS concluída + DAS pendente = Em andamento
    expect(cons.destinoPayload.recibo).toContain('REC-PGDAS-01');
    expect(cons.documentosReligar.map((d) => d.id)).toEqual(['doc_extrato', 'doc_guia_das']);
    expect(cons.origensObsoletas).toHaveLength(2);

    // Empresa B: obrigação errada sem anexo/histórico removida
    expect(saneamento.obrigacoesRegimeIncompativelRemover.map((o) => o.id)).toEqual([
      erradaPresumidoPendente.id,
    ]);

    // Empresa C: obrigação errada com documento preservada como dispensada
    expect(saneamento.obrigacoesRegimeIncompativelDispensar.map((x) => x.ob.id)).toEqual([
      erradaRealComDoc.id,
    ]);

    // Empresa D: listada para revisão cadastral
    expect(saneamento.clientesRegimeIndefinido.map((c) => c.id)).toEqual([
      empresaDIndefinido.id,
    ]);
  });

  it('Distribuição resumida por abas usa base única após geração mensal', () => {
    const plano = planejarGeracaoMensal({
      competenciaMensal: '2026-12',
      clientes: [empresaASimples, empresaBPresumido, empresaCReal],
      regras: regrasTeste,
      feriados: feriadosTeste,
      obrigacoesExistentesIds: new Set(),
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });
    const dist = resumirDistribuicaoCategorias(plano.novas.map((n) => n.data));
    const mapa = new Map(dist.map((d) => [d.id, d.count]));

    // Apenas Empresa A (Simples) vai para Simples Nacional: PGDAS-D / DAS = 1 item
    expect(mapa.get('simples_nacional')).toBe(1);
    // Empresa B e Empresa C vão para PIS/COFINS, IRPJ/CSLL, SPED ICMS e EFD-Contribuições
    expect(mapa.get('pis_cofins')).toBe(2);
    expect(mapa.get('irpj_csll')).toBe(2);
    expect(mapa.get('sped_icms')).toBe(2);
    expect(mapa.get('efd_contribuicoes')).toBe(2);
  });

  it('Blindagem contra vazamento: Lucro Presumido/Real nunca entram na aba Simples Nacional nem em regras Simples mal configuradas', () => {
    const regraPgdasCorrompida: RegraObrigacao = {
      ...getRegra('PGDAS_D_DAS'),
      regimes: ['simples_nacional', 'lucro_presumido', 'lucro_real'],
    };
    const regraDefisCorrompida: RegraObrigacao = {
      ...getRegra('DEFIS'),
      regimes: ['simples_nacional', 'lucro_presumido'],
    };

    expect(clienteElegivelRegra(empresaASimples, regraPgdasCorrompida)).toBe(true);
    expect(clienteElegivelRegra(empresaBPresumido, regraPgdasCorrompida)).toBe(false);
    expect(clienteElegivelRegra(empresaCReal, regraPgdasCorrompida)).toBe(false);
    expect(clienteElegivelRegra(empresaBPresumido, regraDefisCorrompida)).toBe(false);

    // Obrigação legada com categoriaAba 'simples_nacional' e codigoRegra 'PGDAS_D',
    // mas cujo cliente é Lucro Presumido, deve ser excluída da aba simples_nacional
    const obLegadaComCategoriaSimples = {
      codigoRegra: 'PGDAS_D',
      nome: 'PGDAS-D (Apuração Simples Nacional)',
      regime: 'simples_nacional' as const,
      categoriaAba: 'simples_nacional' as const,
    };
    expect(classificarCategoriaObrigacao(obLegadaComCategoriaSimples, 'simples_nacional')).toBe(
      'simples_nacional'
    );
    expect(classificarCategoriaObrigacao(obLegadaComCategoriaSimples, 'lucro_presumido')).toBe(
      'outras'
    );
    expect(classificarCategoriaObrigacao(obLegadaComCategoriaSimples, 'lucro_real')).toBe('outras');
    expect(classificarCategoriaObrigacao(obLegadaComCategoriaSimples, 'indefinido')).toBe('outras');

    // Quando o cliente teve o regime alterado de Simples para Presumido, obrigações válidas (ex: eSocial)
    // com ob.regime antigo são detectadas em obrigacoesAtualizarRegime e obrigação SIMPLES_NACIONAL é removida
    const obEsocialRegimeAntigo: Obrigacao = {
      id: 'emp_b_presumido__2026-11__ESOCIAL',
      clienteId: empresaBPresumido.id,
      clienteNome: empresaBPresumido.razaoSocial,
      clienteCnpj: empresaBPresumido.cnpj,
      regime: 'simples_nacional',
      competencia: '2026-11',
      tipo: 'recorrente',
      codigoRegra: 'ESOCIAL',
      nome: 'eSocial (Eventos Periódicos)',
      categoriaAba: 'folha_pagamento',
      vencimentoOriginal: '2026-12-15',
      vencimentoAtual: '2026-12-15',
      vencimentoEditadoManual: false,
      status: 'pendente',
      dataEnvio: '',
      recibo: '',
      observacao: '',
      responsavelId: 'u2',
      responsavelNome: 'Carlos',
      alteradoPorUid: 'u1',
      alteradoPorNome: 'Amália',
      memberUids: ['u1'],
    };

    const obSimplesAvulsaPresumido: Obrigacao = {
      ...obEsocialRegimeAntigo,
      id: 'emp_b_presumido__2026-11__SIMPLES_NACIONAL',
      tipo: 'avulsa',
      codigoRegra: 'SIMPLES_NACIONAL',
      nome: 'DAS Simples Nacional',
      categoriaAba: 'simples_nacional',
    };

    const plano = planejarSaneamentoTributario({
      clientes: [empresaBPresumido],
      obrigacoes: [obEsocialRegimeAntigo, obSimplesAvulsaPresumido],
      documentos: [],
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });

    expect(plano.obrigacoesAtualizarRegime).toHaveLength(1);
    expect(plano.obrigacoesAtualizarRegime[0].ob.id).toBe(obEsocialRegimeAntigo.id);
    expect(plano.obrigacoesAtualizarRegime[0].novoRegime).toBe('lucro_presumido');
    expect(plano.obrigacoesRegimeIncompativelRemover.map((o) => o.id)).toEqual([
      obSimplesAvulsaPresumido.id,
    ]);
  });

  it('Exclusão de "DAS (Guia Simples Nacional)": detecta legado sem afetar PGDAS-D / DAS concluída', () => {
    expect(
      isObrigacaoDasGuiaSimples({
        codigoRegra: 'DAS',
        nome: 'DAS (Guia Simples Nacional)',
      })
    ).toBe(true);
    expect(
      isObrigacaoDasGuiaSimples({
        codigoRegra: 'AVULSA',
        nome: 'DAS (Guia Simples Nacional)',
      })
    ).toBe(true);
    expect(
      isObrigacaoDasGuiaSimples({
        codigoRegra: 'PGDAS_D_DAS',
        nome: 'PGDAS-D / DAS',
      })
    ).toBe(false);

    const obPgdasDasConcluida: Obrigacao = {
      id: 'emp_a_simples__2026-11__PGDAS_D_DAS',
      clienteId: empresaASimples.id,
      clienteNome: empresaASimples.razaoSocial,
      clienteCnpj: empresaASimples.cnpj,
      regime: 'simples_nacional',
      competencia: '2026-11',
      tipo: 'recorrente',
      codigoRegra: 'PGDAS_D_DAS',
      nome: 'PGDAS-D / DAS',
      categoriaAba: 'simples_nacional',
      vencimentoOriginal: '2026-12-21',
      vencimentoAtual: '2026-12-21',
      vencimentoEditadoManual: false,
      status: 'enviado',
      dataEnvio: '2026-12-10',
      recibo: 'REC-123',
      observacao: '',
      responsavelId: 'u1',
      responsavelNome: 'Amália',
      alteradoPorUid: 'u1',
      alteradoPorNome: 'Amália',
      memberUids: ['u1'],
    };

    const obDasLegadaVazia: Obrigacao = {
      ...obPgdasDasConcluida,
      id: 'emp_a_simples__2026-11__DAS',
      codigoRegra: 'DAS',
      nome: 'DAS (Guia Simples Nacional)',
      status: 'pendente',
      dataEnvio: '',
      recibo: '',
    };

    const plano = planejarSaneamentoTributario({
      clientes: [empresaASimples],
      obrigacoes: [obPgdasDasConcluida, obDasLegadaVazia],
      documentos: [],
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });

    expect(plano.consolidacoesPgdasDas).toHaveLength(1);
    expect(plano.consolidacoesPgdasDas[0].origensObsoletas.map((o) => o.id)).toEqual([
      obDasLegadaVazia.id,
    ]);
    expect(plano.consolidacoesPgdasDas[0].destinoPayload.status).toBe('enviado');
  });

  it('DMS: clienteDeclaraDms rejeita strings falsy e saneamento remove/dispensa DMS de não declarantes', () => {
    expect(clienteDeclaraDms({ declaraDms: true })).toBe(true);
    expect(clienteDeclaraDms({ declaraDms: false })).toBe(false);
    expect(clienteDeclaraDms({ declaraDms: undefined })).toBe(false);
    expect(clienteDeclaraDms({ declaraDms: 'false' as unknown as boolean })).toBe(false);
    expect(clienteDeclaraDms({ declaraDms: 'nao' as unknown as boolean })).toBe(false);
    expect(clienteDeclaraDms({ declaraDms: 'sim' as unknown as boolean })).toBe(true);

    expect(
      classificarCategoriaObrigacao(
        {
          codigoRegra: 'DMS',
          nome: 'DMS (Declaração Municipal de Serviços)',
          regime: 'lucro_presumido',
          categoriaAba: 'dms',
        },
        'lucro_presumido',
        false
      )
    ).toBe('outras');

    const obDmsSemDmsVazia: Obrigacao = {
      id: `${empresaCReal.id}__2026-11__DMS`,
      clienteId: empresaCReal.id,
      clienteNome: empresaCReal.razaoSocial,
      clienteCnpj: empresaCReal.cnpj,
      regime: 'lucro_real',
      competencia: '2026-11',
      tipo: 'recorrente',
      codigoRegra: 'DMS',
      nome: 'DMS (Declaração Municipal de Serviços)',
      categoriaAba: 'dms',
      vencimentoOriginal: '2026-12-10',
      vencimentoAtual: '2026-12-10',
      vencimentoEditadoManual: false,
      status: 'pendente',
      dataEnvio: '',
      recibo: '',
      observacao: '',
      responsavelId: 'u2',
      responsavelNome: 'Carlos',
      alteradoPorUid: 'u1',
      alteradoPorNome: 'Amália',
      memberUids: ['u1'],
    };

    const obDmsSemDmsConcluida: Obrigacao = {
      ...obDmsSemDmsVazia,
      id: `${empresaCReal.id}__2026-10__DMS`,
      competencia: '2026-10',
      status: 'enviado',
      dataEnvio: '2026-11-08',
    };

    const plano = planejarSaneamentoTributario({
      clientes: [empresaCReal],
      obrigacoes: [obDmsSemDmsVazia, obDmsSemDmsConcluida],
      documentos: [],
      autorUid: 'u1',
      autorNome: 'Amália',
      memberUids: ['u1'],
    });

    expect(plano.obrigacoesRegimeIncompativelRemover.map((o) => o.id)).toEqual([
      obDmsSemDmsVazia.id,
    ]);
    expect(plano.obrigacoesRegimeIncompativelDispensar.map((x) => x.ob.id)).toEqual([
      obDmsSemDmsConcluida.id,
    ]);
  });
});


