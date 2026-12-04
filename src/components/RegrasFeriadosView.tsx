import { useMemo, useState } from 'react';
import { Calendar, Edit3, Info, Plus, Trash2, X } from 'lucide-react';
import type {
  AjusteDiaNaoUtil,
  EsferaFeriado,
  Feriado,
  MemberPrivate,
  RegimeTributario,
  RegraObrigacao,
  TipoDiaRegra,
} from '../types';
import { calcularVencimentoRegra, formatarDataBR, formatarRegimeBR } from '../lib/fiscalEngine';
import {
  excluirFeriado,
  excluirRegra,
  inicializarRegrasEFeriadosPadrao,
  salvarFeriado,
  salvarRegra,
} from '../services/firestoreService';

interface RegrasFeriadosViewProps {
  regras: RegraObrigacao[];
  feriados: Feriado[];
  currentUser: MemberPrivate;
  memberUids: string[];
}

const TIPO_DIA_LABEL: Record<TipoDiaRegra, string> = {
  dia_fixo: 'Dia fixo do mês',
  dia_util_fiscal: 'N-ésimo dia útil (seg–sex)',
  dia_util_salario_com_sabado: 'N-ésimo dia útil (sábado conta)',
  ultimo_dia_util: 'Último dia útil (seg–sex)',
};

const AJUSTE_LABEL: Record<AjusteDiaNaoUtil, string> = {
  antecipa: 'Antecipa',
  posterga: 'Posterga',
  mantem: 'Mantém',
};

export function RegrasFeriadosView({
  regras,
  feriados,
  currentUser,
  memberUids,
}: RegrasFeriadosViewProps) {
  const [aba, setAba] = useState<'regras' | 'feriados' | 'conferencia'>('regras');
  const [simComp, setSimComp] = useState('2026-11');

  const [regraEdit, setRegraEdit] = useState<RegraObrigacao | null>(null);
  const [rNome, setRNome] = useState('');
  const [rTipoDia, setRTipoDia] = useState<TipoDiaRegra>('dia_fixo');
  const [rDiaRef, setRDiaRef] = useState(20);
  const [rMesesOffset, setRMesesOffset] = useState(1);
  const [rMesFixo, setRMesFixo] = useState(0);
  const [rAjuste, setRAjuste] = useState<AjusteDiaNaoUtil>('antecipa');
  const [rBaseLegal, setRBaseLegal] = useState('');
  const [rRegimes, setRRegimes] = useState<RegimeTributario[]>([]);
  const [rAtivo, setRAtivo] = useState(true);
  const [salvando, setSalvando] = useState(false);

  const [feriadoModal, setFeriadoModal] = useState(false);
  const [ferEditId, setFerEditId] = useState<string | null>(null);
  const [fData, setFData] = useState('2026-01-25');
  const [fNome, setFNome] = useState('');
  const [fEsfera, setFEsfera] = useState<EsferaFeriado>('municipal');
  const [fRecorrente, setFRecorrente] = useState(true);
  const [fAtivo, setFAtivo] = useState(true);

  const [confirmExcluirRegraId, setConfirmExcluirRegraId] = useState<string | null>(null);
  const [excluindoRegraId, setExcluindoRegraId] = useState<string | null>(null);

  const regrasOrdenadas = useMemo(
    () =>
      regras
        .filter((r) => {
          const cod = r.codigo.toUpperCase();
          const nomeLower = (r.nome || '').trim().toLowerCase();
          return (
            cod !== 'DAS' &&
            cod !== 'PGDAS_D' &&
            !nomeLower.includes('das (guia simples nacional)')
          );
        })
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [regras]
  );

  const feriadosOrdenados = useMemo(
    () => feriados.slice().sort((a, b) => a.data.localeCompare(b.data)),
    [feriados]
  );

  const abrirRegra = (r: RegraObrigacao) => {
    setRegraEdit(r);
    setRNome(r.nome);
    setRTipoDia(r.tipoDia);
    setRDiaRef(r.diaReferencia);
    setRMesesOffset(r.mesesOffset);
    setRMesFixo(r.mesFixoEntrega);
    setRAjuste(r.ajusteDiaNaoUtil);
    setRBaseLegal(r.baseLegal);
    setRRegimes(r.regimes);
    setRAtivo(r.ativo);
  };

  const handleSalvarRegra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regraEdit) return;
    setSalvando(true);
    try {
      await salvarRegra(
        {
          ...regraEdit,
          nome: rNome,
          regimes: currentUser.papel === 'admin' && rRegimes.length > 0 ? rRegimes : regraEdit.regimes,
          tipoDia: rTipoDia,
          diaReferencia: Number(rDiaRef),
          mesesOffset: Number(rMesesOffset),
          mesFixoEntrega: Number(rMesFixo),
          ajusteDiaNaoUtil: rAjuste,
          baseLegal: rBaseLegal,
          ativo: rAtivo,
        },
        currentUser.uid,
        currentUser.nome,
        false
      );
      setRegraEdit(null);
    } finally {
      setSalvando(false);
    }
  };

  const abrirNovoFeriado = () => {
    setFerEditId(null);
    setFData('2026-01-25');
    setFNome('');
    setFEsfera('municipal');
    setFRecorrente(true);
    setFAtivo(true);
    setFeriadoModal(true);
  };

  const abrirEditarFeriado = (f: Feriado) => {
    setFerEditId(f.id);
    setFData(f.data);
    setFNome(f.nome);
    setFEsfera(f.esfera);
    setFRecorrente(f.recorrenteAnual);
    setFAtivo(f.ativo);
    setFeriadoModal(true);
  };

  const handleSalvarFeriado = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalvando(true);
    try {
      await salvarFeriado(
        {
          id: ferEditId || undefined,
          data: fData,
          nome: fNome,
          esfera: fEsfera,
          recorrenteAnual: fRecorrente,
          ativo: fAtivo,
          memberUids,
        },
        currentUser.uid,
        currentUser.nome,
        ferEditId === null
      );
      setFeriadoModal(false);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Regras Fiscais e Feriados</h2>
          <p className="text-sm text-slate-600">
            Todas as regras de prazo e feriados são editáveis e refletem diretamente nas próximas
            gerações de competência.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setAba('regras')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              aba === 'regras' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Regras ({regrasOrdenadas.length})
          </button>
          <button
            type="button"
            onClick={() => setAba('feriados')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              aba === 'feriados' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Feriados ({feriados.length})
          </button>
          <button
            type="button"
            onClick={() => setAba('conferencia')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              aba === 'conferencia' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Conferência RFB
          </button>
        </div>
      </div>

      {aba === 'regras' && (
        <div className="space-y-4">
          {/* Simulador rápido de competência */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-sm text-slate-700">
              <Calendar className="w-4 h-4 text-slate-500" />
              <span>Simular datas de vencimento na tabela abaixo para a competência:</span>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="month"
                value={simComp}
                onChange={(e) => setSimComp(e.target.value)}
                className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg font-mono-tabular"
              />
              {regras.length === 0 && (
                <button
                  type="button"
                  onClick={() =>
                    inicializarRegrasEFeriadosPadrao(currentUser.uid, currentUser.nome, memberUids)
                  }
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
                >
                  Restaurar Padrão RFB
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Obrigação</th>
                    <th className="py-3 px-4">Regimes / Perfil</th>
                    <th className="py-3 px-4">Regra de Vencimento</th>
                    <th className="py-3 px-4">Dia não útil</th>
                    <th className="py-3 px-4">Simulação</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {regrasOrdenadas.map((r) => {
                    const sim = calcularVencimentoRegra(r, simComp, feriados);
                    return (
                      <tr key={r.id} className={!r.ativo ? 'opacity-50' : 'hover:bg-slate-50/70'}>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{r.nome}</div>
                          <div className="text-xs text-slate-500">{r.baseLegal}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <div>
                            {r.regimes.map((x) => formatarRegimeBR(x, true)).join(' + ')}
                          </div>
                          <div className="text-slate-400">
                            {r.criteriosPerfil.length > 0 ? r.criteriosPerfil.join(', ') : 'Todos'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          <div>{TIPO_DIA_LABEL[r.tipoDia]}</div>
                          <div className="text-slate-500 font-mono-tabular">
                            {r.diaReferencia > 0 ? `Ref: ${r.diaReferencia}` : 'Fim do mês'} · +
                            {r.mesesOffset}m
                            {r.mesFixoEntrega > 0 ? ` · Mês ${r.mesFixoEntrega}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {AJUSTE_LABEL[r.ajusteDiaNaoUtil]}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {sim ? formatarDataBR(sim.vencimento) : 'Não aplica no mês'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => abrirRegra(r)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Editar
                            </button>
                            {currentUser.papel === 'admin' &&
                              (confirmExcluirRegraId === r.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={excluindoRegraId === r.id}
                                    onClick={async () => {
                                      setExcluindoRegraId(r.id);
                                      try {
                                        await excluirRegra(
                                          r,
                                          currentUser.uid,
                                          currentUser.nome,
                                          memberUids
                                        );
                                        setConfirmExcluirRegraId(null);
                                      } finally {
                                        setExcluindoRegraId(null);
                                      }
                                    }}
                                    className="px-2 py-1 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 cursor-pointer"
                                  >
                                    {excluindoRegraId === r.id ? '...' : 'Confirmar'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmExcluirRegraId(null)}
                                    className="px-1.5 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                                  >
                                    Não
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmExcluirRegraId(r.id)}
                                  className="p-1.5 text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                                  aria-label={`Excluir regra ${r.nome}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {aba === 'feriados' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={abrirNovoFeriado}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Adicionar Feriado (Estadual / Municipal / Nacional)
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Data</th>
                    <th className="py-3 px-4">Descrição</th>
                    <th className="py-3 px-4">Esfera</th>
                    <th className="py-3 px-4">Recorrência</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {feriadosOrdenados.map((f) => (
                    <tr key={f.id} className={!f.ativo ? 'opacity-50' : 'hover:bg-slate-50/70'}>
                      <td className="py-2.5 px-4 font-mono-tabular font-medium text-slate-900">
                        {formatarDataBR(f.data)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800">{f.nome}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 capitalize">{f.esfera}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        {f.recorrenteAnual ? 'Todo ano (mesmo dia/mês)' : 'Data específica'}
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        {f.ativo ? 'Ativo' : 'Inativo'}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => abrirEditarFeriado(f)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                          >
                            Editar
                          </button>
                          {currentUser.papel === 'admin' && (
                            <button
                              type="button"
                              onClick={() =>
                                excluirFeriado(f, currentUser.uid, currentUser.nome, memberUids)
                              }
                              className="p-1.5 text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                              aria-label="Excluir feriado"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {aba === 'conferencia' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-sm text-slate-700 leading-relaxed">
          <div className="flex items-center gap-2 text-slate-900 font-semibold">
            <Info className="w-4 h-4 text-blue-700" />
            <span>Divergências e Pontos de Atenção na Agenda Oficial da Receita Federal</span>
          </div>
          <ul className="space-y-3 list-disc pl-5">
            <li>
              <strong>eSocial e EFD-Reinf (Dia 15):</strong> A especificação inicial não informava
              se antecipa ou posterga. Pela <strong>IN RFB nº 2.163/2023</strong> (que unificou a
              EFD-Reinf ao eSocial), ambos <strong>postergam para o 1º dia útil seguinte</strong>{' '}
              quando o dia 15 cai em sábado, domingo ou feriado.
            </li>
            <li>
              <strong>DCTFWeb / MIT vs. Pagamento dos Tributos:</strong> A{' '}
              <strong>IN RFB nº 2.248/2025</strong> transferiu a entrega da declaração DCTFWeb/MIT
              para o <strong>último dia útil do mês seguinte</strong>, mas os{' '}
              <strong>DARFs</strong> não mudaram de vencimento (INSS/IRRF continuam dia 20
              antecipando; PIS/Cofins continuam dia 25 antecipando).
            </li>
            <li>
              <strong>ECD (Lucro Presumido):</strong> Confirmado prazo no{' '}
              <strong>último dia útil de junho</strong> (IN RFB nº 2.142/2023). Empresas do Lucro
              Presumido só são obrigadas se distribuírem lucros acima da presunção sem contabilidade
              regular ou por norma regulatória — por isso o cadastro possui o campo{' '}
              <code className="font-mono">Obrigada à ECD</code>.
            </li>
            <li>
              <strong>DEFIS (Março):</strong> O prazo regulamentar (Res. CGSN nº 140/2018) é até
              31/03; quando cai em fim de semana, posterga-se para o próximo dia útil (configurável).
            </li>
            <li>
              <strong>5º dia útil (Salários) vs. 10º dia útil (EFD-Contribuições):</strong> Para
              salários (CLT art. 459 / IN MTE 01/1989), o <strong>sábado conta</strong> como dia
              útil. Para obrigações tributárias federais, <strong>sábado não conta</strong>.
            </li>
          </ul>
        </div>
      )}

      {/* Modal Editar Regra */}
      {regraEdit && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Editar Regra: {regraEdit.codigo}</h3>
              <button
                type="button"
                onClick={() => setRegraEdit(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSalvarRegra} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nome</label>
                <input
                  type="text"
                  required
                  value={rNome}
                  onChange={(e) => setRNome(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tipo de contagem
                  </label>
                  <select
                    value={rTipoDia}
                    onChange={(e) => setRTipoDia(e.target.value as TipoDiaRegra)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="dia_fixo">Dia fixo do mês</option>
                    <option value="dia_util_fiscal">N-ésimo dia útil (seg–sex)</option>
                    <option value="dia_util_salario_com_sabado">N-ésimo dia útil (sábado conta)</option>
                    <option value="ultimo_dia_util">Último dia útil (seg–sex)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Dia referência (ou N-ésimo útil)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={31}
                    value={rDiaRef}
                    onChange={(e) => setRDiaRef(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Meses após competência (offset)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={12}
                    value={rMesesOffset}
                    onChange={(e) => setRMesesOffset(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Dia não útil
                  </label>
                  <select
                    value={rAjuste}
                    onChange={(e) => setRAjuste(e.target.value as AjusteDiaNaoUtil)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="antecipa">Antecipa para dia útil anterior</option>
                    <option value="posterga">Posterga para 1º dia útil seguinte</option>
                    <option value="mantem">Mantém data exata</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Base legal / nota
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={rBaseLegal}
                  onChange={(e) => setRBaseLegal(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              {currentUser.papel === 'admin' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Regimes tributários aplicáveis
                  </label>
                  <div className="flex flex-wrap gap-3 text-xs text-slate-800">
                    {(['simples_nacional', 'lucro_presumido', 'lucro_real'] as const).map((reg) => {
                      const marcado = rRegimes.includes(reg);
                      return (
                        <label key={reg} className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={marcado}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setRRegimes((prev) => Array.from(new Set([...prev, reg])));
                              } else {
                                setRRegimes((prev) => prev.filter((item) => item !== reg));
                              }
                            }}
                          />
                          {formatarRegimeBR(reg)}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rAtivo}
                  onChange={(e) => setRAtivo(e.target.checked)}
                />
                Regra ativa na geração mensal
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRegraEdit(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvando}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {salvando ? 'Salvando...' : 'Salvar regra'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Feriado */}
      {feriadoModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {ferEditId ? 'Editar Feriado' : 'Novo Feriado'}
              </h3>
              <button
                type="button"
                onClick={() => setFeriadoModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSalvarFeriado} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
                <input
                  type="date"
                  required
                  value={fData}
                  onChange={(e) => setFData(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome do feriado
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={fNome}
                  onChange={(e) => setFNome(e.target.value)}
                  placeholder="Ex.: Revolução Constitucionalista (SP)"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Esfera</label>
                <select
                  value={fEsfera}
                  onChange={(e) => setFEsfera(e.target.value as EsferaFeriado)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="nacional">Nacional</option>
                  <option value="estadual">Estadual</option>
                  <option value="municipal">Municipal</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fRecorrente}
                    onChange={(e) => setFRecorrente(e.target.checked)}
                  />
                  Repete todos os anos no mesmo dia/mês
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fAtivo}
                    onChange={(e) => setFAtivo(e.target.checked)}
                  />
                  Feriado ativo no cálculo
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFeriadoModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvando}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {salvando ? 'Salvando...' : 'Salvar feriado'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
