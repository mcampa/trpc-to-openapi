import { TRPCError, type inferRouterError } from '@trpc/server';
import { getErrorShape } from '@trpc/server/unstable-core-do-not-import';

import { OpenApiErrorResponse, OpenApiRouter } from '../../types';
import type { OpenApiErrorBodyFormatter } from './core';

/**
 * The JSON body for an error that an adapter answers itself rather than
 * through the shared handler. Without `formatErrorBody` it stays
 * `{ message, code }`. With it, the hook gets the router's error shape, as it
 * does for every other error.
 */
export const getAdapterErrorBody = <TRouter extends OpenApiRouter>(
  router: TRouter,
  error: TRPCError,
  formatErrorBody: OpenApiErrorBodyFormatter<TRouter> | undefined,
): unknown => {
  const body: OpenApiErrorResponse = { message: error.message, code: error.code };
  if (!formatErrorBody) {
    return body;
  }

  const errorShape = getErrorShape({
    config: router._def._config,
    error,
    type: 'unknown',
    path: undefined,
    input: undefined,
    ctx: undefined,
  }) as inferRouterError<TRouter>;
  return formatErrorBody({ body, errorShape, error });
};
