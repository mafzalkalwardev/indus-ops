import type { ErrorRequestHandler, NextFunction, Request, Response, Router } from 'express';

// Express 4 ignores the promise an async handler returns. When that promise
// rejects (a bot is down and `await fetch` throws), Node 22 treats it as an
// unhandled rejection and exits the whole service. guardAsyncRoutes routes the
// rejection to Express's error path instead, so one failed upstream call
// answers that request with an error rather than taking the hub offline.

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'all'] as const;

function guard(fn: Handler): Handler {
  return (req, res, next) => {
    try {
      const out = fn(req, res, next);
      if (out && typeof (out as Promise<unknown>).catch === 'function') (out as Promise<unknown>).catch(next);
    } catch (error) {
      next(error);
    }
  };
}

function wrap(handler: unknown): unknown {
  if (Array.isArray(handler)) return handler.map(wrap);
  // Four-argument functions are error handlers and keep their arity.
  return typeof handler === 'function' && handler.length < 4 ? guard(handler as Handler) : handler;
}

export function guardAsyncRoutes<T extends Router>(router: T): T {
  const target = router as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const method of METHODS) {
    const register = target[method].bind(router);
    target[method] = (...args: unknown[]) => {
      // app.get('setting') with a single argument reads a setting.
      if (args.length < 2) return register(...args);
      const [path, ...handlers] = args;
      return register(path, ...handlers.map(wrap));
    };
  }
  return router;
}

function isUpstreamFailure(error: unknown): boolean {
  const name = (error as { name?: string })?.name;
  const message = String((error as { message?: string })?.message || '');
  return name === 'AbortError' || name === 'TimeoutError' || message.includes('fetch failed');
}

export function jsonErrors(service: string): ErrorRequestHandler {
  return (error, req, res, next) => {
    const status = Number((error as { status?: number; statusCode?: number })?.status || (error as { statusCode?: number })?.statusCode || 0);
    if (res.headersSent) return next(error);
    if (status >= 400 && status < 500) {
      res.status(status).json({ error: status === 413 ? 'Request body is too large.' : 'The request could not be read.' });
      return;
    }
    const upstream = isUpstreamFailure(error);
    console.error(`${service} ${req.method} ${req.path} failed:`, upstream ? String((error as Error).cause || (error as Error).message) : error);
    res.status(upstream ? 502 : 500).json({
      error: upstream ? 'A fleet service did not answer. Try again once it is back.' : 'The request failed. Details are in the service log.',
    });
  };
}
