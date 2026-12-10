import { createClient, type User } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const isConfigured = Boolean(url && key);
export const supabase = isConfigured
  ? createClient(url!, key!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      realtime: { params: { eventsPerSecond: 10 } },
    })
  : null;

let pendingSignIn: Promise<User> | null = null;
export function ensureUser(): Promise<User> {
  if (!supabase)
    return Promise.reject(
      new Error("The city connection is not configured yet."),
    );
  if (pendingSignIn) return pendingSignIn;
  const client = supabase;
  pendingSignIn = (async () => {
    const {
      data: { session },
    } = await client.auth.getSession();
    if (session?.user) return session.user;
    const { data, error } = await client.auth.signInAnonymously();
    if (error)
      throw new Error(
        "We couldn’t save your visitor pass. Please try again in a moment.",
      );
    if (!data.user) throw new Error("We couldn’t create your visitor pass.");
    return data.user;
  })().finally(() => {
    pendingSignIn = null;
  });
  return pendingSignIn;
}
