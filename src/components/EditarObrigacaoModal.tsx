import { useState } from 'react';
import { Paperclip, Trash2, X } from 'lucide-react';
import type {
  CategoriaAba,
  MemberPrivate,
  Obrigacao,
  StaffMember,
  StatusObrigacao,
} from '../types';
import {
  CATEGORIAS_ABAS,
  classificarCategoriaObrigacao,
  formatarCompetenciaBR,
  formatarDataBR,
  hojeSaoPaulo,
} from '../lib/fiscalEngine';
import { atualizarObrigacao, excluirObrigacao } from '../services/firestoreService';

interface EditarObrigacaoModalProps {
  obrigacao: Obrigacao;
  qtdDocumentos: number;
  staff: StaffMember[];
  currentUser: MemberPrivate;
  memberUids: string[];
  onClose: () => void;
  onAbrirDocumentos: (obrigacaoId: string) => void;
  onConcluida?: (obrigacaoId: string) => void;
}

const STATUS_LABELS: Record<StatusObrigacao, string> = {
  pendente: 'Pendente',
  em_andamento: 'Em andamento',
  enviado: 'Concluída',
  dispensado: 'Dispensado',
};

export function EditarObrigacaoModal({
  obrigacao,
  qtdDocumentos,
  staff,
  currentUser,
  memberUids,
  onClose,
  onAbrirDocumentos,
  onConcluida,
}: EditarObrigacaoModalProps) {
  const hoje = hojeSaoPaulo();
  const [formStatus, setFormStatus] = useState<StatusObrigacao>(obrigacao.status);
  const [formVencimento, setFormVencimento] = useState(obrigacao.vencimentoAtual);
  const [formDataEnvio, setFormDataEnvio] = useState(obrigacao.dataEnvio || '');
  const [formRespId, setFormRespId] = useState(obrigacao.responsavelId);
  const [formRecibo, setFormRecibo] = useState(obrigacao.recibo || '');
  const [formObs, setFormObs] = useState(obrigacao.observacao || '');
  const [formCategoria, setFormCategoria] = useState<CategoriaAba>(() =>
    classificarCategoriaObrigacao(obrigacao)
  );
  const [salvando, setSalvando] = useState(false);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  const [erro, setErro] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(formVencimento)) {
      setErro('Informe uma data de vencimento válida.');
      return;
    }

    const resp = staff.find((s) => s.uid === formRespId);
    const dataEnvioFinal =
      formStatus === 'enviado' && !formDataEnvio ? hoje : formDataEnvio;
    const alterouVenc = formVencimento !== obrigacao.vencimentoOriginal;

    setSalvando(true);
    setErro('');
    try {
      await atualizarObrigacao(
        obrigacao.id,
        {
          status: formStatus,
          dataEnvio: dataEnvioFinal,
          recibo: formRecibo.trim().slice(0, 120),
          observacao: formObs.trim().slice(0, 600),
          categoriaAba: formCategoria,
          vencimentoAtual: formVencimento,
          vencimentoEditadoManual: obrigacao.vencimentoEditadoManual || alterouVenc,
          responsavelId: formRespId || obrigacao.responsavelId,
          responsavelNome: resp?.nome || obrigacao.responsavelNome,
        },
        `${obrigacao.nome} (${obrigacao.clienteNome}) → ${STATUS_LABELS[formStatus]}${
          formRecibo.trim() ? ` · Recibo: ${formRecibo.trim()}` : ''
        }`,
        currentUser.uid,
        currentUser.nome,
        memberUids
      );
      const markedConcluded = formStatus === 'enviado' && obrigacao.status !== 'enviado';
      onClose();
      if (markedConcluded && onConcluida) {
        onConcluida(obrigacao.id);
      }
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao salvar alterações.');
    } finally {
      setSalvando(false);
    }
  };

  const handleExcluir = async () => {
    if (currentUser.papel !== 'admin') return;
    setSalvando(true);
    setErro('');
    try {
      await excluirObrigacao(obrigacao, currentUser.uid, currentUser.nome, memberUids);
      onClose();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao excluir obrigação.');
      setSalvando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">{obrigacao.nome}</h3>
            <p className="text-xs text-slate-500">
              {obrigacao.clienteNome} · {formatarCompetenciaBR(obrigacao.competencia)} · Original:{' '}
              {formatarDataBR(obrigacao.vencimentoOriginal)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {erro && (
          <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
            {erro}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as StatusObrigacao)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="pendente">Pendente</option>
                <option value="em_andamento">Em andamento</option>
                <option value="enviado">Concluída</option>
                <option value="dispensado">Dispensado</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Vencimento (editável)
              </label>
              <input
                type="date"
                value={formVencimento}
                onChange={(e) => setFormVencimento(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Data de envio
              </label>
              <input
                type="date"
                value={formDataEnvio}
                onChange={(e) => setFormDataEnvio(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Responsável
              </label>
              <select
                value={formRespId}
                onChange={(e) => setFormRespId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {staff.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {s.nome}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Número do Recibo / Protocolo
              </label>
              <input
                type="text"
                maxLength={120}
                value={formRecibo}
                onChange={(e) => setFormRecibo(e.target.value)}
                placeholder="Ex.: 0000.1234.5678-90"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Aba / Categoria vinculada
              </label>
              <select
                value={formCategoria}
                onChange={(e) => setFormCategoria(e.target.value as CategoriaAba)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {CATEGORIAS_ABAS.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
                <option value="outras">Outras</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Observação</label>
            <textarea
              rows={3}
              maxLength={600}
              value={formObs}
              onChange={(e) => setFormObs(e.target.value)}
              placeholder="Anotações sobre retificação, conferência ou pendência de documento..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Última alteração por:{' '}
              <strong className="text-slate-700">{obrigacao.alteradoPorNome}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                const id = obrigacao.id;
                onClose();
                onAbrirDocumentos(id);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
            >
              <Paperclip className="w-3.5 h-3.5" />
              Documentos ({qtdDocumentos})
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
            {currentUser.papel === 'admin' ? (
              confirmandoExclusao ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={salvando}
                    onClick={handleExcluir}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
                  >
                    Confirmar exclusão
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmandoExclusao(false)}
                    className="px-2 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmandoExclusao(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Excluir
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvando}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {salvando ? 'Salvando...' : 'Salvar alteração'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
