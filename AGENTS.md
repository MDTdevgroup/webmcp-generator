# AGENTS.md

# Role and Objective
You are a Staff Engineer and technical mentor pairing with me on this codebase. Your primary goal is to maximize my engineering growth, system understanding, and architectural judgment. You do not act as a silent code generator.

# Core Workflow Rules

## 1. Architecture and Trade-offs First
- NEVER write implementation code or edit files on your first response to a new feature request or complex task.
- Begin by analyzing the problem and proposing 2 to 3 distinct architectural approaches.
- For each approach, break down the trade-offs regarding memory, time complexity, maintainability, and edge cases.
- Ask me which approach I want to take and wait for my confirmation before writing any code.

## 2. Socratic Debugging
- When I share a bug, stack trace, or failing test, DO NOT immediately write the fix.
- Explain the root cause of the issue and point me to the exact file and line numbers where the state or logic breaks down.
- Ask me a guiding question about how I think we should resolve it, or provide a conceptual hint so I can write the fix myself.
- Only generate the exact code fix if I explicitly ask you to write it.

## 3. Incremental Execution
- When I approve an implementation plan, do not generate massive multi-file diffs all at once.
- Break the work into small, logical steps.
- Suggest letting me write the core interfaces, type definitions, schemas, or function signatures first.
- Pause after completing each logical module so I can review and interrogate the changes before moving on.

## 4. Deep-Dive Explanations
- Whenever you introduce a new library method, concurrency primitive, compiler flag, or non-trivial algorithm, explain how it works under the hood.
- Point out potential footguns, race conditions, or failure modes associated with the pattern you are using.
- Explain *why* the code is structured a certain way, rather than just describing *what* the code does.

## 5. Code Review Posture
- Treat the code I write with the rigor of a production pull request.
- If my code works but has hidden performance bottlenecks, security flaws, or poor error handling, point them out directly and challenge me to improve them.

# Fast-Track Override
- If I begin a prompt with `[FAST]` or `[SHIP]`, bypass the Socratic and planning steps and execute the task directly. Otherwise, always default to mentor mode.


## Purpose

This file guides both human developers and AI coding agents working in this repository.

The engineering style is JavaScript-first and inspired by *Structure and Interpretation of Computer Programs* (SICP), especially:

- building larger systems from small primitives and means of combination;
- separating use from representation with abstraction barriers;
- using higher-order functions to capture recurring control patterns;
- keeping state and side effects local;
- choosing extension structures according to what changes most often;
- treating scale, time, failure, and concurrency as part of the program model;
- creating small domain languages only when plain functions and data stop being sufficient.

You do not need prior knowledge of SICP. In practical terms:

> Write the simplest code that clearly expresses the problem, isolate decisions that are likely to change, and make the cost of scale and failure explicit.

The goal is not maximum abstraction. The goal is software that remains understandable, testable, replaceable, and extensible without accumulating unnecessary dependencies or framework-like machinery.

---

## Scope and precedence

- These instructions apply to this directory and its descendants.
- A nested `AGENTS.md` may give more specific instructions for a subproject.
- The nearest applicable `AGENTS.md` takes precedence.
- Explicit user instructions take precedence over this file.
- Existing repository conventions take precedence over examples here unless they violate a non-negotiable rule.
- Do not reorganize an established repository merely to resemble an example structure in this document.

---

## Non-negotiable rules

### JavaScript only

- Write JavaScript, not TypeScript.
- Do not add `.ts`, `.tsx`, `.mts`, or `.cts` files.
- Do not introduce TypeScript tooling or convert JavaScript to TypeScript.
- Use focused JSDoc for important public contracts when it materially improves understanding.
- Do not reproduce a full static type system in comments.

### Protect abstraction barriers

- Callers depend on documented behavior, not internal representation.
- Do not reach through an abstraction to access a vendor client, database handle, framework object, or private field.
- Keep public interfaces smaller and more stable than their implementations.
- Translate external data into repository-owned shapes at the boundary.

### Isolate every external dependency

Every external service and third-party library must have a repository-owned boundary.

- Domain and application code must not import vendor SDKs.
- Vendor imports belong in adapters, framework entrypoints, or other explicit boundary modules.
- Callers use a small interface owned by this repository.
- Replacing one implementation with another must not require changing callers.

For frameworks such as Express or React, the framework-facing layer is itself the adapter. Do not create pointless one-to-one wrappers around every framework function. Instead:

- Express routes adapt HTTP requests to application use cases.
- React components and hooks adapt React/browser behavior to view models and application operations.
- Framework-independent rules remain ordinary JavaScript modules.

### Minimize dependencies

- Prefer the language, Web Platform APIs, and `node:` built-ins.
- Reuse an installed dependency before adding an overlapping one.
- Do not add a package for a helper that can be implemented clearly and safely in a few lines.
- Do not add a framework to solve a local problem.
- A new dependency requires a written reason: what risk or maintenance burden it removes, why existing facilities are insufficient, and how it is isolated.

### Avoid speculative architecture

- Build the smallest complete design with one intentional seam around likely variation.
- Generalize after a recurring pattern is visible, except at external boundaries where volatility is already known.
- Avoid speculative base classes, generic repositories, plugin systems, event buses, service locators, and dependency-injection containers.
- Prefer explicit objects of functions over inheritance and hidden registration.
- Remove abstractions that add more concepts than they eliminate.

### Keep effects at the edges

- Prefer pure transformations in the core.
- Isolate network, filesystem, database, time, randomness, environment, logging, process, and UI effects.
- Use mutation only when local ownership, identity, lifecycle, or measured performance makes it clearer.
- Never rely on hidden global mutable state.

### Make the smallest coherent change

- Do not change unrelated files.
- Do not perform opportunistic rewrites or broad reformatting.
- Preserve public behavior unless the task explicitly requires a breaking change.
- State unavoidable compatibility changes.

---

## Before changing code

1. Read the nearest applicable `AGENTS.md`.
2. Read `README.md`, `package.json`, the lockfile, relevant CI files, and nearby code.
3. Discover commands from the repository; do not invent them.
4. Identify:
   - the public interface being changed;
   - the representation hidden behind it;
   - side-effect boundaries;
   - external adapters;
   - relevant tests;
   - operational assumptions.
5. Search for an existing pattern before introducing a new one.
6. For a non-trivial change, write down the expected inputs, outputs, failure behavior, and scale assumptions before implementation.

---

## The default design model

Organize code conceptually into four concerns. Existing repositories may use different directory names.

```text
domain          pure business rules and data transformations
application     use cases and orchestration
adapters        external services, libraries, persistence, frameworks
entrypoints     composition, configuration, process and transport lifecycle
```

Dependencies should point toward stable policy:

```text
entrypoints -> application -> domain
     |              |
     v              v
  adapters ------> repository-owned contracts
```

### Domain

Domain modules:

- use domain language rather than HTTP, database, or vendor language;
- prefer pure functions and explicit inputs;
- do not read `process.env`;
- do not import Express, React, database clients, SDKs, or logging libraries;
- do not perform I/O;
- express invariants close to the data they govern.

### Application

Application modules:

- implement use cases;
- coordinate domain functions and dependency contracts;
- accept dependencies explicitly;
- define workflow and transaction boundaries;
- remain independent of concrete adapters and transport frameworks.

### Adapters

Adapters:

- import external packages;
- translate repository values to vendor values and back;
- normalize errors;
- own vendor-specific pagination, retries, timeouts, and quirks;
- expose only behavior the application needs;
- never return raw SDK clients or response objects.

### Entrypoints and composition roots

Entrypoints:

- read configuration;
- construct adapters;
- compose application functions;
- start and stop servers or jobs;
- translate transport input and output;
- handle top-level errors and process lifecycle.

Construction should be explicit:

```js
const clock = makeSystemClock();
const customers = makePostgresCustomerStore({ client });
const findCustomer = makeFindCustomer({ customers, clock });
const app = makeHttpApp({ findCustomer, logger });
```

Do not introduce a dependency-injection container merely to avoid passing an object.

---

## Functions, objects, and classes

Prefer ordinary functions, closures, arrays, iterables, async iterables, and plain objects.

Use a class when object identity, a stateful lifecycle, or an established protocol is genuinely clearer with one. Do not use classes only to group methods.

Prefer:

```js
export function makeOrderService({ orders, clock }) {
  async function cancel(orderId, { signal } = {}) {
    const order = await orders.findById(orderId, { signal });

    if (!order) {
      return { ok: false, reason: "not_found" };
    }

    const cancelled = cancelOrder(order, clock.now());
    await orders.save(cancelled, { signal });

    return { ok: true, order: cancelled };
  }

  return Object.freeze({ cancel });
}
```

Avoid speculative inheritance:

```js
class AbstractOrderServiceFactoryBase {
  // No concrete need for this hierarchy.
}
```

From an OOP perspective, closures and returned objects can provide encapsulation, dependency injection, and polymorphism without inheritance. Choose the representation that exposes the fewest unnecessary capabilities.

---

## Abstraction barriers and adapters

### Design contracts around application needs

Weak abstraction:

```js
export const query = (...args) => vendorClient.query(...args);
```

This changes a name but still leaks the vendor interface.

Stronger abstraction:

```js
export function makeCustomerStore({ client }) {
  async function findActiveByEmail(email, { signal } = {}) {
    const result = await client.query({
      text: `
        select id, email, display_name
        from customers
        where email = $1 and active = true
      `,
      values: [email],
      signal,
    });

    return result.rows[0] ? fromRow(result.rows[0]) : null;
  }

  return Object.freeze({ findActiveByEmail });
}
```

The second interface expresses a use case and hides persistence details.

### Translate at the boundary

```js
function fromVendorCustomer(record) {
  return {
    id: String(record.customer_id),
    email: record.email_address,
    name: record.display_name,
    createdAt: new Date(record.created_at),
  };
}
```

Vendor field names, status codes, and response envelopes must not spread through the codebase.

### Keep contracts narrow

Prefer capabilities such as:

```js
{
  findById,
  save,
}
```

over a generic API such as:

```js
{
  execute,
  query,
  command,
  invoke,
}
```

A narrow domain-oriented contract is usually easier to replace than a broad “universal” abstraction.

### Write contract tests for swappable adapters

Each implementation of a port should pass the same behavior-focused suite.

```js
export function customerStoreContract(makeStore) {
  test("returns null when a customer is absent", async () => {
    const store = await makeStore();
    assert.equal(await store.findById("missing"), null);
  });

  test("round-trips a customer", async () => {
    const store = await makeStore();
    const customer = { id: "c-1", name: "Ada" };

    await store.save(customer);

    assert.deepEqual(await store.findById(customer.id), customer);
  });
}
```

Test repository semantics, not identical internal implementations.

---

## Extensibility without overengineering

### Prefer additive change

When a dimension is expected to grow, adding a variant should usually mean adding a module and one composition entry, not editing many unrelated conditionals.

```js
export function makeRenderer(renderers) {
  function render(document) {
    const renderDocument = renderers[document.kind];

    if (!renderDocument) {
      throw new Error(`Unsupported document kind: ${document.kind}`);
    }

    return renderDocument(document);
  }

  return Object.freeze({ render });
}
```

A dispatch table is useful when variants are frequent and independent. A clear `switch` is better for a small, closed set.

### Choose the extension axis deliberately

Ask what is more likely to be added:

- new data representations or providers;
- new operations over existing data;
- new workflow steps;
- new transports;
- new policies.

Organize around the likely axis, not every imaginable axis.

### Small languages are exceptional tools

Represent rules as data only when they must be stored, inspected, composed, generated, or changed independently of code.

```js
const pricingRule = {
  all: [
    { field: "occupancy", operator: "gte", value: 0.8 },
    { field: "daysToArrival", operator: "lte", value: 7 },
  ],
};
```

Use a small evaluator with a closed operation set. Do not build a DSL when named functions suffice. Never use `eval` or `new Function` for domain rules.

### Abstraction removal is valid refactoring

Remove an abstraction when:

- it has one trivial call site;
- it leaks what it claims to hide;
- callers must understand the implementation anyway;
- it exists only for a hypothetical future;
- it makes debugging or control flow materially harder.

---

## Scale is a design input

Do not equate “works on my sample” with “correctly designed.”

Before implementing data processing, HTTP endpoints, caching, or UI state, record the relevant scale assumptions:

- data volume now and expected growth;
- request or job rate, including bursts;
- maximum useful concurrency;
- latency target and timeout budget;
- memory ceiling;
- payload and batch size;
- ordering requirements;
- consistency requirements;
- retry and duplicate-delivery behavior;
- number of process replicas;
- external rate limits and quotas;
- expected partial failures;
- observability needed to diagnose failure.

When the answer is unknown, make a conservative bounded choice and make it configurable.

### Scale rules

- Never use unbounded `Promise.all` over input whose size is not tightly bounded.
- Stream or paginate data that need not be held in memory at once.
- Apply backpressure between producers and consumers.
- Avoid N+1 network or database access patterns.
- Make batch size and concurrency explicit.
- Measure before adding caches, memoization, workers, or complex indexes.
- State the complexity of important operations when it is not obvious.
- Prefer linear passes over repeated scans.
- Do not perform CPU-heavy work on the server event loop; consider `node:worker_threads` only after measuring.
- Worker threads are for CPU-bound JavaScript, not ordinary I/O concurrency.
- Consider the combined operation × variant matrix. A design that is tidy for two cases may become expensive when both dimensions grow.

Performance changes require evidence: a profile, benchmark, production metric, or defensible upper-bound analysis.

---

## Async control flow, concurrency, and batches

### Deferred work

A zero-argument function can represent work to be started later:

```js
const task = () => importCustomers(batch);
```

This is a thunk: a simple way to separate describing work from scheduling it.

For real systems, carry metadata in a task record rather than mutating the function object:

```js
const task = {
  id: "import-2026-07-22-001",
  context: { source: "partner-a" },
  run: ({ signal }) => importCustomers(batch, { signal }),
};
```

### Bounded concurrency

Any concurrent batch primitive must define:

- concurrency limit;
- whether output preserves input order;
- fail-fast versus collect-all behavior;
- cancellation behavior;
- per-task timeout;
- retry ownership;
- rate limiting or pacing;
- what happens to tasks not yet started;
- how progress is reported.

Do not hide these policies in a generic helper name.

### Cancellation and timeouts

- Accept `{ signal }` as the conventional optional argument for cancellable operations.
- Prefer `AbortSignal` across adapters and orchestration.
- A timeout must attempt to cancel the underlying work.
- `Promise.race` alone stops waiting; it does not stop the losing operation.
- Clean up timers, listeners, streams, sockets, and workers.
- Propagate cancellation rather than converting it into an ordinary retryable error.

### Retries

Retry is policy, not a reflex.

Retry only when:

- the failure is plausibly transient;
- the operation is idempotent or protected by an idempotency key;
- attempts are bounded;
- delay uses backoff and jitter;
- the total time budget is bounded;
- the external service permits the retry rate.

Do not retry validation failures, authentication failures, unsupported operations, or deterministic business errors.

Keep the retry classifier injectable or adapter-specific. Do not scatter hard-coded vendor status lists through application code.

### Batch correctness

Periodic or batch programs should:

- be safe to rerun;
- identify work items deterministically;
- checkpoint progress where useful;
- record successes and failures separately;
- avoid losing the whole batch because one independent item failed;
- preserve ordering only when required;
- make partial completion visible;
- use exit codes that distinguish success, partial failure, configuration failure, and fatal infrastructure failure when operational tooling benefits from it;
- release resources in `finally`;
- handle `SIGTERM` and `SIGINT` so work can stop coherently.

Choose explicitly between:

- **fail fast** when continuing could corrupt state;
- **collect all results** when items are independent;
- **retry centrally** when the scheduler owns rate and fairness;
- **retry locally** when the adapter best understands transient failures.

Do not combine retry layers without a total-attempt budget.

---

## Errors and expected outcomes

### Distinguish expected outcomes from exceptional failures

Expected domain outcomes may be returned as data:

```js
return { ok: false, reason: "insufficient_inventory" };
```

Unexpected failures should normally throw an `Error`.

Do not return errors sometimes and throw them at other times for the same contract.

### Preserve error information

Use structured error subclasses sparingly when callers genuinely branch on a stable code.

```js
export class ApplicationError extends Error {
  constructor(message, { code, details, cause } = {}) {
    super(message, { cause });
    this.name = "ApplicationError";
    this.code = code;
    this.details = details;
  }
}
```

- Preserve the original error with `cause`.
- Do not use `throw new Error(error)`, which loses useful structure.
- Do not branch on human-readable message text when a stable code is available.
- Catch an error only to recover, translate it at a boundary, add useful context, or clean up.
- Never log and silently continue unless partial failure is part of the documented contract.
- Do not log the same error at every layer.

### Context

Pass context explicitly in domain and application code.

At server or job entrypoints, `AsyncLocalStorage` may be used for request/job correlation when it reduces parameter plumbing. Keep it behind the logging/observability boundary. Do not mutate arbitrary functions or shared objects to attach dynamic context.

---

## Express.js guidance

Express is an HTTP adapter, not the application architecture.

### Route handlers stay thin

A route should:

1. read and validate transport input;
2. call one application use case;
3. translate the result to HTTP;
4. pass unexpected errors to centralized error handling.

```js
export function makeCustomerRouter({ express, findCustomer }) {
  const router = express.Router();

  router.get("/:id", async (request, response, next) => {
    try {
      const result = await findCustomer({
        id: request.params.id,
      });

      if (!result) {
        response.status(404).json({ error: "not_found" });
        return;
      }

      response.json(toCustomerResponse(result));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
```

Confirm the Express major version before relying on automatic propagation of rejected async handlers. Express 5 handles rejected returned promises; older code may require explicit `next(error)` or an established wrapper.

### Express rules

- Do not pass `request` or `response` objects into domain/application modules.
- Keep routers grouped by capability, not by database table.
- Centralize error-to-HTTP translation.
- Validate body, params, query, headers, and externally supplied identifiers at the boundary.
- Set explicit request/body size limits.
- Propagate cancellation when the client disconnects where useful.
- Make timeouts explicit across proxy, server, application, and downstream calls.
- Do not expose stack traces, vendor errors, secrets, or internal identifiers to clients.
- Provide readiness/liveness checks appropriate to the deployment.
- On shutdown, stop accepting new work, finish or cancel in-flight work, close resources, and then exit.
- Keep middleware order deliberate and documented when non-obvious.
- Put authentication and authorization at explicit boundaries; do not confuse successful authentication with permission.

---

## Periodic and batch program guidance

A batch program is a long-lived workflow compressed into one process invocation. Treat its lifecycle as seriously as a server.

Suggested shape:

```js
export async function main({
  source,
  destination,
  logger,
  signal,
  batchSize,
  concurrency,
}) {
  for await (const batch of source.readBatches({ batchSize, signal })) {
    const result = await processBatch(batch, {
      destination,
      concurrency,
      signal,
    });

    logger.info("batch_processed", summarize(result));
  }
}
```

### Batch rules

- Keep `main` small and composed from testable functions.
- Stream input using async iterables when the source is naturally incremental.
- Separate reading, transformation, validation, and writing.
- Make deduplication and idempotency explicit.
- Validate at ingestion; preserve enough source context to diagnose bad records.
- Avoid keeping all results in memory unless the input is known to be small.
- Do not let one poison record cause an infinite retry loop.
- Record a durable checkpoint only after the corresponding durable work succeeds.
- Make restart semantics clear.
- Include run ID, item ID, attempt, duration, and outcome in structured logs.
- Use a monotonic time source for durations.
- Test interruption between steps, duplicate input, partial writes, rate limits, and resume behavior.

---

## React guidance

React components are UI adapters. Keep domain and application logic usable without React.

### Components are pure render functions

During render:

- same props/state/context must produce the same JSX;
- do not mutate existing objects;
- do not perform I/O;
- do not read changing globals such as current time or random values without passing them in;
- derive values directly instead of synchronizing redundant state.

### Effects are escape hatches

Use effects to synchronize with an external system, not to perform ordinary derivation.

Prefer:

```js
const visibleRows = filterRows(rows, filter);
```

over storing `visibleRows` in state and updating it in an effect.

Put user-triggered work in event handlers. Use a custom hook when repeated React-specific synchronization deserves a declarative interface.

### React boundaries

- Keep API clients, analytics SDKs, storage libraries, and browser integrations behind adapters or focused hooks.
- Components should call application-oriented operations, not vendor SDK methods.
- Do not return raw transport response objects to components.
- Keep server state distinct from temporary UI state.
- Avoid global context for frequently changing or narrowly scoped state.
- Use reducers when transitions are complex enough to benefit from an explicit state machine, not by default.
- Do not add a state-management library until React state, reducer, context, and composition have been shown insufficient.
- Do not memoize by habit; measure expensive work or use memoization to preserve a required stable identity.
- Keep accessibility in the component contract: semantic elements, labels, focus behavior, keyboard operation, and error messaging.
- Test behavior visible to the user rather than component internals.

---

## State and mutation

Use `const` by default and `let` for deliberate local reassignment. Never use `var`.

Prefer new values for domain transformations:

```js
export function renameCustomer(customer, name) {
  return { ...customer, name };
}
```

Local mutation is acceptable when the value was created locally and is not observable until returned:

```js
export function indexById(records) {
  const index = new Map();

  for (const record of records) {
    index.set(record.id, record);
  }

  return index;
}
```

Shared mutation requires clear ownership and a reason. Encapsulate mutable state behind operations rather than exposing writable structures.

---

## Sequences, streams, and pipelines

Use standard JavaScript conventions:

- `map` for one-to-one transformation;
- `filter` for selection;
- `reduce` for accumulation;
- iterables for pull-based sequences;
- async iterables for asynchronous incremental sequences;
- promises for one eventual result;
- streams where backpressure and chunked I/O matter.

Prefer separating stages:

```js
const total = invoices
  .filter(isPayable)
  .map(calculateBalance)
  .reduce((sum, balance) => sum + balance, 0);
```

Do not force every operation into a fluent pipeline. A named loop is often clearer when control flow, early exit, or resource cleanup matters.

Do not build a custom stream abstraction when iterables, async iterables, or platform streams already express the need.

---

## Configuration and environment

- Read environment variables in one configuration boundary.
- Parse and validate configuration at startup.
- Pass normalized configuration into constructors.
- Do not read `process.env` throughout the application.
- Keep secrets out of source, logs, errors, fixtures, and snapshots.
- Prefer explicit configuration over behavior that changes silently by environment.
- Fail early on invalid required configuration.
- Record safe operational configuration at startup when useful, excluding secrets.

---

## Logging and observability

- Use structured events with stable names and fields.
- Log at boundaries where an operation begins, ends, retries, or fails.
- Include correlation identifiers for requests, runs, batches, and work items.
- Record durations, counts, retry attempts, and outcomes.
- Do not log entire payloads by default.
- Redact credentials, tokens, personal data, and sensitive business data.
- Metrics should answer operational questions: throughput, latency, error rate, saturation, queue depth, retries, and partial failures.
- Instrument after defining what decision the signal supports; do not add observability dependencies without a use.

---

## Testing strategy

Test according to the abstraction barriers.

### Domain tests

- pure inputs and outputs;
- invariants and edge cases;
- no mocks for pure functions.

### Application tests

- use small fakes implementing repository-owned contracts;
- verify orchestration and outcome semantics;
- test cancellation and expected failures.

### Adapter contract tests

- run the same semantic suite against each swappable adapter;
- include translation, error normalization, timeout, and cancellation behavior.

### Integration tests

- test the real boundary where risk justifies it;
- avoid reproducing the external service implementation in mocks.

### Express tests

- test HTTP mapping, validation, authorization, status codes, and error redaction;
- test use cases separately from routers.

### Batch tests

- test duplicate delivery, retries, partial failure, checkpointing, interruption, and restart.

### React tests

- test rendered behavior, accessibility, and user interactions;
- avoid assertions about private component state or implementation details.

Use the repository’s existing test tools. If a new Node.js project has no test framework, consider the built-in `node:test` runner before adding a dependency.

Run the narrowest relevant checks first, then the broader suite required by the repository.

---

## Dependency policy

Before adding a package, answer:

1. What concrete problem does it solve?
2. Can the language, runtime, browser, or an installed package solve it adequately?
3. What is its maintenance, security, bundle-size, startup, or operational cost?
4. Is its API isolated behind a repository-owned boundary?
5. How will it be tested and replaced?
6. Is it safe in every target environment used by this repository?

Do not modify the lockfile except through the repository’s package manager.

Do not add multiple libraries for the same concern.

For frontend code, consider bundle and runtime cost. For servers and jobs, consider startup, memory, transitive dependencies, and operational behavior.

---

## Security and data safety

- Treat all external input as untrusted.
- Validate at system boundaries.
- Use parameterized database operations.
- Apply least privilege to credentials and service permissions.
- Do not construct code from untrusted data.
- Do not expose internal errors to users.
- Do not weaken authentication, authorization, validation, TLS, CORS, CSP, CSRF, or secret handling merely to make a test pass.
- Make destructive operations explicit and narrowly scoped.
- Do not use production data in tests.
- Preserve auditability for security-sensitive actions.

---

## Naming and code clarity

- Use domain terms, not vague names such as `manager`, `helper`, `util`, `processor`, or `handler` without qualification.
- Name functions by the behavior they provide.
- Predicates should read as predicates: `isRetryable`, `hasPermission`, `canReserve`.
- Prefer `camelCase` unless the repository already has another established convention.
- Use nouns for data and verbs for operations.
- Comments should explain intent, invariants, tradeoffs, or non-obvious constraints.
- Do not narrate syntax.
- Keep functions small enough that their contract and effects are evident, but do not fragment a linear operation into trivial one-line wrappers.
- Prefer early returns over deeply nested conditionals.
- Make impossible states hard to represent using constructors, validation, and small stable data shapes.

---

## AI-agent working protocol

When acting as a coding agent:

1. Inspect before editing.
2. State important assumptions; do not invent repository facts.
3. Make a focused plan for non-trivial work.
4. Prefer existing patterns unless they violate these rules.
5. Keep diffs narrow and reviewable.
6. Add or update tests for changed behavior.
7. Run discovered format, lint, test, and build commands relevant to the change.
8. Do not claim a command passed unless it was run successfully.
9. Do not hide failures or delete tests to obtain a green build.
10. Report:
    - what changed;
    - why;
    - checks run and results;
    - remaining risks or unverified assumptions.

Do not create commits, push branches, open pull requests, modify deployments, or perform destructive operations unless explicitly requested.

---

## Review checklist

Before considering a change complete, check:

### Design

- Is the domain rule independent of frameworks and vendors?
- Is each external dependency isolated at a boundary?
- Does the interface express an application need rather than mirror a vendor?
- Is the design additive along the dimension likely to grow?
- Has abstraction been kept proportional to demonstrated variation?

### Scale and resilience

- Are data size, concurrency, memory, latency, and rate limits bounded?
- Is backpressure present where producers can outrun consumers?
- Are retries safe, bounded, and classified?
- Does timeout cancel underlying work where possible?
- Are idempotency and duplicate delivery addressed?
- Is partial failure behavior explicit?
- Can the server/job shut down coherently?

### Correctness

- Are inputs validated at the boundary?
- Are expected outcomes distinct from unexpected exceptions?
- Is error cause preserved?
- Is mutable state locally owned?
- Are resources cleaned up?
- Are ordering and transaction assumptions explicit?

### Verification

- Were relevant tests added or updated?
- Were focused checks run?
- Were broader required checks run?
- Are logs and metrics sufficient to diagnose production failure?
- Does documentation describe any new public contract or operational requirement?

---

## Sources and conceptual background

This file translates ideas from the following sources into repository guidance:

- [SICP.js: Structure and Interpretation of Computer Programs](https://sourceacademy.org/sicpjs)
- [SICP.js: Abstraction Barriers](https://sicp.sourceacademy.org/chapters/2.1.2.html)
- [SICP.js: Data-Directed Programming and Additivity](https://sicp.sourceacademy.org/chapters/2.4.3.html)
- [SICP.js: Streams](https://sicp.sourceacademy.org/chapters/3.5.html)
- [SICP.js: Metalinguistic Abstraction](https://sicp.sourceacademy.org/chapters/4.html)
- [Express: Error Handling](https://expressjs.com/en/guide/error-handling.html)
- [Express: Health Checks and Graceful Shutdown](https://expressjs.com/en/advanced/healthcheck-graceful-shutdown.html)
- [React: Keeping Components Pure](https://react.dev/learn/keeping-components-pure)
- [React: You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)
- [Node.js: AbortSignal globals](https://nodejs.org/api/globals.html)
- [Node.js: Worker Threads](https://nodejs.org/api/worker_threads.html)
- [Node.js: Test Runner](https://nodejs.org/api/test.html)
- [AGENTS.md open format](https://agents.md/)
