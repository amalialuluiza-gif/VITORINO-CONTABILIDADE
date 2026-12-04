import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DocumentoObrigacao,
  MemberPrivate,
  Obrigacao,
  StatusObrigacao,
} from '../types';
import {
  classificarCategoriaObrigacao,
  formatarCompetenciaBR,
  formatarDataBR,
  formatarDataHoraBR,
  hojeSaoPaulo,
} from '../lib/fiscalEngine';
import {
  ACCEPT_INPUT_FILES,
  baixarDocumentoIndividual,
  baixarTodosDocumentosZip,
  carregarBlobDocumento,
  excluirDocumentoObrigacao,
  formatarTamanhoArquivo,
  uploadDocumentosObrigacao,
} from '../services/documentService';
import { atualizarObrigacao } from '../services/firestoreService';

interface DocumentosObrigacaoModalProps {
  obrigacao: Obrigacao;
  documentos: DocumentoObrigacao[];
  currentUser: MemberPrivate;
  memberUids: string[];
  onClose: () => void;
}

const STATUS_LABEL: Record<StatusObrigacao, string> = {
  pendente: 'Pendente',
  em_andamento: 'Em andamento',
  enviado: 'Concluída',
  dispensado: 'Dispensado',
};

export function DocumentosObrigacaoModal({
  obrigacao,
  documentos,
  currentUser,
  memberUids,
  onClose,
}: DocumentosObrigacaoModalProps) {
  const isDms =
    obrigacao.categoriaAba === 'dms' || classificarCategoriaObrigacao(obrigacao) === 'dms';
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [enviandoArquivos, setEnviandoArquivos] = useState(false);
  const [alterandoStatus, setAlterandoStatus] = useState(false);
  const [baixandoZip, setBaixandoZip] = useState(false);
  const [baixandoDocId, setBaixandoDocId] = useState<string | null>(null);
  const [confirmandoExclusaoId, setConfirmandoExclusaoId] = useState<string | null>(null);
  const [excluindoId, setExcluindoId] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  // Preview inline
  const [previewDoc, setPreviewDoc] = useState<DocumentoObrigacao | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTextoXml, setPreviewTextoXml] = useState<string | null>(null);
  const [carregandoPreview, setCarregandoPreview] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const fecharPreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewTextoXml(null);
    setPreviewDoc(null);
  };

  const handleAlterarStatus = async (novoStatus: StatusObrigacao) => {
    if (novoStatus === obrigacao.status) return;
    setAlterandoStatus(true);
    setErro('');
    setSucesso('');
    const hoje = hojeSaoPaulo();
    try {
      await atualizarObrigacao(
        obrigacao.id,
        {
          status: novoStatus,
          dataEnvio: novoStatus === 'enviado' ? obrigacao.dataEnvio || hoje : obrigacao.dataEnvio,
        },
        `${obrigacao.nome} (${obrigacao.clienteNome}) → ${STATUS_LABEL[novoStatus]}`,
        currentUser.uid,
        currentUser.nome,
        memberUids
      );
      setSucesso(
        novoStatus === 'enviado'
          ? 'Obrigação marcada como Concluída. Agora você pode anexar as guias, declarações ou recibos.'
          : `Status atualizado para ${STATUS_LABEL[novoStatus]}. Os documentos existentes permanecem preservados.`
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao atualizar o status.');
    } finally {
      setAlterandoStatus(false);
    }
  };

  const processarArquivos = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const arquivos = Array.from(fileList);
    setEnviandoArquivos(true);
    setErro('');
    setSucesso('');
    try {
      const enviados = await uploadDocumentosObrigacao({
        arquivos,
        obrigacao,
        autorUid: currentUser.uid,
        autorNome: currentUser.nome,
        memberUids,
      });
      setSucesso(
        enviados.length === 1
          ? `Documento "${enviados[0].nomeArquivo}" anexado com sucesso.`
          : `${enviados.length} documentos anexados com sucesso.`
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao enviar arquivo(s).');
    } finally {
      setEnviandoArquivos(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleVisualizar = async (docMeta: DocumentoObrigacao) => {
    if (previewDoc?.id === docMeta.id) {
      fecharPreview();
      return;
    }
    fecharPreview();
    setPreviewDoc(docMeta);
    setCarregandoPreview(true);
    setErro('');
    try {
      const blob = await carregarBlobDocumento(docMeta, currentUser.uid);
      if (docMeta.extensao === 'xml') {
        const texto = await blob.text();
        setPreviewTextoXml(texto);
      } else if (['pdf', 'jpg', 'jpeg', 'png'].includes(docMeta.extensao)) {
        const url = URL.createObjectURL(blob);
        setPreviewUrl(url);
      } else {
        setPreviewUrl(null);
        setPreviewTextoXml(null);
      }
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível carregar a visualização.');
      setPreviewDoc(null);
    } finally {
      setCarregandoPreview(false);
    }
  };

  const handleBaixarIndividual = async (docMeta: DocumentoObrigacao) => {
    setBaixandoDocId(docMeta.id);
    setErro('');
    try {
      await baixarDocumentoIndividual(docMeta, currentUser.uid);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao baixar documento.');
    } finally {
      setBaixandoDocId(null);
    }
  };

  const handleBaixarTodos = async () => {
    if (documentos.length === 0) return;
    setBaixandoZip(true);
    setErro('');
    try {
      await baixarTodosDocumentosZip(obrigacao, documentos, currentUser.uid);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao gerar pacote de download.');
    } finally {
      setBaixandoZip(false);
    }
  };

  const handleExcluir = async (docMeta: DocumentoObrigacao) => {
    setExcluindoId(docMeta.id);
    setErro('');
    setSucesso('');
    try {
      await excluirDocumentoObrigacao(
        docMeta,
        currentUser.uid,
        currentUser.nome,
        memberUids
      );
      if (previewDoc?.id === docMeta.id) fecharPreview();
      setConfirmandoExclusaoId(null);
      setSucesso(`Arquivo "${docMeta.nomeArquivo}" excluído.`);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao excluir documento.');
    } finally {
      setExcluindoId(null);
    }
  };

  const iconeArquivo = (ext: DocumentoObrigacao['extensao']) => {
    if (['jpg', 'jpeg', 'png'].includes(ext)) return <ImageIcon className="w-4 h-4 text-blue-700" />;
    if (['xls', 'xlsx'].includes(ext)) return <FileSpreadsheet className="w-4 h-4 text-emerald-700" />;
    return <FileText className="w-4 h-4 text-slate-700" />;
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Cabeçalho */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-white">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold text-slate-900 truncate">{obrigacao.nome}</h3>
              <span className="text-xs font-mono-tabular px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                {formatarCompetenciaBR(obrigacao.competencia)}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              <strong className="text-slate-800">{obrigacao.clienteNome}</strong> ·{' '}
              <span className="font-mono-tabular">{obrigacao.clienteCnpj}</span> · Vencimento:{' '}
              <span className="font-mono-tabular">{formatarDataBR(obrigacao.vencimentoAtual)}</span> ·
              Responsável: {obrigacao.responsavelNome}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer shrink-0"
            aria-label="Fechar janela de documentos"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Status + Rastreabilidade */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {obrigacao.criadoPorNome && (
                  <span>
                    Criado por: <strong className="text-slate-800">{obrigacao.criadoPorNome}</strong>
                  </span>
                )}
                <span>
                  Última alteração:{' '}
                  <strong className="text-slate-800">{obrigacao.alteradoPorNome}</strong>
                  {obrigacao.alteradoEmIso ? ` (${formatarDataHoraBR(obrigacao.alteradoEmIso)})` : ''}
                </span>
              </div>
              {obrigacao.status === 'enviado' && (
                <div className="flex items-center gap-1.5 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Concluída
                    {obrigacao.concluidoPorNome ? ` por ${obrigacao.concluidoPorNome}` : ''}
                    {obrigacao.dataConclusao
                      ? ` em ${formatarDataHoraBR(obrigacao.dataConclusao)}`
                      : obrigacao.dataEnvio
                        ? ` em ${formatarDataBR(obrigacao.dataEnvio)}`
                        : ''}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label className="text-xs font-medium text-slate-700" htmlFor="modal-doc-status">
                Status:
              </label>
              <select
                id="modal-doc-status"
                disabled={alterandoStatus}
                value={obrigacao.status}
                onChange={(e) => handleAlterarStatus(e.target.value as StatusObrigacao)}
                className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-900 cursor-pointer"
              >
                <option value="pendente">Pendente</option>
                <option value="em_andamento">Em andamento</option>
                <option value="enviado">Concluída</option>
                <option value="dispensado">Dispensado</option>
              </select>
            </div>
          </div>

          {erro && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {erro}
            </div>
          )}

          {sucesso && (
            <div className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              {sucesso}
            </div>
          )}

          {obrigacao.status === 'enviado' && documentos.length === 0 && (
            <div className="p-3.5 text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded-lg flex items-center gap-2">
              <Paperclip className="w-4 h-4 text-blue-700 shrink-0" />
              <span>
                {isDms ? (
                  <>
                    Esta DMS está <strong>Concluída</strong>. Anexe abaixo o{' '}
                    <strong>boleto do ISS</strong> e os comprovantes de entrega vinculados ao
                    cliente e à competência.
                  </>
                ) : (
                  <>
                    Esta obrigação está <strong>Concluída</strong>. Anexe abaixo as declarações
                    transmitidas, recibos, guias ou comprovantes para mantê-los vinculados ao
                    cliente e à competência.
                  </>
                )}
              </span>
            </div>
          )}

          {isDms && obrigacao.status !== 'enviado' && (
            <div className="p-3.5 text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
              <span>
                Marque esta DMS como <strong>Concluída</strong> para liberar o anexo do{' '}
                <strong>boleto do ISS</strong>.
              </span>
              <button
                type="button"
                disabled={alterandoStatus}
                onClick={() => handleAlterarStatus('enviado')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Marcar como Concluída
              </button>
            </div>
          )}

          {/* Área de Upload Múltiplo */}
          <div className="border border-dashed border-slate-300 rounded-xl p-5 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Upload className="w-4 h-4 text-blue-700" />
                {isDms ? 'Anexar Boleto do ISS e Comprovantes (DMS)' : 'Anexar Documentos e Guias'}
              </div>
              <p className="text-xs text-slate-600">
                {isDms
                  ? 'Anexe o boleto do ISS, recibo da DMS ou comprovantes (máx. 5 MB por arquivo). Aceitos: PDF, JPG, JPEG, PNG, XML, XLS, XLSX, DOC e DOCX.'
                  : 'Selecione um ou vários arquivos por vez (máx. 5 MB por arquivo). Formatos aceitos: PDF, JPG, JPEG, PNG, XML, XLS, XLSX, DOC e DOCX.'}
              </p>
            </div>

            <div className="shrink-0">
              <input
                ref={inputRef}
                type="file"
                multiple
                accept={ACCEPT_INPUT_FILES}
                onChange={(e) => processarArquivos(e.target.files)}
                className="hidden"
                id="upload-docs-obrigacao"
              />
              <button
                type="button"
                disabled={enviandoArquivos || (isDms && obrigacao.status !== 'enviado')}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {enviandoArquivos ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Enviando...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    {isDms ? 'Selecionar Boleto do ISS' : 'Selecionar Arquivos'}
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Lista de Documentos Anexados */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-semibold text-slate-800">
                Documentos vinculados ({documentos.length})
              </div>
              {documentos.length > 0 && (
                <button
                  type="button"
                  disabled={baixandoZip}
                  onClick={handleBaixarTodos}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                >
                  {baixandoZip ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Archive className="w-3.5 h-3.5" />
                  )}
                  {documentos.length === 1
                    ? 'Baixar documento'
                    : `Baixar todos (.zip — ${documentos.length})`}
                </button>
              )}
            </div>

            {documentos.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Nenhum documento anexado a esta obrigação ainda.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {documentos.map((docMeta) => {
                  const isPreviewOpen = previewDoc?.id === docMeta.id;
                  const confirmando = confirmandoExclusaoId === docMeta.id;
                  return (
                    <div
                      key={docMeta.id}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="mt-0.5 shrink-0">{iconeArquivo(docMeta.extensao)}</div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 truncate">
                            {docMeta.nomeArquivo}
                          </div>
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span className="uppercase font-mono-tabular">{docMeta.extensao}</span>
                            <span className="font-mono-tabular">
                              {formatarTamanhoArquivo(docMeta.tamanhoBytes)}
                            </span>
                            <span className="font-mono-tabular">
                              Enviado em {formatarDataHoraBR(docMeta.enviadoEmIso)}
                            </span>
                            <span>Por: {docMeta.enviadoPorNome}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleVisualizar(docMeta)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                            isPreviewOpen
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {isPreviewOpen ? 'Ocultar' : 'Visualizar'}
                        </button>

                        <button
                          type="button"
                          disabled={baixandoDocId === docMeta.id}
                          onClick={() => handleBaixarIndividual(docMeta)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                        >
                          {baixandoDocId === docMeta.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          Baixar
                        </button>

                        {confirmando ? (
                          <div className="inline-flex items-center gap-1 pl-1">
                            <button
                              type="button"
                              disabled={excluindoId === docMeta.id}
                              onClick={() => handleExcluir(docMeta)}
                              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                            >
                              {excluindoId === docMeta.id ? 'Excluindo...' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmandoExclusaoId(null)}
                              className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmandoExclusaoId(docMeta.id)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-red-700 bg-white border border-slate-200 rounded-md hover:bg-red-50 cursor-pointer"
                            aria-label={`Excluir ${docMeta.nomeArquivo}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Painel de Visualização Inline */}
          {previewDoc && (
            <div className="border border-slate-300 rounded-xl overflow-hidden bg-white">
              <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between gap-3">
                <span className="text-xs font-semibold truncate">
                  Visualização: {previewDoc.nomeArquivo}
                </span>
                <button
                  type="button"
                  onClick={fecharPreview}
                  className="text-xs text-slate-300 hover:text-white cursor-pointer shrink-0"
                >
                  Fechar visualização
                </button>
              </div>

              {carregandoPreview ? (
                <div className="p-8 flex items-center justify-center gap-2 text-xs text-slate-600">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Carregando arquivo...
                </div>
              ) : previewDoc.extensao === 'pdf' && previewUrl ? (
                <iframe
                  title={`Pré-visualização ${previewDoc.nomeArquivo}`}
                  src={previewUrl}
                  className="w-full h-[460px] bg-slate-100"
                />
              ) : ['jpg', 'jpeg', 'png'].includes(previewDoc.extensao) && previewUrl ? (
                <div className="p-4 bg-slate-100 flex justify-center">
                  <img
                    src={previewUrl}
                    alt={previewDoc.nomeArquivo}
                    className="max-h-[460px] max-w-full object-contain rounded border border-slate-200 bg-white"
                  />
                </div>
              ) : previewDoc.extensao === 'xml' && previewTextoXml !== null ? (
                <pre className="p-4 text-xs font-mono text-slate-800 bg-slate-50 max-h-[380px] overflow-auto whitespace-pre-wrap break-all">
                  {previewTextoXml}
                </pre>
              ) : (
                <div className="p-6 text-center space-y-3 bg-slate-50">
                  <p className="text-xs text-slate-600">
                    A visualização direta no navegador não está disponível para arquivos{' '}
                    <strong className="uppercase">{previewDoc.extensao}</strong>. Faça o download
                    para abrir no aplicativo correspondente.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleBaixarIndividual(previewDoc)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Baixar {previewDoc.nomeArquivo}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
