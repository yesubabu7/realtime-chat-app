import { CookieOptions, Request, Response } from 'express';
import { env } from '../../config/env';
import { AuthRequest, currentUser } from '../../middleware/auth';
import * as authService from './auth.service';
import * as sessions from './session.service';

// Controllers only translate HTTP <-> service calls. No business rules here,
// and no try/catch: thrown errors go to the central error handler.

const REFRESH_COOKIE = 'refresh_token';

// httpOnly: JavaScript cannot read it, so an XSS bug cannot steal it.
// sameSite: the browser does not send it on cross-site requests (CSRF defence).
// path: sent only to /auth routes, not with every API call.
const refreshCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production' || env.COOKIE_SAME_SITE === 'none',
  sameSite: env.COOKIE_SAME_SITE,
  path: '/auth',
});

const clientMeta = (req: Request) => ({
  userAgent: req.get('user-agent'),
  ip: req.ip,
});

const sendTokens = (
  res: Response,
  status: number,
  result: Awaited<ReturnType<typeof authService.login>>,
) => {
  res.cookie(REFRESH_COOKIE, result.refresh.token, {
    ...refreshCookieOptions(),
    expires: result.refresh.expiresAt,
  });
  // The refresh token never appears in the body: only in the cookie.
  res.status(status).json({ accessToken: result.accessToken, user: result.user });
};

const readRefreshCookie = (req: Request): string | undefined => req.cookies?.[REFRESH_COOKIE];

export const register = async (req: Request, res: Response) => {
  sendTokens(res, 201, await authService.register(req.body, clientMeta(req)));
};

export const login = async (req: Request, res: Response) => {
  sendTokens(res, 200, await authService.login(req.body, clientMeta(req)));
};

export const refresh = async (req: Request, res: Response) => {
  try {
    sendTokens(res, 200, await authService.refresh(readRefreshCookie(req), clientMeta(req)));
  } catch (err) {
    // A dead session should not leave a useless cookie behind.
    if ((err as { statusCode?: number }).statusCode === 401) {
      res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
    }
    throw err;
  }
};

export const logout = async (req: AuthRequest, res: Response) => {
  await authService.logout(readRefreshCookie(req), req.user);
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
  res.status(204).end();
};

export const logoutAll = async (req: AuthRequest, res: Response) => {
  await authService.logoutEverywhere(currentUser(req).id, 'logout_all');
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
  res.status(204).end();
};

export const listSessions = async (req: AuthRequest, res: Response) => {
  res.json(await sessions.listSessions(currentUser(req).id, readRefreshCookie(req)));
};

export const revokeSession = async (req: AuthRequest<{ sessionId: string }>, res: Response) => {
  await sessions.revokeSessionById(currentUser(req).id, req.params.sessionId);
  res.status(204).end();
};

export const forgotPassword = async (req: Request, res: Response) => {
  await authService.forgotPassword(req.body.email);
  // Same answer whether or not the email exists.
  res.json({ message: 'If that email is registered, a reset link has been sent' });
};

export const resetPassword = async (req: Request, res: Response) => {
  await authService.resetPassword(req.body.token, req.body.password);
  res.json({ message: 'Password updated, please log in again' });
};

export const me = async (req: AuthRequest, res: Response) => {
  res.json(await authService.getProfile(currentUser(req).id));
};

export const searchUsers = async (req: AuthRequest, res: Response) => {
  const { search } = req.query as { search?: string };
  res.json(await authService.searchUsers(currentUser(req).id, search));
};
