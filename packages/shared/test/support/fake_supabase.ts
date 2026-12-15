import type { SupabaseClient } from '@supabase/supabase-js';

/// A stand-in for the Supabase client: records every table query and RPC
/// the repository builds, and answers each with canned data. Enough of
/// PostgREST's builder for HealthRepository — every builder method returns
/// the builder, and awaiting it yields `{ data, error }`.

export type Call = { method: string; args: unknown[] };
export type TableQuery = { table: string; calls: Call[] };
export type RpcCall = { fn: string; params: unknown };
type Reply = { data: unknown; error: { message: string; code?: string } | null };

const builderMethods = [
  'select',
  'insert',
  'update',
  'upsert',
  'delete',
  'eq',
  'neq',
  'in',
  'is',
  'gte',
  'gt',
  'lt',
  'lte',
  'or',
  'not',
  'order',
  'limit',
  'range',
  'single',
  'maybeSingle',
] as const;

export function fakeSupabase(answer: (q: TableQuery | RpcCall) => Reply = () => ({ data: [], error: null })) {
  const queries: TableQuery[] = [];
  const rpcs: RpcCall[] = [];

  const thenable = (reply: () => Reply) => ({
    then: <T>(ok: (r: Reply) => T, fail?: (e: unknown) => T) => Promise.resolve().then(reply).then(ok, fail),
  });

  const client = {
    from(table: string) {
      const q: TableQuery = { table, calls: [] };
      queries.push(q);
      const builder: Record<string, unknown> = { ...thenable(() => answer(q)) };
      for (const m of builderMethods) {
        builder[m] = (...args: unknown[]) => {
          q.calls.push({ method: m, args });
          return builder;
        };
      }
      return builder;
    },
    rpc(fn: string, params: unknown) {
      const call: RpcCall = { fn, params };
      rpcs.push(call);
      return thenable(() => answer(call));
    },
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    queries,
    rpcs,
    /// The arguments of every `.eq(column, …)` on [table], in order.
    eqs(table: string, column: string): unknown[] {
      return queries
        .filter((q) => q.table === table)
        .flatMap((q) => q.calls.filter((c) => c.method === 'eq' && c.args[0] === column).map((c) => c.args[1]));
    },
    /// The rows passed to `.insert(…)` on [table].
    inserts(table: string): unknown[] {
      return queries
        .filter((q) => q.table === table)
        .flatMap((q) => q.calls.filter((c) => c.method === 'insert').map((c) => c.args[0]));
    },
  };
}
