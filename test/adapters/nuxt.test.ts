/* eslint-disable @typescript-eslint/ban-types */
import { initTRPC } from '@trpc/server';
import { H3Event } from 'h3';
import httpMocks, { RequestMethod } from 'node-mocks-http';
import { z } from 'zod/v4';

import {
  CreateOpenApiNuxtHandlerOptions,
  OpenApiMeta,
  OpenApiResponse,
  OpenApiRouter,
  createOpenApiNuxtHandler,
} from '../../src';
import { Socket } from 'net';

const createContextMock = jest.fn();
const responseMetaMock = jest.fn();
const onErrorMock = jest.fn();

const clearMocks = () => {
  createContextMock.mockClear();
  responseMetaMock.mockClear();
  onErrorMock.mockClear();
};

const createOpenApiNuxtHandlerCaller = <TRouter extends OpenApiRouter>(
  handlerOpts: CreateOpenApiNuxtHandlerOptions<TRouter>,
) => {
  const openApiNuxtHandler = createOpenApiNuxtHandler({
    router: handlerOpts.router,
    createContext: handlerOpts.createContext ?? createContextMock,
    responseMeta: handlerOpts.responseMeta ?? responseMetaMock,
    onError: handlerOpts.onError ?? onErrorMock,
    formatErrorBody: handlerOpts.formatErrorBody,
  } as never);

  /* eslint-disable-next-line @typescript-eslint/no-misused-promises, no-async-promise-executor */
  return (req: {
    method: RequestMethod;
    params: Record<string, string>;
    url?: string;
    body?: any;
  }) =>
    new Promise<{
      statusCode: number;
      headers: Record<string, any>;
      body: OpenApiResponse;
      /* eslint-disable-next-line @typescript-eslint/no-misused-promises, no-async-promise-executor */
    }>(async (resolve, reject) => {
      const headers = new Map();
      let body: any;

      const res: any = {
        statusCode: undefined,
        setHeader: (key: string, value: any) => headers.set(key, value),
        end: (data: string) => {
          body = JSON.parse(data);
        },
      };

      const mockReq = httpMocks.createRequest({
        socket: new Socket(),
        body: req.body,
        method: req.method,
        url: req.url,
        headers: {
          'Content-Type': 'application/json',
        },
      });
      const mockRes = httpMocks.createResponse({
        req: mockReq,
      });
      mockRes.setHeader = res.setHeader;
      mockRes.end = res.end;
      const event = new H3Event(mockReq, mockRes);
      event.context.params = req.params;
      try {
        await openApiNuxtHandler(event);
        resolve({
          statusCode: mockRes.statusCode,
          headers,
          body,
        });
      } catch (error) {
        reject(error);
      }
    });
};

const t = initTRPC.meta<OpenApiMeta>().context<any>().create();

describe('nuxt adapter', () => {
  afterEach(() => {
    clearMocks();
  });

  test('with valid routes', async () => {
    const appRouter = t.router({
      sayHelloQuery: t.procedure
        .meta({ openapi: { method: 'GET', path: '/say-hello' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ greeting: z.string() }))
        .query(({ input }) => ({ greeting: `Hello ${input.name}!` })),
      sayHelloMutation: t.procedure
        .meta({ openapi: { method: 'POST', path: '/say-hello' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ greeting: z.string() }))
        .mutation(({ input }) => ({ greeting: `Hello ${input.name}!` })),
      sayHelloSlash: t.procedure
        .meta({ openapi: { method: 'GET', path: '/say/hello' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ greeting: z.string() }))
        .query(({ input }) => ({ greeting: `Hello ${input.name}!` })),
    });

    const openApiNuxtHandlerCaller = createOpenApiNuxtHandlerCaller({
      router: appRouter,
    });

    {
      const res = await openApiNuxtHandlerCaller({
        method: 'GET',
        params: { trpc: 'say-hello' },
        url: '/api/say-hello?name=Lily',
      });

      // expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ greeting: 'Hello Lily!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await openApiNuxtHandlerCaller({
        method: 'POST',
        params: { trpc: 'say-hello' },
        body: { name: 'Lily' },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ greeting: 'Hello Lily!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await openApiNuxtHandlerCaller({
        method: 'GET',
        params: { trpc: 'say/hello' },
        url: '/api/say/hello?name=Lily',
      });

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ greeting: 'Hello Lily!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    }
  });

  test('decodes path parameters exactly once after h3 has decoded them', async () => {
    const appRouter = t.router({
      getUser: t.procedure
        .meta({ openapi: { method: 'GET', path: '/users/{name}' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ name: z.string() }))
        .query(({ input }) => input),
    });

    const openApiNuxtHandlerCaller = createOpenApiNuxtHandlerCaller({
      router: appRouter,
    });

    {
      // h3 hands catch-all params over in their raw form when they contain `%25`.
      const res = await openApiNuxtHandlerCaller({
        method: 'GET',
        params: { trpc: 'users/foo%2520bar' },
        url: '/api/users/foo%2520bar',
      });

      expect(res.body).toEqual({ name: 'foo%20bar' });
    }
    {
      const res = await openApiNuxtHandlerCaller({
        method: 'GET',
        params: { trpc: 'users/100%25' },
        url: '/api/users/100%25',
      });

      expect(res.body).toEqual({ name: '100%' });
    }
  });

  test('with invalid path', async () => {
    const appRouter = t.router({});

    const openApiNuxtHandlerCaller = createOpenApiNuxtHandlerCaller({
      router: appRouter,
    });

    const res = await openApiNuxtHandlerCaller({
      method: 'GET',
      params: {},
    });

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      message: 'Query "trpc" not found - is the `trpc-to-openapi` file named `[...trpc].ts`?',
      code: 'INTERNAL_SERVER_ERROR',
    });
    expect(createContextMock).toHaveBeenCalledTimes(0);
    expect(responseMetaMock).toHaveBeenCalledTimes(0);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('with invalid path and formatErrorBody', async () => {
    const t2 = initTRPC.meta<OpenApiMeta>().create({
      errorFormatter: ({ error }) => ({ success: false, error: error.message }),
    });
    const appRouter = t2.router({});

    const openApiNuxtHandlerCaller = createOpenApiNuxtHandlerCaller({
      router: appRouter,
      formatErrorBody: ({ errorShape }) => errorShape,
    });

    const res = await openApiNuxtHandlerCaller({
      method: 'GET',
      params: {},
    });

    expect(res.statusCode).toBe(500);
    expect(res.body).toStrictEqual({
      success: false,
      error: 'Query "trpc" not found - is the `trpc-to-openapi` file named `[...trpc].ts`?',
    });
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });
});
