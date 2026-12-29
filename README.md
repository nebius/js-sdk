# Nebius AI SDK for TypeScript and ECMAScript environments

The Nebius AI SDK for TypeScript is a client library for
[Nebius AI Cloud](https://nebius.com) services. It uses gRPC. Use the SDK to
authenticate, manage resources, and call Nebius APIs from Node.js.

## Documentation

- [API reference and service index](https://nebius.github.io/js-sdk/documents/SERVICES.html)
- [Nebius API definitions](https://github.com/nebius/api)

The build generates TypeScript API sources in `src/api/` from the protobuf files
in `nebius-api/`.
Do not edit these generated files.

## Install

Install the package from npm:

```bash
npm install @nebius/js-sdk
```

To build this repository, use Node.js 24:

```bash
git clone --recurse-submodules git@github.com:nebius/js-sdk.git
cd js-sdk
nvm use
npm install
npm run build
```

The package supports Node.js versions 22 through 26. The release build uses
Node.js 24. You can use the published SDK from TypeScript 6 and 7 projects.
See the [compatibility tests](https://github.com/nebius/js-sdk/blob/main/CONTRIBUTING.md#runtime-dependency-compatibility)
for the dependency sets that CI checks.

## Import the SDK

Use an ECMAScript module import:

```ts
import { SDK } from '@nebius/js-sdk';
```

Or use CommonJS:

```js
const { SDK } = require('@nebius/js-sdk');
```

The package provides both formats:

- `dist/esm` contains the ECMAScript modules.
- `dist/cjs` contains the CommonJS modules.

## Initialize the SDK

Set
[`SDKOptions.userAgentPrefix`](https://nebius.github.io/js-sdk/interfaces/sdk.SDKOptions.html#useragentprefix)
to identify your application and optionally its version. The examples use
`example-application/1.0`. If the prefix is missing, blank, or malformed, the SDK
logs a warning and uses its default user-agent.

The following example creates an SDK without credentials:

```ts
import { SDK } from '@nebius/js-sdk';

const sdk = new SDK({
  userAgentPrefix: 'example-application/1.0',
});
```

Calls that require authentication fail until you set credentials.

### IAM token

Read an IAM token from the `NEBIUS_IAM_TOKEN` environment variable:

```ts
import { SDK } from '@nebius/js-sdk';
import { EnvBearer } from '@nebius/js-sdk/runtime/token/static';

const sdk = new SDK({
  credentials: new EnvBearer('NEBIUS_IAM_TOKEN'),
  userAgentPrefix: 'example-application/1.0',
});
```

You can also pass a token string or a
[`StaticBearer`](https://nebius.github.io/js-sdk/classes/runtime_token_static.StaticBearer.html):

```ts
import { SDK } from '@nebius/js-sdk';
import { StaticBearer } from '@nebius/js-sdk/runtime/token/static';

const token = process.env.NEBIUS_IAM_TOKEN;
if (!token?.trim()) {
  throw new Error('NEBIUS_IAM_TOKEN must contain an IAM token');
}

const sdkFromString = new SDK({
  credentials: token,
  userAgentPrefix: 'example-application/1.0',
});

const sdkFromBearer = new SDK({
  credentials: new StaticBearer(token),
  userAgentPrefix: 'example-application/1.0',
});
```

### Nebius CLI configuration

Use the Nebius CLI configuration to get credentials, an endpoint, and a
default parent ID:

```ts
import { SDK } from '@nebius/js-sdk';
import { Config } from '@nebius/js-sdk/runtime/cli_config';

const sdk = new SDK({
  configReader: new Config({ clientId: 'example-application' }),
  userAgentPrefix: 'example-application/1.0',
});
```

See the [`Config` reference](https://nebius.github.io/js-sdk/classes/runtime_cli_config.Config.html)
for profile and environment settings.

To opt in to VM discovery when the CLI file is missing, use the async factory:

```ts
const config = await Config.load({ clientId: 'example-application' });
const sdk = new SDK({ configReader: config, userAgentPrefix: 'example-application/1.0' });
```

It probes the VM metadata endpoint, then checks `/mnt/cloud-metadata/token`.
An existing invalid CLI file still raises an error. `new Config()` remains synchronous
and requires the CLI file.

### HTTP metadata token endpoint

Set an HTTP metadata endpoint explicitly, or use `token-endpoint` in the selected CLI profile:

```ts
const sdk = new SDK({
  credentials: { tokenEndpoint: 'http://metadata.example/token' },
  userAgentPrefix: 'example-application/1.0',
});
const token = await sdk.getToken();
```

The endpoint must return a JSON object of at most 64 KiB. Use a non-empty
`access_token` string and an ISO 8601 timestamp for `expires_at`, for example
`2030-01-01T00:00:00Z`. Include both the date and time. Use `Z`, a numeric
offset such as `+02:00` or `+0200`, or omit the offset for UTC.
Acquisition starts when a token is needed.
`EnvBearer` defaults to `NEBIUS_IAM_TOKEN`. Environment credentials and CLI configuration remain opt-in.

Explicit invalid credentials now fail during SDK construction. Unsupported credential shapes,
service-account reader failures, and CLI profile or credential initialization failures throw
instead of disabling authorization. Token acquisition from lazy sources still starts on demand.

### Per-request credentials

Use named providers to choose an identity for each request:

```ts
import { OneOfProvider } from '@nebius/js-sdk/runtime/authorization/one_of';
import { TokenProvider } from '@nebius/js-sdk/runtime/authorization/token';
import { StaticBearer } from '@nebius/js-sdk/runtime/token/static';

const sdk = new SDK({
  credentials: new OneOfProvider({
    primary: new TokenProvider(new StaticBearer(primaryToken)),
    secondary: new TokenProvider(new StaticBearer(secondaryToken)),
    anonymous: null,
  }),
  userAgentPrefix: 'example-application/1.0',
});
await sdk.whoami(undefined, { authorizationOptions: { selector: 'secondary' } });
await sdk.close();
```

Each request requires a known selector. Each selected provider retains its own
renewal and recovery behavior. SDK shutdown closes all providers.

### Migration from previous JS releases

If you use a custom metadata endpoint, include `expires_at` in each successful
response. The SDK now rejects missing or invalid expiration times and responses
larger than 64 KiB.

Interactive federation login requires a valid HTTP or HTTPS endpoint. The SDK
uses HTTPS when the endpoint has no scheme. Use valid percent escapes in the
path and fragment.

A successful federation callback returns HTTP 200. The page shows
`https://auth.nebius.com/ui/success` in a full-screen iframe. It tries to close
the tab after 10 seconds. If the browser keeps the tab open, close it manually.
The local confirmation stays visible until the hosted page is ready.
If IPv4 is unavailable, the SDK listens on `[::1]` and keeps the local confirmation.
The same timer applies.

Cached impersonation uses the actor's positive acquisition budget plus five
seconds for token exchange. Interactive federation login no longer has the
fixed five-second impersonation limit. Set `refreshRequestTimeoutMs` on
`CachedImpersonatedBearer` for an explicit total cap. On `RenewableBearer`,
`null` uses the source's positive budget, or five seconds. The default remains
an explicit five-second budget.
Custom bearers can expose `acquisitionBudgetMs`. Transparent wrappers must
forward it. Caller deadlines still limit how long each request waits.

If you used `EnvBearer()` with `NEBIUS_TOKEN`, rename that variable to `NEBIUS_IAM_TOKEN`
or pass `new EnvBearer('NEBIUS_TOKEN')` explicitly. Catch SDK construction errors where
your application loads CLI configuration or service-account credentials. Failed operation
waits now reject with `OperationError`; its `operation` property retains the failed state.
The default retry count is now 2 retries after the first attempt, for 3 total attempts.
`FederationAccountBearer` uses `timeoutMs` for the browser callback and token HTTP request together.

### Service account object

Pass the service account ID, public key ID, and PEM private key:

```ts
import { SDK } from '@nebius/js-sdk';

const sdk = new SDK({
  credentials: {
    serviceAccountId: 'serviceaccount-xxxxx',
    publicKeyId: 'public-key-id',
    privateKeyPem: '-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----',
  },
  userAgentPrefix: 'example-application/1.0',
});
```

### Service account credentials file

Use
[`CredentialsFileReader`](https://nebius.github.io/js-sdk/classes/runtime_service_account_credentials_file.CredentialsFileReader.html)
to read a Nebius service account credentials file:

```ts
import { SDK } from '@nebius/js-sdk';
import { CredentialsFileReader } from '@nebius/js-sdk/runtime/service_account/credentials_file';

const sdk = new SDK({
  credentials: new CredentialsFileReader('~/.config/nebius/credentials.json'),
  userAgentPrefix: 'example-application/1.0',
});
```

You can also use
[`PkFileReader`](https://nebius.github.io/js-sdk/classes/runtime_service_account_pk_file.PkFileReader.html)
with a separate private key file.

### User-agent

[`SDKOptions.userAgentPrefix`](https://nebius.github.io/js-sdk/interfaces/sdk.SDKOptions.html#useragentprefix)
places your application name and version before the SDK user-agent. For
example, the SDK sends a value in this form:

```text
example-application/1.0 nebius-js-sdk/<version> (node/<major>; <platform>/<architecture>; <esm-or-cjs>)
```

The SDK adds the Node.js major version, operating system, CPU architecture, and
module format to the user-agent. Set `userAgentPrefix` to identify your
application or framework integration. The SDK does not identify frameworks
automatically.

Start the prefix with the application name. Use lowercase ASCII letters and
digits in application and library names. Separate name segments with a single
dot or hyphen, as in `compute.instance`. You can append a slash and a version
to each name. Versions can contain
lowercase letters, digits, dots, and hyphens.

A name, with or without a version, can be followed by a comment in parentheses,
such as `(prod; region/eu-west1)`. Use the same name and optional version format
for comment entries. Separate entries with semicolons and an optional single
space. Separate names and comments with single spaces. Omit leading and
trailing spaces.

If you write a library that wraps the SDK, accept the application's prefix.
Append your library name before passing the value to `userAgentPrefix`.
For example, pass `example-application/1.0 example-library/2.0`.

You can also set `grpc.primary_user_agent` or `grpc.secondary_user_agent` in
[`SDKOptions.clientOptions`](https://nebius.github.io/js-sdk/interfaces/sdk.SDKOptions.html#clientoptions)
and
[`SDKOptions.perAddress`](https://nebius.github.io/js-sdk/interfaces/sdk.SDKOptions.html#peraddress).
The SDK preserves these values and adds its own user-agent.

## Test credentials and close the SDK

Call
[`SDK.whoami()`](https://nebius.github.io/js-sdk/classes/sdk.SDK.html#whoami)
to test credentials. Close the SDK when your application no longer needs it:

```ts
import { SDK } from '@nebius/js-sdk';
import { EnvBearer } from '@nebius/js-sdk/runtime/token/static';

const sdk = new SDK({
  credentials: new EnvBearer('NEBIUS_IAM_TOKEN'),
  userAgentPrefix: 'example-application/1.0',
});

try {
  const profile = await sdk.whoami();
  console.log('Signed-in profile:', profile);
} finally {
  await sdk.close();
}
```

## Call a service

Generated service clients accept the SDK as their first constructor argument.
Generated message objects provide a
[`create()`](https://nebius.github.io/js-sdk/interfaces/runtime_protos_core.MessageFns.html#create)
function.

```ts
import { SDK } from '@nebius/js-sdk';
import { BucketService, CreateBucketRequest } from '@nebius/js-sdk/api/nebius/storage/v1/index';
import { EnvBearer } from '@nebius/js-sdk/runtime/token/static';

const sdk = new SDK({
  credentials: new EnvBearer('NEBIUS_IAM_TOKEN'),
  userAgentPrefix: 'example-application/1.0',
});

try {
  const buckets = new BucketService(sdk);
  const request = CreateBucketRequest.create({/* Set the request fields. */});
  const operation = await buckets.create(request).result;
  await operation.wait();
  console.log('Created resource:', operation.resourceId());
} finally {
  await sdk.close();
}
```

Many write methods return an
[`Operation`](https://nebius.github.io/js-sdk/classes/runtime_operation.Operation.html).
Use
[`Request.result`](https://nebius.github.io/js-sdk/classes/runtime_request.Request.html#result)
to get the operation. Use
[`Operation.wait()`](https://nebius.github.io/js-sdk/classes/runtime_operation.Operation.html#wait)
to wait for completion. Failed operations reject with `OperationError`.
Inspect `error.operation` or the original operation for its status and details.
Malformed operation envelopes reject with `OperationValidationError`, which retains the raw operation.

### Track operation progress

Some operations report progress.
[`Operation.progressTracker()`](https://nebius.github.io/js-sdk/classes/runtime_operation.Operation.html#progresstracker)
returns `undefined` when the service does not report progress.

```ts
while (!operation.done()) {
  await operation.update();
  const tracker = operation.progressTracker();
  const parts = [`Waiting for operation ${operation.id()}:`];

  if (tracker) {
    const work = tracker.workFraction();
    if (work !== undefined) parts.push(`${Math.round(work * 100)}%`);

    const description = tracker.description();
    if (description) parts.push(description);

    const eta = tracker.estimatedFinishedAt();
    if (eta) parts.push(`ETA ${eta.toISOString()}`);
  }

  process.stdout.write(`${parts.join(' ')}\r`);
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

process.stdout.write('\n');
await operation.wait(); // Reject if the completed operation failed.
```

### Get the operation service

Use
[`BucketService.getOperationService()`](https://nebius.github.io/js-sdk/classes/api_nebius_storage_v1.BucketService.html#getoperationservice)
on a generated service client. Do not create a standalone operation service
client for another service address.

```ts
import { ListOperationsRequest } from '@nebius/js-sdk/api/nebius/common/v1/index';

const operationService = buckets.getOperationService();
const request = ListOperationsRequest.create({ resourceId: '...' });
const response = await operationService.list(request);
```

### Iterate list pages

Services with paginated `list` calls provide `filter()`:

```ts
import { ListBucketsRequest } from '@nebius/js-sdk/api/nebius/storage/v1/index';

for await (const bucket of buckets.filter(ListBucketsRequest.create({ parentId: 'project-id' }))) {
  console.log(bucket.metadata?.id);
}
```

Iteration stops when the page token is empty, or when the caller exits the loop.
Services that return operations also provide `listOperations()` for their operation service address.

## Parent IDs

The SDK can fill an empty parent ID from
[`SDKOptions.parentId`](https://nebius.github.io/js-sdk/interfaces/sdk.SDKOptions.html#parentid)
or the CLI configuration.

It fills these request fields:

- `parentId` for `list`, `listAggregated`, and `getByName`.
- `metadata.parentId` for other methods except `update`.

An explicit request value always takes priority. Defaults must match the annotated NID type.
Set `tenantId` for tenant parents. Set `noParentId: true` to disable both defaults.

## Request metadata

The
[`Request`](https://nebius.github.io/js-sdk/classes/runtime_request.Request.html)
object is promise-like. It also exposes response metadata, status, request ID,
and trace ID.

```ts
import { GetBucketRequest } from '@nebius/js-sdk/api/nebius/storage/v1/index';

const request = buckets.get(GetBucketRequest.create({ id: 'bucket-id' }));
const bucket = await request;
const status = await request.status;

console.log({ bucket, status });

// Missing headers resolve to an empty string after the final attempt.
void request.requestId.then((requestId) => console.log({ requestId }));
void request.traceId.then((traceId) => console.log({ traceId }));
```

[`Request.requestId`](https://nebius.github.io/js-sdk/classes/runtime_request.Request.html#requestid)
and
[`Request.traceId`](https://nebius.github.io/js-sdk/classes/runtime_request.Request.html#traceid)
resolve with an empty string when the final attempt has no corresponding header.
Use `Request.result` to wait for request completion.

### Authorization options

Pass authorization hints in the gRPC call options:

```ts
import { Metadata } from '@grpc/grpc-js';
import { UpdateBucketRequest } from '@nebius/js-sdk/api/nebius/storage/v1/index';

const callOptions = {
  authorizationOptions: {
    renewRequired: true,
    renewSynchronous: true,
    renewRequestTimeoutMs: 900,
  },
};

await sdk.whoami(undefined, callOptions);
const updateRequest = UpdateBucketRequest.create({/* Set the fields to update. */});
const operation = await buckets.update(updateRequest, new Metadata(), callOptions);
await operation.wait();
```

Concurrent callers share one renewal. Only the caller that starts a synchronous
renewal can set its `renewRequestTimeoutMs`. Background refreshes use the
configured refresh budget. Call `await sdk.close()` to stop the refresh timers.

See
[`AuthorizationOptions`](https://nebius.github.io/js-sdk/interfaces/runtime_authorization_provider.AuthorizationOptions.html)
for all fields.

## Update and reset masks

The SDK derives an `x-resetmask` header for generated update methods. Use
[`ensureResetMaskInMetadata()`](https://nebius.github.io/js-sdk/functions/runtime_resetmask.ensureResetMaskInMetadata.html)
when you must set the header explicitly:

```ts
import { UpdateBucketRequest } from '@nebius/js-sdk/api/nebius/storage/v1/index';
import { ensureResetMaskInMetadata } from '@nebius/js-sdk/runtime/resetmask';

const request = UpdateBucketRequest.create({
  metadata: bucket.metadata,
  spec: {/* Set the fields to update or reset. */},
});
const metadata = ensureResetMaskInMetadata(request);
const operation = await buckets.update(request, metadata).result;
await operation.wait();
```

Read the service documentation before you reset list or map fields.
Set `resetMask` or `selectMask` in call options to provide an explicit mask.
`runtime/mask_metadata` also provides `withResetMask()` and `withSelectMask()`.
Explicit masks compose with existing mask header values. Supplying `resetMask` skips automatic discovery.

When you parse extended mask text, write each group after its common prefix.
For example, use `a.(x,y),b.(x,y)` for the same paths as `(a,b).(x,y)`.
The parser limits group expansion and rejects paths with 1,000 or more segments.

`runtime/protobuf_mask` provides descriptor-based known-field masks, modified reset masks, selection, patching, and path traversal.
These helpers use protobuf field names and return message copies for transformations.
Use `{ includeImmutables: true }` to include immutable fields in reset-mask conversion.

## Canonical protobuf JSON

`runtime/protos/proto_json` provides additive canonical protobuf JSON through `toProtoJSON()` and `fromProtoJSON()`.
Supply the generated `protoRegistry` to expand registered `Any` payloads. Standard protobuf wrapper payloads are also supported. Registered extensions use bracketed full names, such as `[nebius.nid]`, and retain explicitly set default values.
Canonical parsing validates field names, oneofs, scalar types, and numeric ranges. Use `{ ignoreUnknownFields: true }` as the fourth `fromProtoJSON()` argument to skip unknown fields and enum names.
Existing generated `toJSON()` output remains unchanged.

```ts
import { GetBucketRequest } from '@nebius/js-sdk/api/nebius/storage/v1/index';
import { protoRegistry } from '@nebius/js-sdk/api/protobuf';
import { fromProtoJSON, toProtoJSON } from '@nebius/js-sdk/runtime/protos/proto_json';

const request = GetBucketRequest.create({ id: 'bucket-id' });
const json = toProtoJSON(GetBucketRequest, request, protoRegistry);
const restored = fromProtoJSON(GetBucketRequest, json, protoRegistry);
```

## Timeouts and retries

Set SDK-wide defaults with `SDKOptions.requestOptions`. Per-call options override these defaults.
Call construction can throw synchronously for invalid options, serialization failures, or
an unavailable client. Use `try`/`catch` around both the call and `await request.result`.
A failed credential refresh rejects with an `AggregateError` containing both the refresh error and the original authorization error.
Successful credential recovery starts a fresh request timeout window. The overall deadline still caps all authentication and request cycles.

A unary call has these limits:

- `deadline` limits authorization, the request, and all retries. Use a `Date`
  or an absolute epoch time in milliseconds. The earlier caller deadline or
  `AuthTimeout` ends the logical call.
- `AuthTimeout` limits the logical call, including all authorization and
  request cycles. The default is 15 minutes.
- [`RetryOptions.RequestTimeout`](https://nebius.github.io/js-sdk/interfaces/runtime_request.RetryOptions.html#requesttimeout)
  limits the request and its retries after authorization. The default is 60
  seconds.
- [`RetryOptions.PerRetryTimeout`](https://nebius.github.io/js-sdk/interfaces/runtime_request.RetryOptions.html#perretrytimeout)
  limits one attempt. The default is 20 seconds.
- [`RetryOptions.RetryCount`](https://nebius.github.io/js-sdk/interfaces/runtime_request.RetryOptions.html#retrycount)
  sets the maximum number of retries after the first attempt. The default is 2, for 3 total attempts.

The SDK retries transient transport errors within the request deadline.
Explicit service retry hints take priority. Each unary request has one stable idempotency key.
Rejected renewable credentials can trigger one retry with a changed token.
An explicit authorization header prevents automatic authorization.

```ts
import { Metadata } from '@grpc/grpc-js';
import { GetBucketRequest } from '@nebius/js-sdk/api/nebius/storage/v1/index';

const metadata = new Metadata();
const options = {
  deadline: new Date(Date.now() + 30_000),
  RequestTimeout: 10_000,
  PerRetryTimeout: 5_000,
  RetryCount: 2,
};

const request = GetBucketRequest.create({ id: 'bucket-id' });
const bucket = await buckets.get(request, metadata, options);
```

## API reference

TypeDoc writes the API reference to `docs`. Run:

```bash
npm run docs
```

The reference includes generated service, message, and enum documentation. It
also includes runtime classes, interfaces, methods, properties, functions,
variables, and type aliases.

## Contribute

See the [contributing guidelines](CONTRIBUTING.md).

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.

Copyright (c) 2025 Nebius B.V.
