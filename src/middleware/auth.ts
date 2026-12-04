import type { NextFunction, Request, Response } from 'express';
import type { MemberPrivate } from '../types.ts';

export const BOOTSTRAP_ADMIN_EMAIL = 'amalialuluiza@gmail.com';

export const PUBLIC_WORKSPACE_MEMBER: MemberPrivate = {
  uid: 'public_workspace',
  email: BOOTSTRAP_ADMIN_EMAIL,
  nome: 'Escritório Contábil',
  papel: 'admin',
  ativo: true,
  adminUids: ['public_workspace'],
};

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

export const requireAuth = (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  req.user = {
    uid: PUBLIC_WORKSPACE_MEMBER.uid,
    email: PUBLIC_WORKSPACE_MEMBER.email,
    emailVerified: true,
    name: PUBLIC_WORKSPACE_MEMBER.nome,
  };
  return next();
};

export const requireActiveMember = (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  if (!req.user) {
    req.user = {
      uid: PUBLIC_WORKSPACE_MEMBER.uid,
      email: PUBLIC_WORKSPACE_MEMBER.email,
      emailVerified: true,
      name: PUBLIC_WORKSPACE_MEMBER.nome,
    };
  }
  req.member = PUBLIC_WORKSPACE_MEMBER;
  return next();
};

export const requireAdmin = (
  _req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  return next();
};
