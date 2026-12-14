# Frontend conventions

## Rules

### React

- Every Effect must be justified under [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect). Derive values during render and react to events in their handlers
- Server data lives in TanStack Query only. Never copy it into `useState` or a store. Only do it for valid exceptions (use it as default state in an edit form).
- The text of an answer that is still streaming is the one server data held outside the cache: one hook keeps it as state, built from the stream's events by a pure function, and never writes it into the query cache. When following the stream ends, by its last event or by a refusal, the hook invalidates the query that holds the stored record; the text is shown only until that record holds the answer. See `src/features/chats/use-turn-stream.ts`.
- Component state first. A Zustand store only when several components share client state, created per instance and handed down through context rather than as a global singleton, with its actions grouped under `actions`. Components select from it through its one hook, `use<Name>Store((state) => …)`; no per-field hooks. See `src/features/counter/`.

### API

- Every file directly in `src/api/` is a backend module, named after it; the client they build on lives in `src/api/client/`.
- A module file exports `<resource>Queries` and `<resource>Mutations`, such as `itemQueries` and `itemMutations` in `items.ts`: factories of `queryOptions` and `mutationOptions`, typed with contract types, passing `signal` on to axios.
- Query keys start from the module's `all` key: `[...all, "list", query]`, `[...all, "detail", id]`. A mutation invalidates `{ queryKey: all }`. Data that never changes, such as a job's artifact, goes under a key of its own beside `all`, so those invalidations don't refetch it.
- A module with an event stream route also exports `<resource>Streams`, such as `chatStreams` in `chats.ts`: functions that follow a stream to its last event with `followEventStream` from `src/api/client/`, which reads it through the axios client, checks every event against its contract schema and connects again when the connection is lost. Never `EventSource`: it cannot renew an expired login.
- Components use the factories as they are, `useQuery(itemQueries.list(…))`, and pass per-call callbacks to `mutate`.
- When the outcome must outlive the component, such as a form that can close before its request answers, use `mutateAsync(…).then(onSuccess, onError)` instead: `mutate`'s per-call callbacks don't run once the component has unmounted.

### Routing

- `/` is the map. Every other page sits in `PageLayout` from `src/components/layout/`, which leads back to the map.
- Pages that need a login go under `src/routes/_authenticated/`. There are no login pages: a logged-out visitor lands on `/?auth=login`, where the login dialog opens, and returns to the page after logging in.
- Redirect in `beforeLoad`, never by rendering `<Navigate>`. A page for one role checks `context.user.role` there.
- Admin pages go under `src/routes/_authenticated/admin/`; `admin.tsx` checks the role for all of them.
- State that should survive a reload or the back button (page, filters) goes in the URL through `validateSearch`.
- The router's `defaultNotFoundComponent` and `defaultErrorComponent` in `main.tsx` cover every route; a route with something better to say sets its own `notFoundComponent` or `errorComponent`.

### Forms

- `react-hook-form` with `zodResolver(<contract request schema>)`, so the form validates exactly what the API will.
- Submit through a mutation, and hand failures to `showSubmitError`: validation issues land under their fields, anything else under the form.

### Code

- A feature's folders follow what you see on screen. Its root holds its top component, if it has one, and the state and logic its parts share; each part you can see gets a folder named after it, holding its component and everything shown inside it or used only by it, nested the same way.
- Code used by several features goes outside them: components in `src/components/common/`, hooks in `src/hooks/`, the rest in `src/lib/`.
- Import through `@/` from outside the current feature folder; relative imports only for files next to each other.
- Style with Tailwind utilities; merge a `className` prop with `cn()` from `@/lib/utils`.

## Recipes

### Add a page

1. Create `src/routes/<path>.tsx`, or `src/routes/_authenticated/<path>.tsx` if it needs a login, and render it in `PageLayout`. The Vite plugin regenerates `routeTree.gen.ts` on the next dev start or build; commit it.
2. Declare search params with `validateSearch`.

### Call a new endpoint

1. Add a query or mutation factory to `src/api/<module>.ts`, creating the file after `src/api/items.ts` for a new module.
2. Key it under the module's `all` key; make its mutation invalidate `all`.
3. Use it in a component with `useQuery` or `useMutation`.

### Add a server-paginated table

1. At module scope: `const features = tableFeatures({ rowPaginationFeature })`, `const columnHelper = createColumnHelper<typeof features, Row>()` and the columns built with it. `DataTable` accepts only a table with exactly that feature.
2. In the page: `useState<PaginationState>` for the page, the list query from its `pageSize` and `pageIndex`, and `useTable` with `features`, `state: { pagination }`, `onPaginationChange` and `manualPagination: true`.
3. Render `<DataTable table={table} query={query} />`. `src/routes/_authenticated/admin/users.tsx` shows the whole pattern.

### Add a form

1. `useForm({ resolver: zodResolver(<contract body schema>), defaultValues })`.
2. On submit, `mutation.mutate(values, { onError: (error) => showSubmitError(form.setError, error) })`.
3. Render fields with `TextField`. `src/features/auth/login-form.tsx` shows the whole pattern.
