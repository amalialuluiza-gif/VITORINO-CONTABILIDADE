import JSZip from 'jszip';
import { apiFetch, notifyWorkspaceSync } from './firestoreService';
import type {
  DocumentoObrigacao,
  ExtensaoDocumento,
  Obrigacao,
} from '../types';

export const EXTENSOES_ACEITAS: ExtensaoDocumento[] = [
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'xml',
  'xls',
  'xlsx',
  'doc',
  'docx',
];

export const ACCEPT_INPUT_FILES = '.pdf,.jpg,.jpeg,.png,.xml,.xls,.xlsx,.doc,.docx';
export const MAX_DOCUMENTO_BYTES = 5 * 1024 * 1024; // 5 MB por arquivo

const MIME_BY_EXT: Record<ExtensaoDocumento, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  xml: 'application/xml',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const blockSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += blockSize) {
    const chunk = bytes.subarray(i, i + blockSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function formatarTamanhoArquivo(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extrairExtensaoValida(nomeArquivo: string): ExtensaoDocumento | null {
  const ext = nomeArquivo.split('.').pop()?.toLowerCase() || '';
  if ((EXTENSOES_ACEITAS as string[]).includes(ext)) {
    return ext as ExtensaoDocumento;
  }
  return null;
}

export async function uploadDocumentosObrigacao(params: {
  arquivos: File[];
  obrigacao: Obrigacao;
  autorUid: string;
  autorNome: string;
  memberUids: string[];
}): Promise<DocumentoObrigacao[]> {
  const { arquivos, obrigacao, memberUids } = params;
  const criados: DocumentoObrigacao[] = [];

  for (const file of arquivos) {
    const ext = extrairExtensaoValida(file.name);
    if (!ext) {
      throw new Error(
        `Formato não suportado (${file.name}). Aceitos: PDF, JPG, JPEG, PNG, XML, XLS, XLSX, DOC e DOCX.`
      );
    }
    if (file.size <= 0 || file.size > MAX_DOCUMENTO_BYTES) {
      throw new Error(
        `O arquivo "${file.name}" excede o limite de 5 MB ou está vazio.`
      );
    }

    const buffer = await file.arrayBuffer();
    const conteudoBase64 = arrayBufferToBase64(buffer);
    const mimeType = (file.type || MIME_BY_EXT[ext]).slice(0, 120);

    const meta = await apiFetch<DocumentoObrigacao>('/api/documentos', {
      method: 'POST',
      body: JSON.stringify({
        obrigacaoId: obrigacao.id,
        nomeArquivo: file.name.trim().slice(0, 200),
        extensao: ext,
        mimeType,
        tamanhoBytes: file.size,
        conteudoBase64,
        memberUids,
      }),
    });

    criados.push(meta);
  }

  if (criados.length > 0) {
    notifyWorkspaceSync();
  }

  return criados;
}

export async function carregarBlobDocumento(
  docMeta: DocumentoObrigacao,
  _currentUid: string
): Promise<Blob> {
  const data = await apiFetch<{
    nomeArquivo: string;
    mimeType: string;
    conteudoBase64: string;
  }>(`/api/documentos/${encodeURIComponent(docMeta.id)}/content`);

  const bytes = base64ToUint8Array(data.conteudoBase64);
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  return new Blob([buffer], {
    type: data.mimeType || docMeta.mimeType || 'application/octet-stream',
  });
}

export function acionarDownloadBlob(blob: Blob, nomeArquivo: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function baixarDocumentoIndividual(
  docMeta: DocumentoObrigacao,
  currentUid: string
): Promise<void> {
  const blob = await carregarBlobDocumento(docMeta, currentUid);
  acionarDownloadBlob(blob, docMeta.nomeArquivo);
}

export async function baixarTodosDocumentosZip(
  obrigacao: Obrigacao,
  documentos: DocumentoObrigacao[],
  currentUid: string
): Promise<void> {
  if (documentos.length === 0) return;

  if (documentos.length === 1) {
    await baixarDocumentoIndividual(documentos[0], currentUid);
    return;
  }

  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const item of documentos) {
    const blob = await carregarBlobDocumento(item, currentUid);
    const count = usedNames.get(item.nomeArquivo) || 0;
    usedNames.set(item.nomeArquivo, count + 1);
    const finalName =
      count === 0 ? item.nomeArquivo : `(${count + 1})_${item.nomeArquivo}`;
    zip.file(finalName, blob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const slug = `${obrigacao.clienteNome}_${obrigacao.nome}_${obrigacao.competencia}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 80);
  acionarDownloadBlob(zipBlob, `${slug}_documentos.zip`);
}

export async function excluirDocumentoObrigacao(
  docMeta: DocumentoObrigacao,
  _autorUid: string,
  _autorNome: string,
  _memberUids: string[]
): Promise<void> {
  await apiFetch(`/api/documentos/${encodeURIComponent(docMeta.id)}`, {
    method: 'DELETE',
  });
  notifyWorkspaceSync();
}
