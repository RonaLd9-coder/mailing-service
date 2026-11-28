import type { CookieOptions, NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { ActivateInput, LoginInput } from '../schemas/auth.schema';
import type { AuthService, Session } from '../services/AuthService';
import type { InvitationService } from '../services/InvitationService';
import { AuthError } from '../utils/errors';

export const REFRESH_COOKIE_NAME = 'refresh_token';
/** Le cookie n'est envoyé qu'aux routes d'authentification, jamais au reste de l'API. */
export const REFRESH_COOKIE_PATH = '/api/auth';

export interface AuthControllerOptions {
  cookieSecure: boolean;
}

function readUserAgent(req: Request): string | null {
  return req.get('user-agent')?.slice(0, 255) ?? null;
}

function readRefreshCookie(req: Request): string | undefined {
  const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export class AuthController {
  private readonly cookieBase: CookieOptions;

  constructor(
    private readonly authService: AuthService,
    private readonly invitationService: InvitationService,
    options: AuthControllerOptions,
  ) {
    this.cookieBase = {
      httpOnly: true,
      sameSite: 'strict',
      secure: options.cookieSecure,
      path: REFRESH_COOKIE_PATH,
    };
  }

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password } = req.body as LoginInput;
      const session = await this.authService.login(email, password, readUserAgent(req));
      this.sendSession(res, session);
    } catch (error) {
      next(error);
    }
  };

  refresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const session = await this.authService.refresh(readRefreshCookie(req), readUserAgent(req));
      this.sendSession(res, session);
    } catch (error) {
      if (error instanceof AuthError) {
        this.clearRefreshCookie(res);
      }
      next(error);
    }
  };

  logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.authService.logout(readRefreshCookie(req));
      this.clearRefreshCookie(res);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  getInvitation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const info = await this.invitationService.validate(String(req.params.token ?? ''));
      res.set('Cache-Control', 'no-store');
      res.json({ invitation: info });
    } catch (error) {
      next(error);
    }
  };

  activate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { token, password } = req.body as ActivateInput;
      const { userId } = await this.invitationService.consume(token, password);
      const session = await this.authService.startSession(userId, readUserAgent(req));
      this.sendSession(res, session);
    } catch (error) {
      next(error);
    }
  };

  me = (req: Request, res: Response): void => {
    res.set('Cache-Control', 'no-store');
    res.json({ user: requireUser(req) });
  };

  private sendSession(res: Response, session: Session): void {
    res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, {
      ...this.cookieBase,
      expires: session.refreshExpiresAt,
    });
    res.set('Cache-Control', 'no-store');
    res.json({ accessToken: session.accessToken, expiresIn: session.expiresIn, user: session.user });
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE_NAME, this.cookieBase);
  }
}
