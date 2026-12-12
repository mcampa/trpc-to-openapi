import { createTRPCClient, httpBatchLink } from '@trpc/client';
import { TRPCError, initTRPC } from '@trpc/server';
import fetch from 'node-fetch';
import superjson from 'superjson';
import { z } from 'zod/v4';

import {
  CreateOpenApiHttpHandlerOptions,
  OpenApiErrorResponse,
  OpenApiMeta,
  OpenApiRouter,
  createOpenApiHttpHandler,
} from '../../src';
import * as zodUtils from '../../src/utils/zod';
import { createHttpServerWithRouter, TestHttpServer } from '../helpers/http-server';

// @ts-expect-error - global fetch
global.fetch = fetch;

const createContextMock = jest.fn();
const responseMetaMock = jest.fn();
const onErrorMock = jest.fn();

const clearMocks = () => {
  createContextMock.mockClear();
  responseMetaMock.mockClear();
  onErrorMock.mockClear();
};

let server: TestHttpServer | undefined;

const startHttpServerWithRouter = <TRouter extends OpenApiRouter>(
  handlerOpts: CreateOpenApiHttpHandlerOptions<TRouter>,
) => {
  server = createHttpServerWithRouter<TRouter>({
    router: handlerOpts.router,
    createContext: handlerOpts.createContext ?? createContextMock,
    responseMeta: handlerOpts.responseMeta ?? responseMetaMock,
    onError: handlerOpts.onError ?? onErrorMock,
    maxBodySize: handlerOpts.maxBodySize,
    formatErrorBody: handlerOpts.formatErrorBody,
    transformOutput: handlerOpts.transformOutput,
    options: handlerOpts.options,
  } as any);

  return server;
};

const t = initTRPC.meta<OpenApiMeta>().context<any>().create();

describe('standalone adapter', () => {
  afterEach(() => {
    clearMocks();
    server?.close();
  });

  // Please note: validating router does not happen in `production`.
  test('with invalid router', () => {
    const appRouter = t.router({
      invalidRoute: t.procedure
        .meta({ openapi: { method: 'GET', path: '/invalid-route' } })
        .input(z.void())
        .query(({ input }) => input),
    });

    expect(() => {
      createOpenApiHttpHandler({
        router: appRouter,
      });
    }).toThrowError('[query.invalidRoute] - Output parser expects a Zod validator');
  });

  // The non-production router validation generates a document; a custom
  // schema needs the same `options.override` the application document uses.
  test('accepts options for the non-production document validation', () => {
    const appRouter = t.router({
      custom: t.procedure
        .meta({ openapi: { method: 'GET', path: '/custom' } })
        .input(z.void())
        .output(z.object({ value: z.custom<{ v: number }>(() => true) }))
        .query(() => ({ value: { v: 1 } })),
    });

    expect(() => {
      createOpenApiHttpHandler({
        router: appRouter,
        options: {
          override: ({ jsonSchema, zodSchema }) => {
            if (zodSchema._zod.def.type === 'custom') jsonSchema.type = 'string';
          },
        },
      });
    }).not.toThrow();
  });

  test('with not found path', async () => {
    const appRouter = t.router({
      ping: t.procedure
        .meta({ openapi: { method: 'POST', path: '/ping' } })
        .input(z.void())
        .output(z.literal('pong'))
        .mutation(() => 'pong' as const),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/pingg`, { method: 'POST' });
    const body = (await res.json()) as OpenApiErrorResponse;

    expect(res.status).toBe(404);
    expect(body).toEqual(expect.objectContaining({ message: 'Not found', code: 'NOT_FOUND' }));
    expect(createContextMock).toHaveBeenCalledTimes(0);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('with not found method', async () => {
    const appRouter = t.router({
      ping: t.procedure
        .meta({ openapi: { method: 'POST', path: '/ping' } })
        .input(z.void())
        .output(z.literal('pong'))
        .mutation(() => 'pong' as const),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/ping`, { method: 'PATCH' });
    const body = (await res.json()) as OpenApiErrorResponse;

    expect(res.status).toBe(404);
    expect(body).toEqual(expect.objectContaining({ message: 'Not found', code: 'NOT_FOUND' }));
    expect(createContextMock).toHaveBeenCalledTimes(0);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('with missing content-type header', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .mutation(({ input }) => ({ payload: input.payload })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo`, {
      method: 'POST',
      body: JSON.stringify('Lily'),
      headers: { 'Content-Type': 'application/json' },
    });
    const body = (await res.json()) as OpenApiErrorResponse;

    expect(res.status).toBe(400);
    expect(body).toEqual(
      expect.objectContaining({
        message: 'Input validation failed',
        code: 'BAD_REQUEST',
        issues: [
          {
            code: 'invalid_type',
            expected: 'object',
            message: 'Invalid input: expected object, received string',
            path: [],
          },
        ],
      }),
    );
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('with invalid content-type', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .mutation(({ input }) => ({ payload: input.payload })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'non-json-string',
    });
    const body = (await res.json()) as OpenApiErrorResponse;

    expect(res.status).toBe(415);
    expect(body).toEqual(
      expect.objectContaining({
        message: 'Unsupported content-type "text/plain',
        code: 'UNSUPPORTED_MEDIA_TYPE',
      }),
    );
    expect(createContextMock).toHaveBeenCalledTimes(0);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test.each(['Application/JSON', 'application/json; charset=utf-8', 'application/json-patch+json'])(
    'with the JSON content type %s',
    async (contentType) => {
      const appRouter = t.router({
        echo: t.procedure
          .meta({ openapi: { method: 'POST', path: '/echo' } })
          .input(z.object({ payload: z.string() }))
          .output(z.object({ payload: z.string() }))
          .mutation(({ input }) => ({ payload: input.payload })),
      });

      const { url } = startHttpServerWithRouter({
        router: appRouter,
      });

      const res = await fetch(`${url}/echo`, {
        method: 'POST',
        headers: { 'Content-Type': contentType },
        body: JSON.stringify({ payload: 'Lily' }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ payload: 'Lily' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    },
  );

  test('with missing input', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'GET', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .query(({ input }) => ({ payload: input.payload })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo`, { method: 'GET' });
    const body = (await res.json()) as OpenApiErrorResponse;

    expect(res.status).toBe(400);
    expect(body).toEqual(
      expect.objectContaining({
        message: 'Input validation failed',
        code: 'BAD_REQUEST',
        issues: [
          {
            code: 'invalid_type',
            expected: 'string',
            message: 'Invalid input: expected string, received undefined',
            path: ['payload'],
          },
        ],
      }),
    );
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('with wrong input type', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .mutation(({ input }) => ({ payload: input.payload })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: 123 }),
    });
    const body = (await res.json()) as OpenApiErrorResponse;

    expect(res.status).toBe(400);
    expect(body).toEqual(
      expect.objectContaining({
        message: 'Input validation failed',
        code: 'BAD_REQUEST',
        issues: [
          {
            code: 'invalid_type',
            expected: 'string',
            message: 'Invalid input: expected string, received number',
            path: ['payload'],
          },
        ],
      }),
    );
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('with bad output', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        // @ts-expect-error - fail on purpose
        .mutation(() => 'fail'),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: '@Mario' }),
    });
    const body = (await res.json()) as OpenApiErrorResponse;

    expect(res.status).toBe(500);
    expect(body).toEqual(
      expect.objectContaining({
        message: 'Output validation failed',
        code: 'INTERNAL_SERVER_ERROR',
      }),
    );
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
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
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/say-hello?name=Lily`, { method: 'GET' });
      const body = (await res.json()) as { greeting: string };

      expect(res.status).toBe(200);
      expect(body).toEqual({ greeting: 'Hello Lily!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await fetch(`${url}/say-hello`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Lily' }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ greeting: 'Hello Lily!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    }
  });

  test('with void input', async () => {
    const appRouter = t.router({
      pingQuery: t.procedure
        .meta({ openapi: { method: 'GET', path: '/ping' } })
        .input(z.void())
        .output(z.literal('pong'))
        .query(() => 'pong' as const),
      pingMutation: t.procedure
        .meta({ openapi: { method: 'POST', path: '/ping' } })
        .input(z.void())
        .output(z.literal('pong'))
        .mutation(() => 'pong' as const),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/ping`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual('pong');
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await fetch(`${url}/ping`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual('pong');
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    }
  });

  test('with void output', async () => {
    const appRouter = t.router({
      ping: t.procedure
        .meta({ openapi: { method: 'GET', path: '/ping' } })
        .input(z.object({ ping: z.string() }))
        .output(z.void())
        .query(() => undefined),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/ping?ping=ping`, { method: 'GET' });
    let body;
    try {
      body = await res.json();
    } catch (e) {
      // do nothing
    }

    expect(res.status).toBe(200);
    expect(body).toEqual(undefined);
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with createContext', async () => {
    interface Context {
      id: 1234567890;
    }

    const t2 = initTRPC.meta<OpenApiMeta>().context<Context>().create();

    const appRouter = t2.router({
      echo: t2.procedure
        .meta({ openapi: { method: 'GET', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string(), context: z.object({ id: z.number() }) }))
        .query(({ input, ctx }) => ({ payload: input.payload, context: ctx })),
    });

    const { url } = startHttpServerWithRouter({
      createContext: (): Context => ({ id: 1234567890 }),
      router: appRouter,
    });

    const res = await fetch(`${url}/echo?payload=Mario`, { method: 'GET' });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual(
      expect.objectContaining({
        payload: 'Mario',
        context: { id: 1234567890 },
      }),
    );
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with responseMeta', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'GET', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .query(({ input }) => ({ payload: input.payload })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
      responseMeta: () => ({ status: 202, headers: { 'x-custom': 'custom header' } }),
    });

    const res = await fetch(`${url}/echo?payload=Mario`, { method: 'GET' });
    const body = await res.json();

    expect(res.status).toBe(202);
    expect(res.headers.get('x-custom')).toBe('custom header');
    expect(body).toEqual({
      payload: 'Mario',
      context: undefined,
    });
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with responseMeta using a Headers instance', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'GET', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .query(({ input }) => ({ payload: input.payload })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
      responseMeta: () => ({ status: 202, headers: new Headers({ 'x-test': 'yes' }) }),
    });

    const res = await fetch(`${url}/echo?payload=Mario`, { method: 'GET' });

    expect(res.status).toBe(202);
    expect(res.headers.get('x-test')).toBe('yes');
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with skipped transformer', async () => {
    const t2 = initTRPC.meta<OpenApiMeta>().context<any>().create({
      transformer: superjson,
    });

    const appRouter = t2.router({
      echo: t2.procedure
        .meta({ openapi: { method: 'GET', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .query(({ input }) => ({ payload: input.payload })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo?payload=Mario`, { method: 'GET' });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      payload: 'Mario',
    });
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with warmup request', async () => {
    const appRouter = t.router({});

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/any-endpoint`, { method: 'HEAD' });

    expect(res.status).toBe(204);
    expect(createContextMock).toHaveBeenCalledTimes(0);
    expect(responseMetaMock).toHaveBeenCalledTimes(0);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with invalid json', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .mutation(({ input }) => ({ payload: input.payload })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // @ts-expect-error - not JSON.stringified
      body: { payload: 'Lily' },
    });
    const body = (await res.json()) as OpenApiErrorResponse;

    // Malformed JSON is a client error, not an internal server error.
    expect(res.status).toBe(400);
    expect(body).toEqual(
      expect.objectContaining({
        message: 'Failed to parse request body',
        code: 'PARSE_ERROR',
      }),
    );
    expect(createContextMock).toHaveBeenCalledTimes(0);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('with an empty body', async () => {
    const appRouter = t.router({
      optional: t.procedure
        .meta({ openapi: { method: 'POST', path: '/optional' } })
        .input(z.object({ name: z.string().optional() }))
        .output(z.object({ name: z.string() }))
        .mutation(({ input }) => ({ name: input.name ?? 'none' })),
      required: t.procedure
        .meta({ openapi: { method: 'POST', path: '/required' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .mutation(({ input }) => ({ payload: input.payload })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    // No body is read as no input fields, not as malformed JSON.
    const optionalRes = await fetch(`${url}/optional`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(optionalRes.status).toBe(200);
    expect(await optionalRes.json()).toEqual({ name: 'none' });

    const requiredRes = await fetch(`${url}/required`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '',
    });
    expect(requiredRes.status).toBe(400);
    expect(await requiredRes.json()).toEqual(
      expect.objectContaining({
        message: 'Input validation failed',
        code: 'BAD_REQUEST',
        issues: [expect.objectContaining({ path: ['payload'] })],
      }),
    );
  });

  test('with maxBodySize', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .mutation(({ input }) => ({ payload: input.payload })),
    });

    const requestBody = JSON.stringify({ payload: 'Lily' });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
      maxBodySize: requestBody.length,
    });

    {
      const res = await fetch(`${url}/echo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({
        payload: 'Lily',
      });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await fetch(`${url}/echo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload: 'Lily!' }),
      });
      const body = (await res.json()) as OpenApiErrorResponse;

      expect(res.status).toBe(413);
      expect(body).toEqual(
        expect.objectContaining({
          message: 'PAYLOAD_TOO_LARGE',
          code: 'PAYLOAD_TOO_LARGE',
        }),
      );
      expect(createContextMock).toHaveBeenCalledTimes(0);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(1);
    }
  });

  test('with multiple input query string params', async () => {
    const appRouter = t.router({
      sayHello: t.procedure
        .meta({ openapi: { method: 'GET', path: '/say-hello' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ greeting: z.string() }))
        .query(({ input }) => ({ greeting: `Hello ${input.name}!` })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/say-hello?name=Lily&name=Mario`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body).toEqual(
        expect.objectContaining({
          message: 'Input validation failed',
          code: 'BAD_REQUEST',
          issues: [
            {
              code: 'invalid_type',
              expected: 'string',
              message: 'Invalid input: expected string, received array',
              path: ['name'],
            },
          ],
        }),
      );
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(1);
    }
  });

  test('with array input query string params', async () => {
    const appRouter = t.router({
      sayHello: t.procedure
        .meta({ openapi: { method: 'GET', path: '/say-hello' } })
        .input(z.object({ name: z.array(z.string()) }))
        .output(z.object({ greeting: z.string() }))
        .query(({ input }) => ({ greeting: `Hello ${input.name.join(', ')}!` })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/say-hello?name=Lily&name=Mario`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ greeting: 'Hello Lily, Mario!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    }
  });

  test('with case insensitivity', async () => {
    const appRouter = t.router({
      allLowerPath: t.procedure
        .meta({ openapi: { method: 'GET', path: '/lower' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ greeting: z.string() }))
        .query(({ input }) => ({ greeting: `Hello ${input.name}!` })),
      allUpperPath: t.procedure
        .meta({ openapi: { method: 'GET', path: '/UPPER' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ greeting: z.string() }))
        .query(({ input }) => ({ greeting: `Hello ${input.name}!` })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/LOWER?name=Lily`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ greeting: 'Hello Lily!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await fetch(`${url}/upper?name=Lily`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ greeting: 'Hello Lily!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    }
  });

  test('with path parameters', async () => {
    const appRouter = t.router({
      sayHelloQuery: t.procedure
        .meta({ openapi: { method: 'GET', path: '/say-hello/{name}' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ greeting: z.string() }))
        .query(({ input }) => ({ greeting: `Hello ${input.name}!` })),
      sayHelloMutation: t.procedure
        .meta({ openapi: { method: 'POST', path: '/say-hello/{name}' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ greeting: z.string() }))
        .mutation(({ input }) => ({ greeting: `Hello ${input.name}!` })),
      sayHelloComplex: t.procedure
        .meta({ openapi: { method: 'GET', path: '/say-hello/{first}/{last}' } })
        .input(
          z.object({
            first: z.string(),
            last: z.string(),
            greeting: z.string(),
          }),
        )
        .output(z.object({ greeting: z.string() }))
        .query(({ input }) => ({
          greeting: `${input.greeting} ${input.first} ${input.last}!`,
        })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/say-hello/Lily`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ greeting: 'Hello Lily!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await fetch(`${url}/say-hello/Lily`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Mario' }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ greeting: 'Hello Lily!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await fetch(`${url}/say-hello/Lily/Rose?greeting=Hello&first=Mario`, {
        method: 'GET',
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ greeting: 'Hello Lily Rose!' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    }
  });

  test('with bad output', async () => {
    const appRouter = t.router({
      badOutput: t.procedure
        .meta({ openapi: { method: 'GET', path: '/bad-output' } })
        .input(z.void())
        .output(z.string())
        // @ts-expect-error - intentional bad output
        .query(() => ({})),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/bad-output`, { method: 'GET' });
    const body = (await res.json()) as OpenApiErrorResponse;

    expect(res.status).toBe(500);
    expect(body).toEqual(
      expect.objectContaining({
        message: 'Output validation failed',
        code: 'INTERNAL_SERVER_ERROR',
      }),
    );
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('with void and trpc client', async () => {
    // ensure monkey patch doesnt break router
    const appRouter = t.router({
      withVoidQuery: t.procedure
        .meta({ openapi: { method: 'GET', path: '/with-void' } })
        .input(z.void())
        .output(z.object({ payload: z.any() }))
        .query(({ input }) => ({ payload: input })),
      withVoidMutation: t.procedure
        .meta({ openapi: { method: 'POST', path: '/with-void' } })
        .input(z.void())
        .output(z.object({ payload: z.any() }))
        .mutation(({ input }) => ({ payload: input })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    type AppRouter = typeof appRouter;
    const client = createTRPCClient<AppRouter>({
      links: [httpBatchLink({ url: `${url}/trpc` })],
    });

    {
      const res = await client.withVoidQuery.query();

      expect(res).toEqual({});
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();

      await expect(() => {
        // @ts-expect-error - send monkey patched input type
        return client.withVoidQuery.query({});
      }).rejects.toThrowErrorMatchingInlineSnapshot(`
      "[
        {
          \\"expected\\": \\"void\\",
          \\"code\\": \\"invalid_type\\",
          \\"path\\": [],
          \\"message\\": \\"Invalid input: expected void, received object\\"
        }
      ]"
      `);
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(1);

      clearMocks();
    }
    {
      const res = await client.withVoidMutation.mutate();

      expect(res).toEqual({});
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();

      await expect(() => {
        // @ts-expect-error - send monkey patched input type
        return client.withVoidMutation.mutate({});
      }).rejects.toThrowErrorMatchingInlineSnapshot(`
        "[
          {
            \\"expected\\": \\"void\\",
            \\"code\\": \\"invalid_type\\",
            \\"path\\": [],
            \\"message\\": \\"Invalid input: expected void, received object\\"
          }
        ]"
      `);
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(1);
    }
  });

  test('with DELETE mutation', async () => {
    const appRouter = t.router({
      echoDelete: t.procedure
        .meta({ openapi: { method: 'DELETE', path: '/echo-delete' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .mutation(({ input }) => input),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo-delete?payload=Mario`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ payload: 'Mario' });
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with POST query', async () => {
    const appRouter = t.router({
      echoPost: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo-post' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .query(({ input }) => input),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo-post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: 'Mario' }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ payload: 'Mario' });
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with thrown error', async () => {
    const appRouter = t.router({
      customError: t.procedure
        .meta({ openapi: { method: 'POST', path: '/custom-error' } })
        .input(z.void())
        .output(z.void())
        .mutation(() => {
          throw new Error('Custom error message');
        }),
      customTRPCError: t.procedure
        .meta({ openapi: { method: 'POST', path: '/custom-trpc-error' } })
        .input(z.void())
        .output(z.void())
        .mutation(() => {
          throw new TRPCError({
            message: 'Custom TRPCError message',
            code: 'CLIENT_CLOSED_REQUEST',
          });
        }),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/custom-error`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const body = (await res.json()) as OpenApiErrorResponse;

      expect(res.status).toBe(500);
      expect(body).toEqual(
        expect.objectContaining({
          message: 'Custom error message',
          code: 'INTERNAL_SERVER_ERROR',
        }),
      );
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(1);

      clearMocks();
    }
    {
      const res = await fetch(`${url}/custom-trpc-error`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const body = (await res.json()) as OpenApiErrorResponse;

      expect(res.status).toBe(499);
      expect(body).toEqual(
        expect.objectContaining({
          message: 'Custom TRPCError message',
          code: 'CLIENT_CLOSED_REQUEST',
        }),
      );
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(1);
    }
  });

  test('with formatErrorBody, sends the body it returns', async () => {
    const t2 = initTRPC.meta<OpenApiMeta>().create({
      errorFormatter: ({ error }) => ({
        warehouseId: 'w-1',
        identifier: 'req-1',
        success: false,
        error: error.message,
      }),
    });

    const appRouter = t2.router({
      forbidden: t2.procedure
        .meta({ openapi: { method: 'GET', path: '/forbidden' } })
        .input(z.void())
        .output(z.void())
        .query(() => {
          throw new TRPCError({ code: 'FORBIDDEN', message: 'Not your warehouse' });
        }),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
      formatErrorBody: ({ errorShape }) => errorShape,
    });

    const res = await fetch(`${url}/forbidden`, { method: 'GET' });

    expect(res.status).toBe(403);
    expect(res.headers.get('content-type')).toBe('application/json');
    // Exactly the router's error shape: no `message` or `code` set on top.
    expect(await res.json()).toStrictEqual({
      warehouseId: 'w-1',
      identifier: 'req-1',
      success: false,
      error: 'Not your warehouse',
    });
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('formatErrorBody receives the default body, the error shape and the error', async () => {
    const formatErrorBodyMock = jest.fn(
      ({ body }: { body: OpenApiErrorResponse; errorShape: unknown; error: TRPCError }) => ({
        ok: false,
        reason: body.message,
      }),
    );

    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(z.object({ name: z.string() }))
        .output(z.object({ name: z.string() }))
        .mutation(({ input }) => input),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
      formatErrorBody: formatErrorBodyMock,
    });

    {
      const res = await fetch(`${url}/echo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false, reason: 'Input validation failed' });
      expect(formatErrorBodyMock).toHaveBeenCalledTimes(1);
      expect(formatErrorBodyMock).toHaveBeenCalledWith({
        // What the adapter sends without the option.
        body: {
          message: 'Input validation failed',
          code: 'BAD_REQUEST',
          data: expect.objectContaining({ code: 'BAD_REQUEST', httpStatus: 400, path: 'echo' }),
          issues: [expect.objectContaining({ code: 'invalid_type', path: ['name'] })],
        },
        // tRPC's default shape, as its formatter returned it: a JSON-RPC `code`.
        errorShape: expect.objectContaining({
          code: -32600,
          data: expect.objectContaining({ code: 'BAD_REQUEST', httpStatus: 400 }),
        }),
        error: expect.objectContaining({ code: 'BAD_REQUEST' }),
      });
    }
    {
      const res = await fetch(`${url}/missing`, { method: 'GET' });

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ ok: false, reason: 'Not found' });
    }
    {
      formatErrorBodyMock.mockClear();
      const res = await fetch(`${url}/echo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Lily' }),
      });

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ name: 'Lily' });
      expect(formatErrorBodyMock).not.toHaveBeenCalled();
    }
  });

  test('with transformOutput, sends the body it returns', async () => {
    const transformOutputMock = jest.fn(({ data }: { data: unknown }) => {
      const { price, quantity } = data as { price: number; quantity: number };
      return { price: price.toFixed(2), quantity };
    });
    const output = z.object({ price: z.number(), quantity: z.number() });

    const appRouter = t.router({
      product: t.procedure
        .meta({ openapi: { method: 'GET', path: '/products/{id}' } })
        .input(z.object({ id: z.string() }))
        .output(output)
        .query(() => ({ price: 12.5, quantity: 2 })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
      createContext: () => ({ user: 'ana' }),
      transformOutput: transformOutputMock,
    });

    const res = await fetch(`${url}/products/p-1`, { method: 'GET' });

    expect(res.status).toBe(200);
    expect(await res.json()).toStrictEqual({ price: '12.50', quantity: 2 });
    expect(transformOutputMock).toHaveBeenCalledTimes(1);
    expect(transformOutputMock).toHaveBeenCalledWith({
      data: { price: 12.5, quantity: 2 },
      outputParser: output,
      type: 'query',
      path: 'product',
      procedure: appRouter._def.procedures.product,
      input: { id: 'p-1' },
      ctx: { user: 'ana' },
    });
    // `responseMeta` sees the body as it is sent.
    expect(responseMetaMock).toHaveBeenCalledWith(
      expect.objectContaining({ data: [{ price: '12.50', quantity: 2 }] }),
    );

    // The tRPC handler is not affected.
    const trpcRes = await fetch(`${url}/trpc/product?input=${encodeURIComponent('{"id":"p-1"}')}`);
    expect(await trpcRes.json()).toMatchObject({
      result: { data: { price: 12.5, quantity: 2 } },
    });
  });

  test('transformOutput can be async, and is not called for an error', async () => {
    const transformOutputMock = jest.fn(({ data }: { data: unknown }) =>
      Promise.resolve({ wrapped: data }),
    );

    const appRouter = t.router({
      ping: t.procedure
        .meta({ openapi: { method: 'GET', path: '/ping' } })
        .input(z.void())
        .output(z.literal('pong'))
        .query(() => 'pong' as const),
      forbidden: t.procedure
        .meta({ openapi: { method: 'GET', path: '/forbidden' } })
        .input(z.void())
        .output(z.void())
        .query(() => {
          throw new TRPCError({ code: 'FORBIDDEN', message: 'No' });
        }),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
      transformOutput: transformOutputMock,
    });

    const res = await fetch(`${url}/ping`, { method: 'GET' });
    expect(res.status).toBe(200);
    expect(await res.json()).toStrictEqual({ wrapped: 'pong' });

    transformOutputMock.mockClear();
    const errorRes = await fetch(`${url}/forbidden`, { method: 'GET' });
    expect(errorRes.status).toBe(403);
    expect(transformOutputMock).not.toHaveBeenCalled();
  });

  test('a transformOutput that throws answers with an error', async () => {
    const appRouter = t.router({
      ping: t.procedure
        .meta({ openapi: { method: 'GET', path: '/ping' } })
        .input(z.void())
        .output(z.literal('pong'))
        .query(() => 'pong' as const),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
      transformOutput: () => {
        throw new Error('transformOutput failed');
      },
    });

    const res = await fetch(`${url}/ping`, { method: 'GET' });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual(expect.objectContaining({ code: 'INTERNAL_SERVER_ERROR' }));
    expect(onErrorMock).toHaveBeenCalledTimes(1);
    // Not the procedure's own output, which the transform never rewrote.
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledWith(
      expect.objectContaining({ data: [undefined], errors: [expect.any(TRPCError)] }),
    );
  });

  test('transformOutput gets the input the procedure was called with', async () => {
    const transformOutputMock = jest.fn(({ data }: { data: unknown }) => data);

    const appRouter = t.router({
      product: t.procedure
        .meta({ openapi: { method: 'GET', path: '/products/{id}' } })
        .input(
          z.object({ id: z.string(), scale: z.number().default(2), page: z.number().default(1) }),
        )
        .output(z.object({ scale: z.number() }))
        .query(({ input }) => ({ scale: input.scale })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
      transformOutput: transformOutputMock,
    });

    const res = await fetch(`${url}/products/p-1?scale=3`, { method: 'GET' });

    expect(await res.json()).toStrictEqual({ scale: 3 });
    // `scale` converted from the query string; `page`'s default has not run.
    expect(transformOutputMock).toHaveBeenCalledWith(
      expect.objectContaining({ input: { id: 'p-1', scale: 3 } }),
    );
  });

  test('formatErrorBody gets the error shape typed from the router', () => {
    // tRPC infers a router's error shape from an `errorFormatter` that builds
    // on its `shape`.
    const t2 = initTRPC.meta<OpenApiMeta>().create({
      errorFormatter: ({ shape }) => ({ ...shape, success: false as const }),
    });
    const appRouter = t2.router({});

    const options: CreateOpenApiHttpHandlerOptions<typeof appRouter> = {
      router: appRouter,
      formatErrorBody: ({ errorShape }) => {
        const success: false = errorShape.success;
        // @ts-expect-error: this router's error shape has no `warehouseId`.
        void errorShape.warehouseId;
        return { success, message: errorShape.message };
      },
    };

    expect(options.formatErrorBody).toBeDefined();
  });

  test('with error formatter', async () => {
    const errorFormatterMock = jest.fn();

    const t2 = initTRPC
      .meta<OpenApiMeta>()
      .context<any>()
      .create({
        errorFormatter: ({ error, shape }) => {
          errorFormatterMock();
          if (error.code === 'INTERNAL_SERVER_ERROR') {
            return { ...shape, message: 'Custom formatted error message' };
          }
          return shape;
        },
      });

    const appRouter = t2.router({
      customFormattedError: t2.procedure
        .meta({ openapi: { method: 'POST', path: '/custom-formatted-error' } })
        .input(z.void())
        .output(z.void())
        .mutation(() => {
          throw new Error('Custom error message');
        }),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/custom-formatted-error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const body = (await res.json()) as OpenApiErrorResponse;

    expect(res.status).toBe(500);
    expect(body).toEqual(
      expect.objectContaining({
        message: 'Custom formatted error message',
        code: 'INTERNAL_SERVER_ERROR',
      }),
    );
    expect(errorFormatterMock).toHaveBeenCalledTimes(1);
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });

  test('with nested routers', async () => {
    const appRouter = t.router({
      procedure: t.procedure
        .meta({ openapi: { method: 'GET', path: '/procedure' } })
        .input(z.object({ payload: z.string() }))
        .output(z.object({ payload: z.string() }))
        .query(({ input }) => ({ payload: input.payload })),
      router: t.router({
        procedure: t.procedure
          .meta({ openapi: { method: 'GET', path: '/router/procedure' } })
          .input(z.object({ payload: z.string() }))
          .output(z.object({ payload: z.string() }))
          .query(({ input }) => ({ payload: input.payload })),
        router: t.router({
          procedure: t.procedure
            .meta({ openapi: { method: 'GET', path: '/router/router/procedure' } })
            .input(z.object({ payload: z.string() }))
            .output(z.object({ payload: z.string() }))
            .query(({ input }) => ({ payload: input.payload })),
        }),
      }),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/procedure?payload=one`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ payload: 'one' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await fetch(`${url}/router/procedure?payload=two`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ payload: 'two' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const res = await fetch(`${url}/router/router/procedure?payload=three`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ payload: 'three' });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    }
  });

  test('with multiple inputs', async () => {
    const appRouter = t.router({
      multiInput: t.procedure
        .meta({ openapi: { method: 'GET', path: '/multi-input' } })
        .input(z.object({ firstName: z.string() }))
        .input(z.object({ lastName: z.string() }))
        .output(z.object({ fullName: z.string() }))
        .query(({ input }) => ({ fullName: `${input.firstName} ${input.lastName}` })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/multi-input?firstName=Lily&lastName=Rose`, { method: 'GET' });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ fullName: 'Lily Rose' });
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with preprocess', async () => {
    const appRouter = t.router({
      preprocess: t.procedure
        .meta({ openapi: { method: 'GET', path: '/preprocess' } })
        .input(
          z.object({
            value: z.preprocess((arg) => [arg, arg], z.array(z.string())),
          }),
        )
        .output(z.object({ result: z.string() }))
        .query(({ input }) => ({ result: input.value.join('XXX') })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/preprocess?value=lol`, { method: 'GET' });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ result: 'lolXXXlol' });
    expect(createContextMock).toHaveBeenCalledTimes(1);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
  });

  test('with non-coerce preprocess', async () => {
    // only applies when zod does not support (below version v3.20.0)

    // @ts-expect-error - hack to disable zodSupportsCoerce
    zodUtils.zodSupportsCoerce = false;
    {
      const appRouter = t.router({
        plusOne: t.procedure
          .meta({ openapi: { method: 'GET', path: '/plus-one' } })
          .input(
            z.object({
              number: z.preprocess(
                (arg) => (typeof arg === 'string' ? parseInt(arg) : arg),
                z.number(),
              ),
            }),
          )
          .output(z.object({ result: z.number() }))
          .query(({ input }) => ({ result: input.number + 1 })),
      });

      const { url } = startHttpServerWithRouter({
        router: appRouter,
      });

      const res = await fetch(`${url}/plus-one?number=9`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ result: 10 });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    }
    // @ts-expect-error - hack to re-enable zodSupportsCoerce
    zodUtils.zodSupportsCoerce = true;
  });

  test('with coerce', async () => {
    const appRouter = t.router({
      getPlusOne: t.procedure
        .meta({ openapi: { method: 'GET', path: '/plus-one' } })
        .input(z.object({ number: z.number() }))
        .output(z.object({ result: z.number() }))
        .query(({ input }) => ({ result: input.number + 1 })),
      postPlusOne: t.procedure
        .meta({ openapi: { method: 'POST', path: '/plus-one' } })
        .input(z.object({ date: z.date() }))
        .output(z.object({ result: z.number() }))
        .mutation(({ input }) => ({ result: input.date.getTime() + 1 })),
      pathPlusOne: t.procedure
        .meta({ openapi: { method: 'GET', path: '/plus-one/{number}' } })
        .input(z.object({ number: z.number() }))
        .output(z.object({ result: z.number() }))
        .query(({ input }) => ({ result: input.number + 1 })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/plus-one?number=9`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ result: 10 });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }
    {
      const date = new Date();

      const res = await fetch(`${url}/plus-one`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ result: date.getTime() + 1 });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);

      clearMocks();
    }

    {
      const res = await fetch(`${url}/plus-one/9`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ result: 10 });
      expect(createContextMock).toHaveBeenCalledTimes(1);
      expect(responseMetaMock).toHaveBeenCalledTimes(1);
      expect(onErrorMock).toHaveBeenCalledTimes(0);
    }
  });

  test('with coerce, leaves values that are not strings for the schema to validate', async () => {
    const inputSchema = z.object({
      number: z.number(),
      nullableNumber: z.number().nullable().optional(),
      date: z.date().optional(),
      big: z.bigint().optional(),
      options: z.object({ limit: z.number().optional() }).optional(),
      ids: z.array(z.number()).optional(),
    });
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(inputSchema)
        .output(
          z.object({
            number: z.number(),
            nullableNumber: z.number().nullable().optional(),
            big: z.string().optional(),
          }),
        )
        .mutation(({ input }) => ({
          number: input.number,
          nullableNumber: input.nullableNumber,
          big: input.big?.toString(),
        })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });
    const post = (body: unknown) =>
      fetch(`${url}/echo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    {
      const res = await post({ number: 9, nullableNumber: null, big: 5 });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ number: 9, nullableNumber: null, big: '5' });
    }
    // zod's coercion would read these as 0, 1, 1970-01-01 and a bigint `JSON.parse` may have rounded.
    for (const body of [
      { number: null },
      { number: true },
      { number: 9, date: null },
      { number: 9, date: 0 },
      { number: 9, big: 2 ** 53 },
      { number: 9, big: 'abc' },
      { number: 9, options: [] },
      { number: 9, ids: '5' },
    ]) {
      const res = await post(body);

      expect(res.status).toBe(400);
    }
    // The schema is unchanged, so a caller that parses with it directly still gets an error.
    expect(inputSchema.safeParse({ number: '9' }).success).toBe(false);
  });

  test('with coerce, reads only "true" and "false" as booleans, and no empty value as 0', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'GET', path: '/echo' } })
        .input(
          z.object({
            flag: z.boolean().optional(),
            coercedFlag: z.coerce.boolean().optional(),
            number: z.number().optional(),
          }),
        )
        .output(
          z.object({
            flag: z.boolean().optional(),
            coercedFlag: z.boolean().optional(),
            number: z.number().optional(),
          }),
        )
        .query(({ input }) => input),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    for (const flag of [true, false]) {
      const res = await fetch(`${url}/echo?flag=${flag}`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ flag });
    }
    for (const query of [
      'flag=yes',
      'flag=TRUE',
      'flag=1',
      'flag=%20true',
      'number=',
      'number=%20',
    ]) {
      const res = await fetch(`${url}/echo?${query}`, { method: 'GET' });

      expect(res.status).toBe(400);
    }
    {
      // A `z.coerce` field is left to zod, which reads any string that is not empty as true.
      const res = await fetch(`${url}/echo?coercedFlag=false`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ coercedFlag: true });
    }
  });

  test('with coerce, converts a piped input against the schema that receives the request', async () => {
    const appRouter = t.router({
      transformThenPipe: t.procedure
        .meta({ openapi: { method: 'GET', path: '/transform-then-pipe' } })
        .input(
          z
            .object({ value: z.string() })
            .transform(({ value }) => ({ value: value.length }))
            .pipe(z.object({ value: z.number() })),
        )
        .output(z.object({ value: z.number() }))
        .query(({ input }) => input),
      countIds: t.procedure
        .meta({ openapi: { method: 'GET', path: '/count-ids' } })
        .input(
          z
            .object({ ids: z.array(z.number()) })
            .transform(({ ids }) => ({ total: ids.length }))
            .pipe(z.object({ total: z.number() }))
            .optional(),
        )
        .output(z.object({ total: z.number() }))
        .query(({ input }) => ({ total: input?.total ?? 0 })),
      preprocess: t.procedure
        .meta({ openapi: { method: 'GET', path: '/preprocess-object' } })
        .input(
          z.preprocess(
            (value) => value,
            z.object({ number: z.number() }).transform((value) => value),
          ),
        )
        .output(z.object({ number: z.number() }))
        .query(({ input }) => input),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    {
      const res = await fetch(`${url}/transform-then-pipe?value=hello`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ value: 5 });
    }
    for (const [query, total] of [
      ['ids=5', 1],
      ['ids=5&ids=6', 2],
    ] as const) {
      const res = await fetch(`${url}/count-ids?${query}`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ total });
    }
    {
      const res = await fetch(`${url}/preprocess-object?number=9`, { method: 'GET' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ number: 9 });
    }
  });

  test('with coerce, converts strings inside arrays, nested objects, wrappers and recursive schemas', async () => {
    const node = z.object({
      n: z.number(),
      get children() {
        return z.array(node).optional();
      },
    });
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(
          z.object({
            ids: z.array(z.number()),
            nested: z.object({ when: z.date(), big: z.bigint() }),
            maybe: z.number().nullable().default(1),
            lazyFlag: z.lazy(() => z.boolean().optional()),
            tree: node,
            nullableNested: z.object({ a: z.number() }).nullable(),
          }),
        )
        .output(
          z.object({
            ids: z.array(z.number()),
            when: z.string(),
            big: z.string(),
            maybe: z.number().nullable(),
            lazyFlag: z.boolean().optional(),
            tree: node,
            nullableNested: z.object({ a: z.number() }).nullable(),
          }),
        )
        .mutation(({ input }) => ({
          ids: input.ids,
          when: input.nested.when.toISOString(),
          big: input.nested.big.toString(),
          maybe: input.maybe,
          lazyFlag: input.lazyFlag,
          tree: input.tree,
          nullableNested: input.nullableNested,
        })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids: ['1', '2'],
        nested: { when: '2026-01-01T00:00:00.000Z', big: '5' },
        maybe: '3',
        lazyFlag: 'true',
        tree: { n: '1', children: [{ n: '2' }] },
        nullableNested: null,
      }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      ids: [1, 2],
      when: '2026-01-01T00:00:00.000Z',
      big: '5',
      maybe: 3,
      lazyFlag: true,
      tree: { n: 1, children: [{ n: 2 }] },
      nullableNested: null,
    });
    // An absent shape key is defined as own `undefined` so an inherited name
    // such as `toString` cannot resolve to an `Object.prototype` member.
    expect(zodUtils.coerceInput(z.object({ toString: z.string().optional() }), {})).toEqual({
      toString: undefined,
    });
    expect(
      Object.prototype.hasOwnProperty.call(
        zodUtils.coerceInput(z.object({ toString: z.string().optional() }), {}) as object,
        'toString',
      ),
    ).toBe(true);
    // Nested objects and arrays are copied, so the input itself is left as it arrived.
    const original = { ids: ['1'], nested: { big: '5' } };
    zodUtils.coerceInput(
      z.object({ ids: z.array(z.number()), nested: z.object({ big: z.bigint() }) }),
      original,
    );
    expect(original).toEqual({ ids: ['1'], nested: { big: '5' } });
  });

  test('with coerce, does not let a __proto__ key set the prototype of the input', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({ openapi: { method: 'POST', path: '/echo' } })
        .input(
          z.object({
            profile: z.object({ name: z.string(), isAdmin: z.boolean().default(false) }),
          }),
        )
        .output(z.object({ isAdmin: z.boolean() }))
        .mutation(({ input }) => ({ isAdmin: input.profile.isAdmin })),
      flat: t.procedure
        .meta({ openapi: { method: 'POST', path: '/flat' } })
        .input(z.object({ name: z.string(), isAdmin: z.boolean().default(false) }))
        .output(z.object({ isAdmin: z.boolean() }))
        .mutation(({ input }) => ({ isAdmin: input.isAdmin })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    // Written as text, because `__proto__` in an object literal sets the prototype instead.
    for (const [path, json] of [
      ['/echo', '{"profile":{"__proto__":{"isAdmin":true},"name":"x"}}'],
      ['/flat', '{"__proto__":{"isAdmin":true},"name":"x"}'],
    ]) {
      const res = await fetch(`${url}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: json,
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ isAdmin: false });
    }
  });

  test('leaves optional fields the request omits out of the input', async () => {
    const appRouter = t.router({
      update: t.procedure
        .meta({ openapi: { method: 'POST', path: '/update' } })
        .input(z.object({ name: z.string().optional(), note: z.string().optional() }))
        .output(z.object({ keys: z.array(z.string()), hasNote: z.boolean() }))
        .mutation(({ input }) => ({ keys: Object.keys(input), hasNote: 'note' in input })),
      search: t.procedure
        .meta({ openapi: { method: 'GET', path: '/search' } })
        .input(z.object({ name: z.string().optional(), page: z.number().optional() }))
        .output(z.object({ keys: z.array(z.string()) }))
        .query(({ input }) => ({ keys: Object.keys(input) })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const bodyRes = await fetch(`${url}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x' }),
    });
    expect(bodyRes.status).toBe(200);
    expect(await bodyRes.json()).toEqual({ keys: ['name'], hasNote: false });

    const queryRes = await fetch(`${url}/search?name=x`, { method: 'GET' });
    expect(queryRes.status).toBe(200);
    expect(await queryRes.json()).toEqual({ keys: ['name'] });
  });

  test('rejects a JSON body that is not an object instead of reading it as {}', async () => {
    const appRouter = t.router({
      update: t.procedure
        .meta({ openapi: { method: 'POST', path: '/update' } })
        .input(z.object({ name: z.string().optional() }))
        .output(z.object({ ok: z.boolean() }))
        .mutation(() => ({ ok: true })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    for (const [json, received] of [
      ['[1,2]', 'array'],
      ['"text"', 'string'],
      ['42', 'number'],
      ['true', 'boolean'],
      ['null', 'null'],
    ]) {
      const res = await fetch(`${url}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: json,
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(
        expect.objectContaining({
          code: 'BAD_REQUEST',
          message: 'Input validation failed',
          issues: [
            expect.objectContaining({
              code: 'invalid_type',
              expected: 'object',
              message: `Invalid input: expected object, received ${received}`,
              path: [],
            }),
          ],
        }),
      );
    }
  });

  test('with coerce, passes the input to onError before conversion', async () => {
    const appRouter = t.router({
      fail: t.procedure
        .meta({ openapi: { method: 'GET', path: '/fail' } })
        .input(z.object({ number: z.number() }))
        .output(z.object({}))
        .query(() => {
          throw new TRPCError({ code: 'CONFLICT' });
        }),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/fail?number=9`, { method: 'GET' });

    expect(res.status).toBe(409);
    expect(onErrorMock).toHaveBeenCalledWith(expect.objectContaining({ input: { number: '9' } }));
  });

  test('with x-www-form-urlencoded', async () => {
    const appRouter = t.router({
      echo: t.procedure
        .meta({
          openapi: {
            method: 'POST',
            path: '/echo',
            contentTypes: ['application/x-www-form-urlencoded'],
          },
        })
        .input(z.object({ payload: z.array(z.string()) }))
        .output(z.object({ result: z.string() }))
        .query(({ input }) => ({ result: input.payload.join(' ') })),
    });

    const { url } = startHttpServerWithRouter({
      router: appRouter,
    });

    const res = await fetch(`${url}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'payload=Hello&payload=World',
    });
    const body = await res.json();

    expect(res.status).toBe(415);
    expect(body).toEqual(expect.objectContaining({ code: 'UNSUPPORTED_MEDIA_TYPE' }));
    expect(createContextMock).toHaveBeenCalledTimes(0);
    expect(responseMetaMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(1);
  });
});
