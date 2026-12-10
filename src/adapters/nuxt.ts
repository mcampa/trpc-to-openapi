import { TRPCError } from '@trpc/server';
import type { NodeIncomingMessage, NodeServerResponse } from 'h3';
import { defineEventHandler, getQuery } from 'h3';

import { OpenApiRouter } from '../types';
import { normalizePath } from '../utils';
import { CreateOpenApiNodeHttpHandlerOptions, createOpenApiNodeHttpHandler } from './node-http';
import { getAdapterErrorBody } from './node-http/error-body';

export type CreateOpenApiNuxtHandlerOptions<TRouter extends OpenApiRouter> = Omit<
  CreateOpenApiNodeHttpHandlerOptions<TRouter, NodeIncomingMessage, NodeServerResponse>,
  'maxBodySize'
>;

export const createOpenApiNuxtHandler = <TRouter extends OpenApiRouter>(
  opts: CreateOpenApiNuxtHandlerOptions<TRouter>,
) => {
  const openApiHttpHandler = createOpenApiNodeHttpHandler(opts);

  return defineEventHandler(async (event) => {
    let pathname: string | null = null;

    const params = event.context.params;
    if (params?.trpc) {
      pathname = params.trpc;
    }

    if (pathname === null) {
      const error = new TRPCError({
        message: 'Query "trpc" not found - is the `trpc-to-openapi` file named `[...trpc].ts`?',
        code: 'INTERNAL_SERVER_ERROR',
      });

      opts.onError?.({
        error,
        type: 'unknown',
        path: undefined,
        input: undefined,
        ctx: undefined,
        req: event.node.req,
      });

      event.node.res.statusCode = 500;
      event.node.res.setHeader('Content-Type', 'application/json');
      event.node.res.end(
        JSON.stringify(getAdapterErrorBody(opts.router, error, opts.formatErrorBody)),
      );

      return;
    }

    Object.assign(event.node.req, { query: getQuery(event) });
    // h3 has already decoded route params but keeps `%2F` (and leaves the raw
    // path when it contains `%25`) encoded, which is the shape the shared
    // handler expects before decoding each capture exactly once.
    event.node.req.url = normalizePath(pathname);
    await openApiHttpHandler(event.node.req, event.node.res);
  });
};
