// Deno entry point for study-ai (Supabase Edge Functions). The logic lives in handler.ts.
//
// Deploy:  npx supabase functions deploy study-ai
//          (keeps JWT verification on: only signed-in users reach it)
// Secrets: ANTHROPIC_API_KEY (server only: never in the app or an EXPO_PUBLIC_ variable), and
//          optionally STUDY_AI_MODEL, STUDY_AI_EFFORT, STUDY_AI_DAILY_LIMIT, STUDY_AI_MAX_CHARS,
//          STUDY_AI_MAX_PAGES, STUDY_AI_ALLOWED_ORIGINS; see supabase/functions/.env.example and
//          supabase/README.md → Library and AI study help. SUPABASE_URL, SUPABASE_ANON_KEY and
//          SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import Anthropic from 'npm:@anthropic-ai/sdk@1.12.0';
import { getDocumentProxy } from 'npm:unpdf@2.2.1';

import { getUser, rpcClient } from '../_shared/db.ts';
import { consoleLog } from '../_shared/log.ts';

import type { Claude } from './claude.ts';
import { handleStudy, libraryFiles } from './handler.ts';

const env = (name: string) => Deno.env.get(name);
const url = env('SUPABASE_URL') ?? '';
const anonKey = env('SUPABASE_ANON_KEY') ?? '';
const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY') ?? env('SUPABASE_SECRET_KEY') ?? '';
const rpc = rpcClient({ url, apiKey: serviceKey });
const log = consoleLog('study-ai');

const apiKey = env('ANTHROPIC_API_KEY');
// One retry for rate limits, overload and dropped connections. Two 60 s tries plus the download and
// extraction stay inside Supabase's 150 s limit for answering a request; past it the student gets a 504
// and the day's generation is spent without a result.
const anthropic = apiKey ? new Anthropic({ apiKey, maxRetries: 1, timeout: 60_000 }) : null;
const claude: Claude | null = anthropic && {
  send: (request) => anthropic.messages.create(request),
  describe: (e) => (e instanceof Anthropic.APIError ? { status: typeof e.status === 'number' ? e.status : null } : null),
};

Deno.serve((req) =>
  handleStudy(req, {
    env,
    rpc,
    getUser: (token) => getUser({ url, anonKey, token }),
    download: libraryFiles({ url, key: serviceKey }),
    // Errors only: pdf.js warnings about odd files would fill the logs.
    openPdf: (data) => getDocumentProxy(data, { verbosity: 0 }),
    claude,
    log,
  }),
);
