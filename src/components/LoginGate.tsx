import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, LogIn, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import type { AuthMode } from '../services/firestoreService';

interface LoginGateProps {
  mode: 'unauthenticated' | 'checking' | 'unauthorized' | 'inactive';
  authMode: AuthMode;
  needsFirstRunClaim: boolean;
  attemptEmail: string | null;
  errorMsg: string | null;
  submitting: boolean;
  onLogin: (email: string, password: string) => Promise<void> | void;
  onClaimAdmin: (email: string, nome: string, password: string) => Promise<void> | void;
  onRegisterInvited: (email: string, password: string) => Promise<void> | void;
  onLogout: () => void;
}

type FormView = 'login' | 'claim' | 'invite';

export function LoginGate({
  mode,
  authMode,
  needsFirstRunClaim,
  attemptEmail,
  errorMsg,
  submitting,
  onLogin,
  onClaimAdmin,
  onRegisterInvited,
  onLogout,
}: LoginGateProps) {
  const [formView, setFormView] = useState<FormView>('login');
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (authMode === 'supabase' && formView !== 'login') {
      setFormView('login');
    } else if (!needsFirstRunClaim && formView === 'claim') {
      setFormView('login');
    }
  }, [authMode, needsFirstRunClaim, formView]);

  const handleSubmitLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    await onLogin(email, password);
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    await onClaimAdmin(email, nome, password);
  };

  const handleSubmitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    await onRegisterInvited(email, password);
  };

  const secondaryTab: FormView = needsFirstRunClaim ? 'claim' : 'invite';
  const secondaryLabel = needsFirstRunClaim ? 'Primeiro acesso' : 'Ativar convite';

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
            contabilidade (Simples Nacional, Lucro Presumido e Lucro Real).
          </p>
        </div>

        {mode === 'checking' && (
          <div className="py-6 text-sm text-slate-600 border-t border-slate-100">
            Verificando credenciais e permissões do escritório...
          </div>
        )}

        {mode === 'unauthenticated' && (
          <div className="space-y-4 border-t border-slate-100 pt-5">
            {authMode === 'local' && (
              <>
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 leading-relaxed">
                  As variáveis <code className="font-mono">SUPABASE_URL</code> e{' '}
                  <code className="font-mono">SUPABASE_ANON_KEY</code> (ou{' '}
                  <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code>) ainda não estão
                  definidas no ambiente do servidor. Enquanto não forem configuradas em Secrets, o
                  login opera no banco integrado.
                </div>

                <div className="flex border-b border-slate-200 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setFormView('login');
                      setPassword('');
                    }}
                    className={`flex-1 py-2.5 text-center border-b-2 transition-colors cursor-pointer ${
                      formView === 'login'
                        ? 'border-slate-900 text-slate-900'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Entrar (E-mail e Senha)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFormView(secondaryTab);
                      setPassword('');
                    }}
                    className={`flex-1 py-2.5 text-center border-b-2 transition-colors cursor-pointer ${
                      formView === secondaryTab
                        ? 'border-slate-900 text-slate-900'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {secondaryLabel}
                  </button>
                </div>
              </>
            )}

            {errorMsg && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg leading-relaxed">
                {errorMsg}
              </div>
            )}

            {formView === 'login' && (
              <form onSubmit={handleSubmitLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
                    E-mail
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="usuario@escritorio.com.br"
                    disabled={submitting}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                    Senha
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Digite sua senha"
                      disabled={submitting}
                      className="w-full px-3 py-2 pr-10 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  {submitting
                    ? 'Autenticando...'
                    : authMode === 'supabase'
                      ? 'Entrar com Supabase'
                      : 'Entrar'}
                </button>
              </form>
            )}

            {formView === 'claim' && authMode === 'local' && (
              <form onSubmit={handleSubmitClaim} className="space-y-4">
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900 leading-relaxed">
                  Primeiro acesso sem Supabase conectado: defina o administrador inicial para
                  liberar o painel de demonstração.
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="claim-nome" className="block text-xs font-semibold text-slate-700">
                    Nome completo
                  </label>
                  <input
                    id="claim-nome"
                    type="text"
                    required
                    minLength={2}
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    placeholder="Ex.: Amália Luiza"
                    disabled={submitting}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="claim-email" className="block text-xs font-semibold text-slate-700">
                    E-mail do administrador
                  </label>
                  <input
                    id="claim-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="usuario@escritorio.com.br"
                    disabled={submitting}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="claim-password" className="block text-xs font-semibold text-slate-700">
                    Senha inicial (mínimo 6 caracteres)
                  </label>
                  <div className="relative">
                    <input
                      id="claim-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Crie uma senha forte"
                      disabled={submitting}
                      className="w-full px-3 py-2 pr-10 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  {submitting ? 'Configurando...' : 'Definir senha inicial e entrar'}
                </button>
              </form>
            )}

            {formView === 'invite' && authMode === 'local' && (
              <form onSubmit={handleSubmitInvite} className="space-y-4">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 leading-relaxed">
                  Se o administrador já autorizou seu e-mail em Equipe e Segurança, defina sua senha
                  de acesso abaixo.
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="invite-email" className="block text-xs font-semibold text-slate-700">
                    E-mail convidado
                  </label>
                  <input
                    id="invite-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="colega@escritorio.com.br"
                    disabled={submitting}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="invite-password" className="block text-xs font-semibold text-slate-700">
                    Criar senha (mínimo 6 caracteres)
                  </label>
                  <div className="relative">
                    <input
                      id="invite-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Crie sua senha de acesso"
                      disabled={submitting}
                      className="w-full px-3 py-2 pr-10 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <UserCheck className="w-4 h-4" />
                  {submitting ? 'Ativando acesso...' : 'Ativar acesso e entrar'}
                </button>
              </form>
            )}

            <p className="text-xs text-slate-500 leading-relaxed pt-1">
              {authMode === 'supabase'
                ? 'Autenticação individual por e-mail e senha registrados no Supabase Auth. Fuso horário America/Sao_Paulo e datas em dd/mm/aaaa.'
                : 'Autenticação individual por e-mail e senha sem armazenamento de certificados digitais. Fuso horário America/Sao_Paulo e datas em dd/mm/aaaa.'}
            </p>
          </div>
        )}

        {mode === 'unauthorized' && (
          <div className="space-y-4 border-t border-slate-100 pt-5">
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-1.5">
              <p className="text-sm font-semibold text-amber-900">Acesso restrito ao escritório</p>
              <p className="text-xs text-amber-800 leading-relaxed">
                O e-mail <span className="font-mono-tabular font-medium">{attemptEmail}</span> ainda
                não foi autorizado pelo administrador deste painel. Solicite o convite na aba Equipe
                e Segurança.
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Voltar para login
            </button>
          </div>
        )}

        {mode === 'inactive' && (
          <div className="space-y-4 border-t border-slate-100 pt-5">
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg space-y-1.5">
              <p className="text-sm font-semibold text-red-900">Usuário desativado</p>
              <p className="text-xs text-red-800 leading-relaxed">
                Seu acesso ({attemptEmail}) está inativo no momento. Contate o administrador do
                escritório.
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Voltar para login
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
