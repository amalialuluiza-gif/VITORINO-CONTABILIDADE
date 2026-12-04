import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';

const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
dotenv.config();

import {
  PUBLIC_WORKSPACE_MEMBER,
  requireActiveMember,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  createSupabaseAuthClient,
  isCloudSqlConfigured,
  isSupabaseAuthConfigured,
  runWithSupabaseUserToken,
} from './src/lib/supabase-admin.ts';
import { signLocalSessionToken } from './src/lib/passwordAuth.ts';
import {
  claimLocalAdminRepo,
  loginLocalWithPasswordRepo,
  registerInvitedLocalRepo,
} from './src/db/repository.ts';
import {
  alternarStatusMembro as alternarStatusMembroRepo,
  atualizarObrigacao as atualizarObrigacaoRepo,
  carregarBootstrap as carregarBootstrapRepo,
  criarConviteEquipe as criarConviteEquipeRepo,
  criarTarefaAvulsa as criarTarefaAvulsaRepo,
  excluirCliente as excluirClienteRepo,
  excluirDocumento as excluirDocumentoRepo,
  excluirFeriado as excluirFeriadoRepo,
  excluirObrigacao as excluirObrigacaoRepo,
  excluirObrigacoesDasLegadas as excluirObrigacoesDasLegadasRepo,
  excluirRegra as excluirRegraRepo,
  executarSaneamentoTributario as executarSaneamentoTributarioRepo,
  gravarObrigacoesEmLote as gravarObrigacoesEmLoteRepo,
  importarClientesEmLote as importarClientesEmLoteRepo,
  inicializarRegrasEFeriadosPadrao as inicializarRegrasEFeriadosPadraoRepo,
  limparObrigacoesDmsNaoCadastradas as limparObrigacoesDmsNaoCadastradasRepo,
  obterConteudoDocumento as obterConteudoDocumentoRepo,
  removerConviteEquipe as removerConviteEquipeRepo,
  restaurarBackupJson as restaurarBackupJsonRepo,
  salvarCliente as salvarClienteRepo,
  salvarFeriado as salvarFeriadoRepo,
  salvarRegra as salvarRegraRepo,
  sincronizarAcessoEquipe as sincronizarAcessoEquipeRepo,
  sincronizarRegrasPadraoFaltantes as sincronizarRegrasPadraoFaltantesRepo,
  uploadDocumento as uploadDocumentoRepo,
  verificarOuProvisionarUsuario as verificarOuProvisionarUsuarioRepo,
} from './src/db/dataProvider.ts';
import type { ExtensaoDocumento, StatusObrigacao } from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);
const EXTENSOES_VALIDAS = new Set<ExtensaoDocumento>([
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'xml',
  'xls',
  'xlsx',
  'doc',
  'docx',
]);
const STATUS_VALIDOS = new Set<StatusObrigacao>([
  'pendente',
  'em_andamento',
  'enviado',
  'dispensado',
]);
const MAX_DOC_BYTES = 5 * 1024 * 1024;

function isValidIdParam(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function isValidEmailInput(email: unknown): email is string {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  return trimmed.length >= 5 && trimmed.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

function formatSupabaseAuthErrorMessage(rawMessage: string | undefined): {
  status: number;
  message: string;
} {
  const lower = (rawMessage || '').toLowerCase();
  if (lower.includes('email not confirmed')) {
    return {
      status: 401,
      message:
        'E-mail ainda não confirmado no Supabase. Confirme o usuário no painel Authentication do Supabase antes de entrar.',
    };
  }
  if (lower.includes('invalid login credentials')) {
    return {
      status: 401,
      message: 'E-mail ou senha inválidos no Supabase.',
    };
  }
  if (lower.includes('invalid api key') || lower.includes('apikey')) {
    return {
      status: 502,
      message: 'Chave do Supabase inválida. Verifique SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY.',
    };
  }
  if (lower.includes('fetch failed') || lower.includes('enotfound') || lower.includes('econnrefused')) {
    return {
      status: 502,
      message: 'Não foi possível conectar ao servidor do Supabase. Verifique SUPABASE_URL.',
    };
  }
  return {
    status: 401,
    message: rawMessage
      ? `Não foi possível autenticar no Supabase: ${rawMessage}`
      : 'E-mail ou senha inválidos no Supabase.',
  };
}

async function startServer() {
  const app = express();

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '15mb' }));

  // Healthcheck leve sem query ao banco no startup
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Acesso público direto sem necessidade de autenticação
  app.get('/api/auth/config', (_req, res) => {
    return res.json({
      authMode: 'public',
      needsFirstRunClaim: false,
      member: PUBLIC_WORKSPACE_MEMBER,
    });
  });

  // Login com e-mail e senha (Supabase Auth prioritário ou fallback PostgreSQL integrado)
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body || {};
      if (!isValidEmailInput(email) || typeof password !== 'string' || password.length === 0 || password.length > 256) {
        return res.status(400).json({ error: 'Informe um e-mail válido e sua senha.' });
      }
      const emailLower = email.trim().toLowerCase();

      if (isSupabaseAuthConfigured()) {
        const supabaseAuth = createSupabaseAuthClient();
        const { data, error } = await supabaseAuth.auth.signInWithPassword({
          email: emailLower,
          password,
        });

        if (error || !data?.user || !data?.session?.access_token) {
          const mapped = formatSupabaseAuthErrorMessage(error?.message);
          return res.status(mapped.status).json({ error: mapped.message });
        }

        const accessToken = data.session.access_token;
        const result = await runWithSupabaseUserToken(accessToken, () =>
          verificarOuProvisionarUsuarioRepo({
            uid: data.user.id,
            email: data.user.email || emailLower,
            displayName:
              typeof data.user.user_metadata?.full_name === 'string'
                ? data.user.user_metadata.full_name
                : undefined,
          })
        );

        if (result.status === 'nao_autorizado') {
          return res.status(403).json({
            status: 'nao_autorizado',
            error: 'Este e-mail ainda não foi autorizado pelo administrador do escritório.',
          });
        }
        if (result.status === 'inativo') {
          return res.status(403).json({
            status: 'inativo',
            error: 'Seu acesso está desativado no sistema.',
          });
        }

        return res.json({
          status: 'autorizado',
          accessToken,
          refreshToken: data.session.refresh_token || null,
          member: result.member,
        });
      }

      if (!isCloudSqlConfigured()) {
        return res.status(503).json({
          error:
            'Supabase não configurado neste servidor. Defina SUPABASE_URL e SUPABASE_ANON_KEY nas variáveis de ambiente.',
        });
      }

      const localResult = await loginLocalWithPasswordRepo({
        email: emailLower,
        password,
      });

      if (localResult.status === 'invalido') {
        return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
      }
      if (localResult.status === 'convite_pendente') {
        return res.status(409).json({
          status: 'convite_pendente',
          error: 'Convite localizado. Utilize a opção "Ativar convite" para definir sua senha.',
        });
      }
      if (localResult.status === 'inativo' || !localResult.member) {
        return res.status(403).json({
          status: 'inativo',
          error: 'Seu acesso está desativado no sistema.',
        });
      }

      const accessToken = signLocalSessionToken({
        uid: localResult.member.uid,
        email: localResult.member.email,
      });
      return res.json({
        status: 'autorizado',
        accessToken,
        refreshToken: null,
        member: localResult.member,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : '';
      const causeMsg =
        error instanceof Error && error.cause && typeof (error.cause as { message?: string }).message === 'string'
          ? (error.cause as { message: string }).message
          : '';
      const combined = `${msg} ${causeMsg}`.toLowerCase();
      if (combined.includes('does not exist') || combined.includes('pgrst205') || combined.includes('42p01')) {
        return res.status(500).json({
          error:
            'As tabelas do banco ainda não foram criadas no Supabase. Execute as migrations da pasta supabase/migrations no SQL Editor.',
        });
      }
      console.error('Error in POST /api/auth/login:', error);
      return res.status(500).json({ error: 'Falha ao autenticar usuário.' });
    }
  });

  // Configuração inicial da senha do administrador quando Supabase ainda não foi conectado
  app.post('/api/auth/claim-admin', async (req: Request, res: Response) => {
    try {
      if (isSupabaseAuthConfigured()) {
        return res.status(403).json({ error: 'A autenticação é gerenciada diretamente pelo Supabase Auth.' });
      }
      if (!isCloudSqlConfigured()) {
        return res.status(503).json({ error: 'Banco de dados não configurado neste servidor.' });
      }
      const { email, nome, password } = req.body || {};
      if (
        !isValidEmailInput(email) ||
        typeof nome !== 'string' ||
        nome.trim().length < 2 ||
        typeof password !== 'string' ||
        password.length < 6 ||
        password.length > 256
      ) {
        return res.status(400).json({
          error: 'Preencha nome (mín. 2 caracteres), e-mail válido e senha com pelo menos 6 caracteres.',
        });
      }

      const member = await claimLocalAdminRepo({
        email: email.trim().toLowerCase(),
        nome: nome.trim(),
        password,
      });
      const accessToken = signLocalSessionToken({
        uid: member.uid,
        email: member.email,
      });
      return res.json({
        status: 'autorizado',
        accessToken,
        refreshToken: null,
        member,
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('já foi configurada')) {
        return res.status(409).json({ error: error.message });
      }
      console.error('Error in POST /api/auth/claim-admin:', error);
      return res.status(500).json({ error: 'Falha ao configurar administrador inicial.' });
    }
  });

  // Ativação de acesso para colega convidado quando em modo PostgreSQL local
  app.post('/api/auth/register-invited', async (req: Request, res: Response) => {
    try {
      if (isSupabaseAuthConfigured()) {
        return res.status(403).json({ error: 'O acesso de convidados é autenticado pelo Supabase Auth.' });
      }
      if (!isCloudSqlConfigured()) {
        return res.status(503).json({ error: 'Banco de dados não configurado neste servidor.' });
      }
      const { email, password } = req.body || {};
      if (!isValidEmailInput(email) || typeof password !== 'string' || password.length < 6 || password.length > 256) {
        return res.status(400).json({
          error: 'Informe o e-mail convidado e uma senha com pelo menos 6 caracteres.',
        });
      }

      const member = await registerInvitedLocalRepo({
        email: email.trim().toLowerCase(),
        password,
      });
      const accessToken = signLocalSessionToken({
        uid: member.uid,
        email: member.email,
      });
      return res.json({
        status: 'autorizado',
        accessToken,
        refreshToken: null,
        member,
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('convite')) {
        return res.status(403).json({ error: error.message });
      }
      if (error instanceof Error && error.message.includes('cadastrada')) {
        return res.status(409).json({ error: error.message });
      }
      console.error('Error in POST /api/auth/register-invited:', error);
      return res.status(500).json({ error: 'Falha ao ativar convite do usuário.' });
    }
  });

  // Renovação de token Supabase em memória
  app.post('/api/auth/refresh', async (req: Request, res: Response) => {
    try {
      const { refreshToken } = req.body || {};
      if (!isSupabaseAuthConfigured() || typeof refreshToken !== 'string' || !refreshToken.trim()) {
        return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
      }
      const supabaseAuth = createSupabaseAuthClient();
      const { data, error } = await supabaseAuth.auth.refreshSession({
        refresh_token: refreshToken.trim(),
      });
      if (error || !data?.session?.access_token) {
        return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
      }
      return res.json({
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token || null,
      });
    } catch (error) {
      console.error('Error in POST /api/auth/refresh:', error);
      return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
    }
  });

  // Validação/re-sincronização de sessão autenticada
  app.post('/api/auth/session', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const user = req.user!;
      const result = await verificarOuProvisionarUsuarioRepo({
        uid: user.uid,
        email: user.email!,
        displayName: typeof user.name === 'string' ? user.name : undefined,
      });
      return res.json(result);
    } catch (error) {
      console.error('Error in POST /api/auth/session:', error);
      return res.status(500).json({ error: 'Falha ao validar sessão do usuário.' });
    }
  });

  // Todas as rotas operacionais abaixo exigem usuário autenticado e membro ativo
  app.use('/api', requireAuth, requireActiveMember);

  app.get('/api/bootstrap', async (req: AuthRequest, res: Response) => {
    try {
      const isAdmin = req.member!.papel === 'admin';
      const data = await carregarBootstrapRepo(isAdmin);
      return res.json(data);
    } catch (error) {
      console.error('Error in GET /api/bootstrap:', error);
      return res.status(500).json({ error: 'Falha ao carregar dados do escritório.' });
    }
  });

  // Regras e Feriados
  app.post('/api/regras/seed', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const memberUids = Array.isArray(req.body?.memberUids) ? req.body.memberUids : [member.uid];
      await inicializarRegrasEFeriadosPadraoRepo(member.uid, member.nome, memberUids);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in POST /api/regras/seed:', error);
      return res.status(500).json({ error: 'Falha ao carregar regras e feriados padrão.' });
    }
  });

  app.post('/api/regras/sync-default', async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const memberUids = Array.isArray(req.body?.memberUids) ? req.body.memberUids : [member.uid];
      const count = await sincronizarRegrasPadraoFaltantesRepo(
        member.uid,
        member.nome,
        memberUids,
        member.papel === 'admin'
      );
      return res.json({ count });
    } catch (error) {
      console.error('Error in POST /api/regras/sync-default:', error);
      return res.status(500).json({ error: 'Falha ao sincronizar regras padrão.' });
    }
  });

  app.post('/api/regras', async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const { regra, isNovo } = req.body || {};
      if (!regra || typeof regra.nome !== 'string' || typeof regra.codigo !== 'string') {
        return res.status(400).json({ error: 'Dados inválidos para regra fiscal.' });
      }
      if (!isNovo && member.papel !== 'admin') {
        // Colaboradores só atualizam campos operacionais básicos; mantemos compatibilidade segura
        const existingId = regra.id;
        if (!existingId || !isValidIdParam(existingId)) {
          return res.status(400).json({ error: 'ID de regra inválido.' });
        }
      }
      await salvarRegraRepo(regra, member.uid, member.nome, Boolean(isNovo));
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in POST /api/regras:', error);
      return res.status(500).json({ error: 'Falha ao salvar regra fiscal.' });
    }
  });

  app.delete('/api/regras/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      if (!isValidIdParam(id)) {
        return res.status(400).json({ error: 'ID de regra inválido.' });
      }
      const member = req.member!;
      await excluirRegraRepo(id, member.uid, member.nome, [member.uid]);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in DELETE /api/regras/:id:', error);
      return res.status(500).json({ error: 'Falha ao excluir regra fiscal.' });
    }
  });

  app.post('/api/feriados', async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const { feriado, isNovo } = req.body || {};
      if (!feriado || typeof feriado.data !== 'string' || typeof feriado.nome !== 'string') {
        return res.status(400).json({ error: 'Dados inválidos para feriado.' });
      }
      await salvarFeriadoRepo(feriado, member.uid, member.nome, Boolean(isNovo));
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in POST /api/feriados:', error);
      return res.status(500).json({ error: 'Falha ao salvar feriado.' });
    }
  });

  app.delete('/api/feriados/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      if (!isValidIdParam(id)) {
        return res.status(400).json({ error: 'ID de feriado inválido.' });
      }
      const member = req.member!;
      await excluirFeriadoRepo(id, member.uid, member.nome, [member.uid]);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in DELETE /api/feriados/:id:', error);
      return res.status(500).json({ error: 'Falha ao excluir feriado.' });
    }
  });

  // Clientes
  app.post('/api/clientes', async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const { cliente, isNovo } = req.body || {};
      if (!cliente || typeof cliente.razaoSocial !== 'string' || typeof cliente.cnpj !== 'string') {
        return res.status(400).json({ error: 'Dados obrigatórios do cliente ausentes.' });
      }
      if (cliente.razaoSocial.trim().length < 2 || cliente.cnpj.trim().length < 11) {
        return res.status(400).json({ error: 'Razão social ou CNPJ/CPF inválido.' });
      }
      const id = await salvarClienteRepo(cliente, member.uid, member.nome, Boolean(isNovo));
      return res.json({ id });
    } catch (error) {
      console.error('Error in POST /api/clientes:', error);
      return res.status(500).json({ error: 'Falha ao salvar cliente.' });
    }
  });

  app.post('/api/clientes/batch', async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const { clientes: lista, memberUids } = req.body || {};
      if (!Array.isArray(lista) || lista.length === 0) {
        return res.status(400).json({ error: 'Lista de clientes vazia.' });
      }
      const total = await importarClientesEmLoteRepo(
        lista,
        member.uid,
        member.nome,
        Array.isArray(memberUids) ? memberUids : [member.uid]
      );
      return res.json({ total });
    } catch (error) {
      console.error('Error in POST /api/clientes/batch:', error);
      return res.status(500).json({ error: 'Falha ao importar clientes em lote.' });
    }
  });

  app.delete('/api/clientes/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      if (!isValidIdParam(id)) {
        return res.status(400).json({ error: 'ID de cliente inválido.' });
      }
      const member = req.member!;
      await excluirClienteRepo(id, member.uid, member.nome, [member.uid]);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in DELETE /api/clientes/:id:', error);
      return res.status(500).json({ error: 'Falha ao excluir cliente.' });
    }
  });

  // Obrigações
  app.post('/api/obrigacoes/batch', async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const { novas, memberUids, competenciaLabel } = req.body || {};
      if (!Array.isArray(novas)) {
        return res.status(400).json({ error: 'Lista de obrigações inválida.' });
      }
      const total = await gravarObrigacoesEmLoteRepo(
        novas,
        member.uid,
        member.nome,
        Array.isArray(memberUids) ? memberUids : [member.uid],
        String(competenciaLabel || '')
      );
      return res.json({ total });
    } catch (error) {
      console.error('Error in POST /api/obrigacoes/batch:', error);
      return res.status(500).json({ error: 'Falha ao gerar obrigações em lote.' });
    }
  });

  app.post('/api/obrigacoes/avulsa', async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const { obrigacao } = req.body || {};
      if (!obrigacao || typeof obrigacao.clienteId !== 'string' || typeof obrigacao.nome !== 'string') {
        return res.status(400).json({ error: 'Dados da tarefa avulsa inválidos.' });
      }
      const id = await criarTarefaAvulsaRepo(obrigacao, member.uid, member.nome);
      return res.json({ id });
    } catch (error) {
      console.error('Error in POST /api/obrigacoes/avulsa:', error);
      return res.status(500).json({ error: 'Falha ao criar tarefa avulsa.' });
    }
  });

  app.patch('/api/obrigacoes/:id', async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      if (!isValidIdParam(id)) {
        return res.status(400).json({ error: 'ID de obrigação inválido.' });
      }
      const member = req.member!;
      const { updates, resumoAuditoria, memberUids } = req.body || {};
      if (!updates || typeof updates !== 'object') {
        return res.status(400).json({ error: 'Campos de atualização ausentes.' });
      }
      if (updates.status !== undefined && !STATUS_VALIDOS.has(updates.status)) {
        return res.status(400).json({ error: 'Status de obrigação inválido.' });
      }
      await atualizarObrigacaoRepo(
        id,
        updates,
        String(resumoAuditoria || 'Atualização de obrigação'),
        member.uid,
        member.nome,
        Array.isArray(memberUids) ? memberUids : [member.uid]
      );
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in PATCH /api/obrigacoes/:id:', error);
      return res.status(500).json({ error: 'Falha ao atualizar obrigação.' });
    }
  });

  app.delete('/api/obrigacoes/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      if (!isValidIdParam(id)) {
        return res.status(400).json({ error: 'ID de obrigação inválido.' });
      }
      const member = req.member!;
      await excluirObrigacaoRepo(id, member.uid, member.nome, [member.uid]);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in DELETE /api/obrigacoes/:id:', error);
      return res.status(500).json({ error: 'Falha ao excluir obrigação.' });
    }
  });

  app.post('/api/obrigacoes/saneamento', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const { plano, memberUids } = req.body || {};
      if (!plano || !Array.isArray(plano.consolidacoesPgdasDas)) {
        return res.status(400).json({ error: 'Plano de saneamento inválido.' });
      }
      const result = await executarSaneamentoTributarioRepo({
        plano,
        autorUid: member.uid,
        autorNome: member.nome,
        memberUids: Array.isArray(memberUids) ? memberUids : [member.uid],
      });
      return res.json(result);
    } catch (error) {
      console.error('Error in POST /api/obrigacoes/saneamento:', error);
      return res.status(500).json({ error: 'Falha ao executar saneamento tributário.' });
    }
  });

  app.post('/api/obrigacoes/cleanup-das', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const memberUids = Array.isArray(req.body?.memberUids) ? req.body.memberUids : [member.uid];
      const tratadas = await excluirObrigacoesDasLegadasRepo({
        autorUid: member.uid,
        autorNome: member.nome,
        memberUids,
      });
      return res.json({ tratadas });
    } catch (error) {
      console.error('Error in POST /api/obrigacoes/cleanup-das:', error);
      return res.status(500).json({ error: 'Falha ao limpar obrigações DAS legadas.' });
    }
  });

  app.post('/api/obrigacoes/cleanup-dms', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const memberUids = Array.isArray(req.body?.memberUids) ? req.body.memberUids : [member.uid];
      const tratadas = await limparObrigacoesDmsNaoCadastradasRepo({
        autorUid: member.uid,
        autorNome: member.nome,
        memberUids,
      });
      return res.json({ tratadas });
    } catch (error) {
      console.error('Error in POST /api/obrigacoes/cleanup-dms:', error);
      return res.status(500).json({ error: 'Falha ao limpar obrigações DMS não declarantes.' });
    }
  });

  // Documentos
  app.post('/api/documentos', async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const {
        obrigacaoId,
        nomeArquivo,
        extensao,
        mimeType,
        tamanhoBytes,
        conteudoBase64,
        memberUids,
      } = req.body || {};

      if (
        typeof obrigacaoId !== 'string' ||
        !isValidIdParam(obrigacaoId) ||
        typeof nomeArquivo !== 'string' ||
        !nomeArquivo.trim() ||
        typeof extensao !== 'string' ||
        !EXTENSOES_VALIDAS.has(extensao.toLowerCase() as ExtensaoDocumento) ||
        typeof tamanhoBytes !== 'number' ||
        tamanhoBytes <= 0 ||
        tamanhoBytes > MAX_DOC_BYTES ||
        typeof conteudoBase64 !== 'string' ||
        conteudoBase64.length === 0
      ) {
        return res.status(400).json({ error: 'Arquivo inválido ou excede o limite de 5 MB.' });
      }

      const meta = await uploadDocumentoRepo({
        obrigacaoId,
        nomeArquivo,
        extensao: extensao.toLowerCase() as ExtensaoDocumento,
        mimeType: typeof mimeType === 'string' && mimeType ? mimeType : 'application/octet-stream',
        tamanhoBytes,
        conteudoBase64,
        autorUid: member.uid,
        autorNome: member.nome,
        memberUids: Array.isArray(memberUids) ? memberUids : [member.uid],
      });
      return res.json(meta);
    } catch (error) {
      if (error instanceof Error && error.message === 'Obrigação não encontrada.') {
        return res.status(404).json({ error: error.message });
      }
      console.error('Error in POST /api/documentos:', error);
      return res.status(500).json({ error: 'Falha ao gravar documento.' });
    }
  });

  app.get('/api/documentos/:id/content', async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      if (!isValidIdParam(id)) {
        return res.status(400).json({ error: 'ID de documento inválido.' });
      }
      const docContent = await obterConteudoDocumentoRepo(id);
      if (!docContent) {
        return res.status(404).json({ error: 'Conteúdo do arquivo não encontrado no armazenamento.' });
      }
      return res.json(docContent);
    } catch (error) {
      console.error('Error in GET /api/documentos/:id/content:', error);
      return res.status(500).json({ error: 'Falha ao carregar conteúdo do documento.' });
    }
  });

  app.delete('/api/documentos/:id', async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      if (!isValidIdParam(id)) {
        return res.status(400).json({ error: 'ID de documento inválido.' });
      }
      const member = req.member!;
      await excluirDocumentoRepo(id, member.uid, member.nome, [member.uid]);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in DELETE /api/documentos/:id:', error);
      return res.status(500).json({ error: 'Falha ao excluir documento.' });
    }
  });

  // Equipe e Convites
  app.post('/api/invites', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const { email, nome, papel, adminUids, memberUids } = req.body || {};
      if (
        typeof email !== 'string' ||
        !email.includes('@') ||
        typeof nome !== 'string' ||
        nome.trim().length < 2 ||
        (papel !== 'admin' && papel !== 'colaborador')
      ) {
        return res.status(400).json({ error: 'Dados inválidos para convite de usuário.' });
      }
      await criarConviteEquipeRepo({
        email,
        nome,
        papel,
        adminUids: Array.isArray(adminUids) ? adminUids : [member.uid],
        autorUid: member.uid,
        autorNome: member.nome,
        memberUids: Array.isArray(memberUids) ? memberUids : [member.uid],
      });
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in POST /api/invites:', error);
      return res.status(500).json({ error: 'Falha ao criar convite.' });
    }
  });

  app.delete('/api/invites/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      if (!isValidIdParam(id)) {
        return res.status(400).json({ error: 'ID de convite inválido.' });
      }
      const member = req.member!;
      await removerConviteEquipeRepo(id, member.uid, member.nome, [member.uid]);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Error in DELETE /api/invites/:id:', error);
      return res.status(500).json({ error: 'Falha ao revogar convite.' });
    }
  });

  app.post('/api/equipe/sync', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const count = await sincronizarAcessoEquipeRepo({
        autorUid: member.uid,
        autorNome: member.nome,
      });
      return res.json({ count });
    } catch (error) {
      console.error('Error in POST /api/equipe/sync:', error);
      return res.status(500).json({ error: 'Falha ao sincronizar acesso da equipe.' });
    }
  });

  app.patch('/api/staff/:uid/status', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const { uid } = req.params;
      if (!isValidIdParam(uid)) {
        return res.status(400).json({ error: 'UID inválido.' });
      }
      const { ativo, memberUids } = req.body || {};
      if (typeof ativo !== 'boolean') {
        return res.status(400).json({ error: 'Status ativo deve ser booleano.' });
      }
      const member = req.member!;
      if (uid === member.uid && !ativo) {
        return res.status(400).json({ error: 'Você não pode desativar o próprio acesso.' });
      }
      await alternarStatusMembroRepo(
        uid,
        ativo,
        member.uid,
        member.nome,
        Array.isArray(memberUids) ? memberUids : [member.uid]
      );
      return res.json({ ok: true });
    } catch (error) {
      if (error instanceof Error && error.message === 'Membro não encontrado.') {
        return res.status(404).json({ error: error.message });
      }
      console.error('Error in PATCH /api/staff/:uid/status:', error);
      return res.status(500).json({ error: 'Falha ao alterar status do membro.' });
    }
  });

  // Backup JSON
  app.post('/api/backup/restore', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const member = req.member!;
      const { payload, memberUids } = req.body || {};
      if (!payload || typeof payload !== 'object') {
        return res.status(400).json({ error: 'Payload de backup inválido.' });
      }
      const result = await restaurarBackupJsonRepo({
        payload,
        autorUid: member.uid,
        autorNome: member.nome,
        memberUids: Array.isArray(memberUids) ? memberUids : [member.uid],
      });
      return res.json(result);
    } catch (error) {
      console.error('Error in POST /api/backup/restore:', error);
      return res.status(500).json({ error: 'Falha ao restaurar backup JSON.' });
    }
  });

  app.use('/api/*', (_req, res) => {
    return res.status(404).json({ error: 'Endpoint não encontrado.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err);
    return res.status(500).json({ error: 'Erro interno do servidor.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ContábilPrazo server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
