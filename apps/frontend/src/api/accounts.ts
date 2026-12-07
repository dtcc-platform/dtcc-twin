import type { CreateUserBody, SetUserStatusBody, UpdateUserBody, User, UserListQuery, UserPage } from "@repo/contracts";
import { keepPreviousData, mutationOptions, queryOptions } from "@tanstack/react-query";
import { api } from "./client/api-client.ts";
import { authQueries } from "./auth.ts";
import { keyQueries } from "./keys.ts";

const all = ["accounts"] as const;

export const accountQueries = {
  all,
  list: (query: Partial<UserListQuery> = {}) =>
    queryOptions({
      queryKey: [...all, "list", query],
      queryFn: async ({ signal }) => (await api.get<UserPage>("/admin/users", { params: query, signal })).data,
      placeholderData: keepPreviousData,
    }),
  detail: (id: string) =>
    queryOptions({
      queryKey: [...all, "detail", id],
      queryFn: async ({ signal }) => (await api.get<User>(`/admin/users/${id}`, { signal })).data,
    }),
};

export const accountMutations = {
  /** The logged-in user's own name and email. */
  updateMe: () =>
    mutationOptions({
      mutationFn: async (body: UpdateUserBody) => (await api.patch<User>("/users/me", body)).data,
      onSuccess: (user, _body, _onMutateResult, { client }) => {
        client.setQueryData(authQueries.me().queryKey, user);
        return client.invalidateQueries({ queryKey: all });
      },
    }),
  create: () =>
    mutationOptions({
      mutationFn: async (body: CreateUserBody) => (await api.post<User>("/admin/users", body)).data,
      onSuccess: (_user, _body, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  update: () =>
    mutationOptions({
      mutationFn: async ({ id, body }: { id: string; body: UpdateUserBody }) =>
        (await api.patch<User>(`/admin/users/${id}`, body)).data,
      onSuccess: (_user, _variables, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  setStatus: () =>
    mutationOptions({
      mutationFn: async ({ id, ...body }: { id: string } & SetUserStatusBody) =>
        (await api.put<User>(`/admin/users/${id}/status`, body)).data,
      // Disabling also revokes the user's keys.
      onSuccess: (_user, _variables, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: all }),
          client.invalidateQueries({ queryKey: keyQueries.all }),
        ]),
    }),
  delete: () =>
    mutationOptions({
      mutationFn: async (id: string) => {
        await api.delete(`/admin/users/${id}`);
      },
      // The user's settings and items go with them.
      onSuccess: (_data, _id, _onMutateResult, { client }) => client.invalidateQueries(),
    }),
};
