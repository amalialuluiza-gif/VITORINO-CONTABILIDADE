import { LogIn, LogOut, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';

interface LoginGateProps {
  mode: 'unauthenticated' | 'checking' | 'unauthorized' | 'inactive';
  user: User | null;
  errorMsg: string | null;
  onLogin: () => void;
  onLogout: () => void;
}

export function LoginGate({ mode, user, errorMsg, onLogin, onLogout }: LoginGateProps) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5 text-slate-900">
            <ShieldCheck className="w-6 h-6 text-blue-700 shrink-0" />
            <h1 className="text-xl font-bold tracking-tight">ContábilPrazo</h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Controle interno de obrigações fiscais, contábeis e trabalhistas para escritórios de
            contabilidade (Simples Nacional e Lucro Presumido).
          </p>
        </div>

        {mode === 'checking' && (
          <div className="py-6 text-sm text-slate-600 border-t border-slate-100">
            Verificando credenciais e permissões do escritório...
          </div>
        )}

        {mode === 'unauthenticated' && (
          <div className="space-y-4 border-t border-slate-100 pt-5">
            {errorMsg && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {errorMsg}
              </div>
            )}
            <button
              type="button"
              onClick={onLogin}
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              Entrar com conta Google
            </button>
            <p className="text-xs text-slate-500 leading-relaxed">
              Conformidade LGPD: autenticação individual via Google sem armazenamento de senhas ou
              certificados digitais. Fuso horário America/Sao_Paulo e datas em dd/mm/aaaa.
            </p>
          </div>
        )}

        {mode === 'unauthorized' && (
          <div className="space-y-4 border-t border-slate-100 pt-5">
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-1.5">
              <p className="text-sm font-semibold text-amber-900">Acesso restrito ao escritório</p>
              <p className="text-xs text-amber-800 leading-relaxed">
                O e-mail <span className="font-mono-tabular font-medium">{user?.email}</span> ainda
                não foi autorizado pelo administrador deste painel. Solicite o convite na aba
                Equipe e Segurança.
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sair e trocar de conta
            </button>
          </div>
        )}

        {mode === 'inactive' && (
          <div className="space-y-4 border-t border-slate-100 pt-5">
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg space-y-1.5">
              <p className="text-sm font-semibold text-red-900">Usuário desativado</p>
              <p className="text-xs text-red-800 leading-relaxed">
                Seu acesso ({user?.email}) está inativo no momento. Contate o administrador do
                escritório.
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sair
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
