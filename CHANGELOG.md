# Changelog

## 3.8.0

### Features

- feat: a `transformOutput` option on every adapter rewrites the body of a successful response before it is serialized, for an API whose REST responses must differ from what its tRPC clients receive, such as a `Decimal` sent as a fixed-scale string. It receives the procedure's output, its `outputParser` (the schema passed to `.output()`), the procedure, its `path` and `type`, the `input` the procedure was called with and the `ctx`, and returns the body to send. It can be async. `responseMeta` receives the body it returned; if it throws, the request is answered with an error. Without the option, response bodies are unchanged. The generated OpenAPI document still describes the procedure's output schema ([#204](https://github.com/mcampa/trpc-to-openapi/pull/204)).

## 3.7.1

### Fixes

- fix: the published type declarations no longer import `@trpc/client`, which is not a dependency of this package. In a project without it, the `headers` that `responseMeta` returns was typed `any` (with `skipLibCheck`) or failed to resolve (without it). `headers` is now a header record or a `Headers` instance, which is what the adapters send. A `Map` or an array of header pairs, which the old type allowed but the adapters never sent, now fails to compile. `check:package` now fails when a published declaration imports a package that is not a dependency or peer dependency ([#202](https://github.com/mcampa/trpc-to-openapi/pull/202)).

### Docs, CI and dependencies

- docs: `SECURITY.md` asks for vulnerabilities to be reported through GitHub's private vulnerability reporting, and explains how to check a release's provenance with `npm audit signatures` ([#201](https://github.com/mcampa/trpc-to-openapi/pull/201)).
- chore: the dev tools and examples are on current versions, which clears most of the open Dependabot alerts. The Fastify example moved to Fastify 5 and its plugins. Dependabot now proposes updates weekly, after a 7-day cooldown, with the tools' and examples' minor and patch updates grouped into one pull request ([#197](https://github.com/mcampa/trpc-to-openapi/pull/197), [#199](https://github.com/mcampa/trpc-to-openapi/pull/199), [#200](https://github.com/mcampa/trpc-to-openapi/pull/200), [#203](https://github.com/mcampa/trpc-to-openapi/pull/203)).

## 3.7.0

### Features

- feat: a `formatErrorBody` option on every adapter replaces the JSON body of error responses, for an API whose errors must follow a format of its own, such as a partner's. It receives the default body, the router's error shape and the error, and returns the body to send. Status codes and headers still come from the error and `responseMeta`. It also covers the errors the adapters answer themselves: the fetch and Hono 413 for an oversized body, the fetch adapter's last-resort 500 when a callback throws, and the Next and Nuxt 500 for a missing `trpc` query. Without the option, error bodies are unchanged. The generated OpenAPI document still describes the default error body ([#195](https://github.com/mcampa/trpc-to-openapi/pull/195)). Closes [#168](https://github.com/mcampa/trpc-to-openapi/issues/168), reported by [@jimpanzeeee](https://github.com/jimpanzeeee).

## 3.6.0

### Behavior changes

- fix: a JSON request body that is not an object (an array, string, number, boolean or `null`) now fails input validation with `400 Input validation failed`, as it does over tRPC. It used to reach a procedure whose input fields are all optional as `{}`. `onError`, `errorFormatter` and tRPC middlewares that read the raw input now receive that body as sent ([#191](https://github.com/mcampa/trpc-to-openapi/pull/191)).
- fix(fastify): the plugin types `createContext` and `onError` with Fastify's request and reply, which is what they receive at runtime. Callbacks typed with Node's `IncomingMessage` since 3.4.0 need their parameter types updated ([#187](https://github.com/mcampa/trpc-to-openapi/pull/187)) by [@meriadec](https://github.com/meriadec).

### Fixes

- fix: optional input fields that a request leaves out stay absent from the input, as over tRPC, instead of arriving as own `undefined` keys, so `Object.keys(input)` and `"key" in input` only report fields the client sent. Regression in 3.4.0. Fields named after `Object.prototype` members (`toString`, `constructor`, ...) keep the 3.4.0 protection ([#191](https://github.com/mcampa/trpc-to-openapi/pull/191)). Closes [#188](https://github.com/mcampa/trpc-to-openapi/issues/188).
- fix: an empty JSON body is read as no body in the standalone, fetch and Hono adapters, as in the other adapters, instead of returning `400 PARSE_ERROR` ([#192](https://github.com/mcampa/trpc-to-openapi/pull/192)).
- fix: each operation keeps its own error response `description`. Before, the first operation that declared a status code set the description for every operation using it. The shared `error.<code>` components now take their `title` and `example` from the code's generic message, so the default 400/401/403 components read "Bad request", "Unauthorized" and "Forbidden" ([#185](https://github.com/mcampa/trpc-to-openapi/pull/185)) by [@RClaudiuM](https://github.com/RClaudiuM). Closes [#172](https://github.com/mcampa/trpc-to-openapi/issues/172).
- fix: ESM consumers get ESM type declarations. `exports` now gives `import` the `.d.mts` declarations of the ESM build and `require` the CommonJS ones, with `types` first in each, so TypeScript's `node16`, `nodenext` and `bundler` resolution no longer see CommonJS types for ESM ([#193](https://github.com/mcampa/trpc-to-openapi/pull/193)).

### CI and release

- ci: npm releases are published from `.github/workflows/release.yml` through npm trusted publishing, with provenance, and each version gets a `vX.Y.Z` tag and a GitHub Release. No npm token is stored in the repository. CI also lints, checks formatting, runs `publint` and `attw` on the package, and installs the packed tarball on Node 20, 22 and 24 ([#190](https://github.com/mcampa/trpc-to-openapi/pull/190), [#193](https://github.com/mcampa/trpc-to-openapi/pull/193)).
- chore: bump `cors` to 2.8.6 in the lockfile ([#184](https://github.com/mcampa/trpc-to-openapi/pull/184)).

## 3.5.0

- feat: add a Hono adapter (`createOpenApiHonoHandler`). It is a thin wrapper over the fetch adapter: it takes the native `Request` from `c.req.raw`, passes the Hono `Context` to `createContext`, and defaults `endpoint` to `/` ([#165](https://github.com/mcampa/trpc-to-openapi/pull/165)) by [@VikalpP](https://github.com/VikalpP). Closes [#147](https://github.com/mcampa/trpc-to-openapi/issues/147).
- chore: bump `swagger-ui-express` in the Express example to 5.0.1 ([#134](https://github.com/mcampa/trpc-to-openapi/pull/134)).

## 3.4.0

- fix: harden query/path input coercion and prototype safety ([#177](https://github.com/mcampa/trpc-to-openapi/pull/177), building on [#173](https://github.com/mcampa/trpc-to-openapi/pull/173) by [@akremer68](https://github.com/akremer68)). Boolean query/path parameters now accept only `"true"` and `"false"` (`"false"`, `"0"`, `"no"` and `"off"` previously became `true`), and number, bigint and date coercion follows strict query/path rules; JSON body strings keep their previous numeric/date coercion. Coercion no longer mutates the router's schemas, recursive schemas no longer overflow the stack, `__proto__` input keys are dropped instead of changing a prototype, optional fields named `toString`/`constructor` work again, and malformed JSON bodies return 400 instead of 500. BigInt responses serialize as decimal strings and the generated schema describes them as strings.
- fix: harden route matching and path parameters ([#175](https://github.com/mcampa/trpc-to-openapi/pull/175); supersedes the path-decoding part of [#166](https://github.com/mcampa/trpc-to-openapi/pull/166) by [@Sam152](https://github.com/Sam152)). Static routes are matched before parameter routes, path literals are escaped before regex compilation, names such as `user-id` work, duplicate and empty parameter names are rejected, and captured values are URL-decoded while `%2F`/`%5C` stay encoded; malformed escapes return a clean 400. The Next.js adapter re-encodes already-decoded segments, and the route cache is memoized per router.
- fix: harden the fetch adapter and share URL/content-type handling across adapters ([#176](https://github.com/mcampa/trpc-to-openapi/pull/176)). Endpoint stripping only removes leading path segments (fixes 404s when the host starts with the endpoint), `maxBodySize` is enforced while streaming (including void-input and `DELETE` routes) and validated at startup, opaque-origin requests no longer throw, an `onError` that reads `req.body` no longer hangs the request, and Fastify strips its prefix and `basePath` on segment boundaries.
- fix: emit `requestHeaders` for procedures without input, support `Headers` instances in `responseMeta`, pass `resHeaders` to the fetch adapter's `createContext`, and document `responseHeaders` as applying to the success response only ([#178](https://github.com/mcampa/trpc-to-openapi/pull/178)).
- docs: clarify that `meta.openapi.requestHeaders` and `responseHeaders` are documentation-only and are not validated or enforced at runtime ([#174](https://github.com/mcampa/trpc-to-openapi/pull/174)).
- refactor: replace unsafe `any` types and casts across the adapters, generator and zod helpers with precise types and runtime checks ([#180](https://github.com/mcampa/trpc-to-openapi/pull/180)). Adapter callback types (`createContext`, `onError`, `responseMeta`), `OpenApiRouter` and `OpenApiProcedure` are now accurate; the standalone adapter types `createContext` with the `Request` it actually receives, and literal schemas are read through their `values` array, so multi-value literals work.

## 3.3.3

- fix: add `options` to `CreateOpenApiFetchHandlerOptions`. The fetch adapter already forwarded its options object to the node-http handler; only the type was missing, so a router with a custom scalar schema failed to typecheck when passing `options.override`.

## 3.3.2

- fix: forward `options` to `zod-openapi`'s `createDocument`. The field was dropped from `GenerateOpenApiDocumentOptions` in 3.3.0, so `options.override` (for example, a custom Decimal-to-number schema) was silently ignored and document generation threw on custom schemas. Restores the field and adds a regression test.
- fix: accept the same `options` in the Node HTTP adapters (standalone, express, fastify, koa, next) and forward them to the non-production router validation, so a router with a custom scalar schema can build the handler.

## 3.3.1

- fix: raise the `h3` floor to `^1.15.11`, the first release that closes all five current advisories: request smuggling `GHSA-mp2g-9vg9-f4cg`, SSE injection `GHSA-22cc-p3c6-wpvm` and `GHSA-4hxc-9384-m385`, and the two `serveStatic` traversals `GHSA-wr4h-v87w-p3r7` / `GHSA-72gr-qfp7-vwhw`. The previous `^1.15.5` range allowed 1.15.11, but an existing lockfile stayed on the vulnerable releases; the raised floor forces the patched one.
- fix: upgrade `openapi3-ts` to 4.6.2, which raises its `yaml` floor to `^2.9.1` (`GHSA-48c2-rrv3-qjmp`).
- chore: pin `qs` 6.16.1 and `yaml` 2.9.1 in the workspace so the remaining transitive advisories in the examples are patched too.

## 3.3.0

- feat: add `contact` and `license` fields to `GenerateOpenApiDocumentOptions` [#157](https://github.com/mcampa/trpc-to-openapi/pull/157) by [@liorp](https://github.com/liorp)
- feat: support zod v3 (≥3.25) alongside v4 via the `zod/v4` permalink import; widens the `zod` peer dep to `^3.25.0 || ^4.0.0` [#161](https://github.com/mcampa/trpc-to-openapi/pull/161) (supersedes [#158](https://github.com/mcampa/trpc-to-openapi/pull/158) by [@Sam152](https://github.com/Sam152))
- fix: bump `zod-openapi` to 5.4.6 and raise its peer dep minimum to `^5.4.4` to avoid the discriminated-union crash on zod ≥4.1.13 [#162](https://github.com/mcampa/trpc-to-openapi/pull/162) (supersedes [#151](https://github.com/mcampa/trpc-to-openapi/pull/151) by [@gaetansenn](https://github.com/gaetansenn))
- fix: add OpenAPI extension index signature to contact/license types so they satisfy `zod-openapi`'s `InfoObject` [#160](https://github.com/mcampa/trpc-to-openapi/pull/160)
- chore: bump `h3` to `^1.15.5` [#159](https://github.com/mcampa/trpc-to-openapi/pull/159) by [@cpimhoff](https://github.com/cpimhoff)

## 3.2.0

- fix: Zod 4 compatibility for `prefault`, transform pipes, and refined-schema `.omit()` [#155](https://github.com/mcampa/trpc-to-openapi/pull/155) by [@MendyLanda](https://github.com/MendyLanda) (fixes [#153](https://github.com/mcampa/trpc-to-openapi/issues/153))

## 3.1.0

- feat: Add API to override default generated operationId [#107](https://github.com/mcampa/trpc-to-openapi/pull/107) by [@agrippa1994](https://github.com/agrippa1994)
- feat: enhance input handling for optional arrays in OpenAPI handler [#116](https://github.com/mcampa/trpc-to-openapi/pull/116) by [@alexkh13](https://github.com/alexkh13)
- feat: Allows passing complex examples to objects [#121](https://github.com/mcampa/trpc-to-openapi/pull/121) by [@ntgussoni](https://github.com/ntgussoni)
- feat: add support for schema definitions as components [#127](https://github.com/mcampa/trpc-to-openapi/pull/127) by [@bucko13](https://github.com/bucko13)
- feat: Allow tRPC procedures without input validation [#131](https://github.com/mcampa/trpc-to-openapi/pull/131) by [@gaetansenn](https://github.com/gaetansenn)

## 3.0.1

- fix: bug in replace reply.raw with reply https://github.com/mcampa/trpc-to-openapi/pull/104/files

## 3.0.0

- Zod v4 and zod-openapi v5. Thanks to [edcaron](https://github.com/edcaron) for the change in https://github.com/mcampa/trpc-to-openapi/pull/98

## 2.4.0

- fix: replace `reply.raw` with reply for fastify adapter https://github.com/mcampa/trpc-to-openapi/pull/99

## 2.3.1

- fix: meta can be undefined

## 2.3.0

- feat(generator): add filter option to selectively include procedures in OpenAPI output

## 2.2.0

- Upgrade to tRPC 11.1.0

## 2.1.5

- fix(fastify): send raw request in http handler https://github.com/mcampa/trpc-to-openapi/pull/63. Contribution by [@meriadec](https://github.com/meriadec)

## 2.1.4

- Koa adapter https://github.com/mcampa/trpc-to-openapi/pull/47. Contribution by [@danperkins](https://github.com/danperkins)
- Fix for Fastify adapter https://github.com/mcampa/trpc-to-openapi/pull/56. Contribution by [@natejohnson05](https://github.com/natejohnson05)

## 2.1.3

- Export all internals https://github.com/mcampa/trpc-to-openapi/pull/44. Contribution by [@bkniffler](https://github.com/bkniffler)
- CVE fixes by running npm audit fix.

## 2.1.2

- bug fix: remove lodash.cloneDeep from the build output

## 2.1.1 (bad build, do not use)

- chore: remove lodash.cloneDeep and update some dependencies

## 2.1.0

- Updated the minimum version of `zod-openapi` to 4.1.0.
- Changed `zod-openapi` to a peer dependency.
- The `protect` option now defaults to `true`.
- Improved Error schema titles

## 2.0.4

- Upgraded to tRPC 11.0.0-rc.648.

## 2.0.3

- Added support for array inputs in GET requests.
