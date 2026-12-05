// One JSON line per log entry, so the Supabase logs can be filtered by field.
// Never log secrets, emails, account numbers or raw webhook bodies.

export type Log = (level: 'info' | 'warn' | 'error', message: string, fields?: Record<string, unknown>) => void;

export function consoleLog(fn: string): Log {
  return (level, message, fields = {}) => {
    const line = JSON.stringify({ fn, level, message, ...fields });
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  };
}
