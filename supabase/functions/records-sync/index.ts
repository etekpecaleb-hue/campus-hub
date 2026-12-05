// Deno entry point for records-sync (Supabase Edge Functions). The logic lives in handler.ts.
//
// Deploy:  npx supabase functions deploy records-sync --no-verify-jwt
// Secrets: npx supabase secrets set RECORDS_SYNC_SECRET=… [RECORDS_API_URL=… RECORDS_API_TOKEN=…] [DEFAULT_CAMPUS=rsu]
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. See supabase/README.md.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { handleRecordsSync } from './handler.ts';

const env = (name: string) => Deno.env.get(name);
const key = env('SUPABASE_SERVICE_ROLE_KEY') ?? env('SUPABASE_SECRET_KEY');
const db = createClient(env('SUPABASE_URL') ?? '', key ?? '', { auth: { persistSession: false, autoRefreshToken: false } });

Deno.serve((req) =>
  handleRecordsSync(req, {
    env,
    fetch,
    rpc: async (fn, args) => {
      const { data, error } = await db.rpc(fn, args);
      return { data, error: error ? { message: error.message } : null };
    },
    readFile: async (bucket, path) => {
      const { data, error } = await db.storage.from(bucket).download(path);
      return error || !data ? null : await data.text();
    },
    newestFile: async (bucket, folder) => {
      const { data, error } = await db.storage.from(bucket).list(folder, { sortBy: { column: 'created_at', order: 'desc' }, limit: 20 });
      const name = error ? undefined : data?.find((f) => f.name.toLowerCase().endsWith('.csv'))?.name;
      return name ? `${folder}/${name}` : null;
    },
  }),
);
