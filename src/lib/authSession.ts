// Tokens de autenticação mantidos exclusivamente em memória (sem localStorage/sessionStorage)
let currentAccessToken: string | null = null;
let currentRefreshToken: string | null = null;

export function getAccessToken(): string | null {
  return currentAccessToken;
}

export function getRefreshToken(): string | null {
  return currentRefreshToken;
}

export function setSessionTokens(
  accessToken: string | null,
  refreshToken: string | null = null
): void {
  currentAccessToken = accessToken;
  currentRefreshToken = refreshToken;
}

export function clearSessionTokens(): void {
  currentAccessToken = null;
  currentRefreshToken = null;
}
