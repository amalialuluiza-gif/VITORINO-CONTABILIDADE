import type { NextFunction, Request, Response } from 'express';
import {
  createSupabaseAuthClient,
  getSupabaseAdmin,
  isSupabaseAuthConfigured,
  isSupabaseConfigured,
} from '../lib/supabase-admin.ts';
import { verifyLocalSessionToken } from '../lib/passwordAuth.ts';
import { findActiveMember } from '../db/dataProvider.ts';
import type { MemberPrivate } from '../types.ts';

export const BOOTSTRAP_ADMIN_EMAIL = 'amalialuluiza@gmail.com';

export interface VerifiedSessionUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

export interface AuthRequest extends Request {
  user?: VerifiedSessionUser;
  member?: MemberPrivate;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Não autorizado: token ausente.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Não autorizado: token inválido.' });
  }

  try {
    if (isSupabaseAuthConfigured()) {
      const authClient = isSupabaseConfigured()
        ? getSupabaseAdmin()
        : createSupabaseAuthClient();
      const { data, error } = await authClient.auth.getUser(token);
      if (error || !data?.user?.email) {
        return res.status(401).json({ error: 'Não autorizado: sessão Supabase inválida ou expirada.' });
      }
      req.user = {
        uid: data.user.id,
        email: data.user.email,
        emailVerified: Boolean(data.user.email_confirmed_at),
        name:
          typeof data.user.user_metadata?.full_name === 'string'
            ? data.user.user_metadata.full_name
            : undefined,
      };
      return next();
    }

    const claims = verifyLocalSessionToken(token);
    if (!claims) {
      return res.status(401).json({ error: 'Não autorizado: sessão inválida ou expirada.' });
    }
    req.user = {
      uid: claims.uid,
      email: claims.email,
      emailVerified: true,
    };
    return next();
  } catch (authErr) {
    console.error('Erro ao validar token de sessão:', authErr);
    return res.status(401).json({ error: 'Não autorizado: sessão inválida ou expirada.' });
  }
};

export const requireActiveMember = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Sessão não autenticada.' });
  }

  try {
    const m = await findActiveMember({
      uid: req.user.uid,
      email: req.user.email,
    });

    if (!m || !m.ativo) {
      return res.status(403).json({ error: 'Acesso restrito a membros ativos do escritório.' });
    }

    req.member = m;
    next();
  } catch (error) {
    console.error('Erro ao verificar membro no banco:', error);
    return res.status(500).json({ error: 'Falha ao validar permissões do usuário.' });
  }
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const emailLower = (req.user?.email || '').trim().toLowerCase();
  if (req.member?.papel === 'admin' || emailLower === BOOTSTRAP_ADMIN_EMAIL) {
    return next();
  }
  return res.status(403).json({ error: 'Operação restrita ao administrador do escritório.' });
};
