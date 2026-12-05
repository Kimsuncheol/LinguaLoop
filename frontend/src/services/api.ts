export interface User {
  id: string;
  name: string;
}
export async function currentSession(): Promise<{ user: User | null; googleSignIn: boolean }> {
  const response = await fetch("/api/auth/me", {
    credentials: "same-origin",
    signal: AbortSignal.timeout(10000),
  }).catch(() => { throw new Error("Unable to load your session. Please try again."); });
  if (!response.ok && response.status !== 401)
    throw new Error("Unable to load your session. Please try again.");
  return {
    user: response.ok ? await response.json() : null,
    googleSignIn: response.headers.get("X-LinguaLoop-Google-Sign-In") === "available",
  };
}
export async function logout(): Promise<void> {
  const response = await fetch("/api/auth/logout", {
    signal: AbortSignal.timeout(10000),
    method: "POST",
    headers: { "X-Requested-With": "LinguaLoop" },
  }).catch(() => { throw new Error("Unable to sign out. Please try again."); });
  if (!response.ok) throw new Error("Unable to sign out. Please try again.");
}
