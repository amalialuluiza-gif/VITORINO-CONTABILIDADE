import { CheckCircle2, Clock, CircleDashed, Loader2 } from 'lucide-react';
import type { StatusObrigacao } from '../types';

interface StatusObrigacaoControlProps {
  status: StatusObrigacao;
  disabled?: boolean;
  loading?: boolean;
  labels?: Partial<Record<'pendente' | 'em_andamento' | 'enviado', string>>;
  onChange: (novoStatus: StatusObrigacao) => void;
}

const OPCOES_PRINCIPAIS: Array<{
  value: Exclude<StatusObrigacao, 'dispensado'>;
  label: string;
  activeClass: string;
  icon: typeof CircleDashed;
}> = [
  {
    value: 'pendente',
    label: 'Pendente',
    activeClass: 'bg-slate-900 text-white border-slate-900',
    icon: CircleDashed,
  },
  {
    value: 'em_andamento',
    label: 'Em andamento',
    activeClass: 'bg-amber-600 text-white border-amber-600',
    icon: Clock,
  },
  {
    value: 'enviado',
    label: 'Concluída',
    activeClass: 'bg-emerald-700 text-white border-emerald-700',
    icon: CheckCircle2,
  },
];

export function StatusObrigacaoControl({
  status,
  disabled = false,
  loading = false,
  labels,
  onChange,
}: StatusObrigacaoControlProps) {
  return (
    <div className="inline-flex flex-col items-start gap-1">
      <div
        role="group"
        aria-label="Controle de status da obrigação"
        className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 gap-0.5"
      >
        {OPCOES_PRINCIPAIS.map((op) => {
          const Icon = op.icon;
          const ativo = status === op.value;
          const labelTexto = labels?.[op.value] || op.label;
          return (
            <button
              key={op.value}
              type="button"
              disabled={disabled || loading}
              aria-pressed={ativo}
              onClick={() => {
                if (op.value !== status) {
                  onChange(op.value);
                }
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                ativo
                  ? op.activeClass
                  : 'border-transparent bg-transparent text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              {loading && ativo ? (
                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
              ) : (
                <Icon className="w-3 h-3 shrink-0" />
              )}
              <span>{labelTexto}</span>
            </button>
          );
        })}
      </div>
      {status === 'dispensado' && (
        <span className="text-[11px] font-medium text-slate-500">
          Marcada como Dispensada (clique acima para reativar)
        </span>
      )}
    </div>
  );
}
