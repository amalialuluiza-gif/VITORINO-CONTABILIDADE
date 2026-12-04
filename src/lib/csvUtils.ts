import type { Cliente, Obrigacao, RegimeTributario } from '../types';
import { formatarCompetenciaBR, formatarDataBR, formatarRegimeBR } from './fiscalEngine';

export function formatarCnpj(valor: string): string {
  const digits = valor.replace(/\D/g, '').slice(0, 14);
  if (digits.length !== 14) return valor.trim();
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

export function formatarCpf(valor: string): string {
  const digits = valor.replace(/\D/g, '').slice(0, 11);
  if (digits.length !== 11) return valor.trim();
  return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}

export function formatarCpfCnpj(valor: string): string {
  const digits = valor.replace(/\D/g, '');
  if (digits.length <= 11) {
    if (digits.length === 11) return formatarCpf(digits);
    return digits
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2');
  }
  const cnpjDigits = digits.slice(0, 14);
  if (cnpjDigits.length === 14) return formatarCnpj(cnpjDigits);
  return cnpjDigits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function validarCpfDigitos(valor: string): boolean {
  const cpf = valor.replace(/\D/g, '');
  if (cpf.length !== 11) return false;
  if (/^(\d)\1+$/.test(cpf)) return false;

  let soma = 0;
  for (let i = 0; i < 9; i++) soma += Number(cpf[i]) * (10 - i);
  let resto = (soma * 10) % 11;
  if (resto === 10) resto = 0;
  if (resto !== Number(cpf[9])) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) soma += Number(cpf[i]) * (11 - i);
  resto = (soma * 10) % 11;
  if (resto === 10) resto = 0;
  return resto === Number(cpf[10]);
}

export function validarCnpjDigitos(valor: string): boolean {
  const cnpj = valor.replace(/\D/g, '');
  if (cnpj.length !== 14) return false;
  if (/^(\d)\1+$/.test(cnpj)) return false;

  const calc = (base: string, pesos: number[]) => {
    const soma = base
      .split('')
      .reduce((acc, num, idx) => acc + Number(num) * pesos[idx], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const d1 = calc(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(cnpj.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(cnpj[12]) === d1 && Number(cnpj[13]) === d2;
}

export function validarCpfCnpjDigitos(valor: string): boolean {
  const digits = valor.replace(/\D/g, '');
  if (digits.length === 11) return validarCpfDigitos(digits);
  if (digits.length === 14) return validarCnpjDigitos(digits);
  return false;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  // Neutraliza CSV Formula Injection (Excel)
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(';') || safe.includes('"')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportarObrigacoesCsv(obrigacoes: Obrigacao[]): string {
  const headers = [
    'Cliente',
    'CNPJ / CPF',
    'Regime',
    'Competência',
    'Tipo',
    'Obrigação',
    'Vencimento',
    'Status',
    'Data Envio',
    'Recibo',
    'Responsável',
    'Última Alteração Por',
    'Observação',
  ];

  const rows = obrigacoes.map((ob) => [
    ob.clienteNome,
    ob.clienteCnpj,
    formatarRegimeBR(ob.regime),
    formatarCompetenciaBR(ob.competencia),
    ob.tipo === 'avulsa' ? 'Avulsa' : 'Recorrente',
    ob.nome,
    formatarDataBR(ob.vencimentoAtual),
    ob.status,
    ob.dataEnvio ? formatarDataBR(ob.dataEnvio) : '',
    ob.recibo,
    ob.responsavelNome,
    ob.alteradoPorNome,
    ob.observacao,
  ]);

  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(';'));
  return '\uFEFF' + lines.join('\r\n');
}

export function gerarModeloCsvClientes(): string {
  const headers = [
    'razao_social',
    'cnpj',
    'regime',
    'tem_empregados',
    'tem_pro_labore',
    'entrega_efd_reinf',
    'obriga_ecd',
    'declara_dms',
    'declara_sped_icms',
    'responsavel_nome',
    'ativo',
    'observacoes',
  ];
  const exemplo1 = [
    'Comércio Alpha Ltda',
    '11.222.333/0001-81',
    'simples_nacional',
    'sim',
    'sim',
    'nao',
    'nao',
    'nao',
    'nao',
    'Amália',
    'sim',
    'Anexo I',
  ];
  const exemplo2 = [
    'Serviços Beta S/S',
    '44.555.666/0001-22',
    'lucro_presumido',
    'sim',
    'sim',
    'sim',
    'sim',
    'sim',
    'sim',
    'Amália',
    'sim',
    'Distribuição de lucros acima da presunção',
  ];
  const exemplo3 = [
    'Indústria Gama S/A',
    '55.666.777/0001-33',
    'lucro_real',
    'sim',
    'sim',
    'sim',
    'sim',
    'nao',
    'sim',
    'Amália',
    'sim',
    'Apuração pelo Lucro Real',
  ];
  return (
    '\uFEFF' +
    [headers, exemplo1, exemplo2, exemplo3]
      .map((r) => r.map(escapeCsvCell).join(';'))
      .join('\r\n')
  );
}

export interface CsvClienteRow {
  linha: number;
  razaoSocial: string;
  cnpj: string;
  regime: RegimeTributario;
  temEmpregados: boolean;
  temProLabore: boolean;
  entregaEfdReinf: boolean;
  obrigaEcd: boolean;
  declaraDms: boolean;
  declaraSpedIcms: boolean;
  responsavelNome: string;
  ativo: boolean;
  observacoes: string;
}

function parseBoolPt(val: string | undefined, defaultValue = false): boolean {
  if (!val) return defaultValue;
  const norm = val.trim().toLowerCase();
  return ['sim', 's', 'true', '1', 'yes', 'y', 'ativo'].includes(norm);
}

export function parseRegimePt(val: string | undefined): RegimeTributario {
  const norm = (val || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!norm) return 'indefinido';
  if (norm.includes('presumido') || norm === 'lp') return 'lucro_presumido';
  if (norm.includes('real') || norm === 'lr') return 'lucro_real';
  if (
    norm.includes('simples') ||
    norm === 'sn' ||
    norm === 'simples_nacional' ||
    norm === 'mei'
  ) {
    return 'simples_nacional';
  }
  // Nunca presumir que ME/EPP ou porte genérico signifique Simples Nacional
  return 'indefinido';
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseCsvClientes(conteudo: string): {
  validos: CsvClienteRow[];
  erros: string[];
} {
  const clean = conteudo.replace(/^\uFEFF/, '');
  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { validos: [], erros: ['O arquivo CSV precisa conter cabeçalho e ao menos uma linha de dados.'] };
  }

  const delimiter = lines[0].includes(';') ? ';' : ',';
  const headers = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase().trim());

  const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));
  const iNome = idx(['razao_social', 'razaosocial', 'nome', 'cliente']);
  const iCnpj = idx(['cnpj', 'cpf', 'cpf_cnpj', 'cnpj_cpf', 'documento']);
  const iRegime = idx(['regime', 'regime_tributario']);
  const iEmp = idx(['tem_empregados', 'empregados']);
  const iPro = idx(['tem_pro_labore', 'pro_labore', 'prolabore']);
  const iReinf = idx(['entrega_efd_reinf', 'efd_reinf', 'reinf']);
  const iEcd = idx(['obriga_ecd', 'ecd']);
  const iDms = idx(['declara_dms', 'dms']);
  const iSpedIcms = idx(['declara_sped_icms', 'sped_icms', 'sped_fiscal', 'icms']);
  const iResp = idx(['responsavel_nome', 'responsavel']);
  const iAtivo = idx(['ativo', 'status']);
  const iObs = idx(['observacoes', 'obs']);

  if (iNome === -1 || iCnpj === -1) {
    return {
      validos: [],
      erros: ['Cabeçalho inválido: as colunas "razao_social" e "cnpj" (ou "cpf_cnpj") são obrigatórias.'],
    };
  }

  const validos: CsvClienteRow[] = [];
  const erros: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const razaoSocial = (cols[iNome] || '').trim().slice(0, 180);
    const cnpjRaw = (cols[iCnpj] || '').trim();
    const docDigits = cnpjRaw.replace(/\D/g, '');

    if (razaoSocial.length < 2) {
      erros.push(`Linha ${i + 1}: razão social / nome inválido.`);
      continue;
    }
    if (docDigits.length !== 14 && docDigits.length !== 11) {
      erros.push(`Linha ${i + 1} (${razaoSocial}): documento deve ter 14 dígitos (CNPJ) ou 11 dígitos (CPF).`);
      continue;
    }

    validos.push({
      linha: i + 1,
      razaoSocial,
      cnpj: docDigits.length === 11 ? formatarCpf(docDigits) : formatarCnpj(docDigits),
      regime: parseRegimePt(iRegime >= 0 ? cols[iRegime] : undefined),
      temEmpregados: parseBoolPt(iEmp >= 0 ? cols[iEmp] : undefined, false),
      temProLabore: parseBoolPt(iPro >= 0 ? cols[iPro] : undefined, true),
      entregaEfdReinf: parseBoolPt(iReinf >= 0 ? cols[iReinf] : undefined, false),
      obrigaEcd: parseBoolPt(iEcd >= 0 ? cols[iEcd] : undefined, false),
      declaraDms: parseBoolPt(iDms >= 0 ? cols[iDms] : undefined, false),
      declaraSpedIcms: parseBoolPt(iSpedIcms >= 0 ? cols[iSpedIcms] : undefined, false),
      responsavelNome: (iResp >= 0 ? cols[iResp] : '')?.trim() || '',
      ativo: parseBoolPt(iAtivo >= 0 ? cols[iAtivo] : undefined, true),
      observacoes: ((iObs >= 0 ? cols[iObs] : '') || '').slice(0, 500),
    });
  }

  return { validos, erros };
}

export function downloadArquivoTexto(conteudo: string, nomeArquivo: string, mimeType: string): void {
  const blob = new Blob([conteudo], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function sanitizarClienteParaBackup(c: Cliente): Omit<Cliente, 'memberUids'> {
  const { memberUids: _omit, ...rest } = c;
  return rest;
}
