import type { Language } from "./lessons";

export interface SavedExpression {
  id: string;
  language: Language;
  expression: string | null;
  meaning: string | null;
}

async function request(path: string, error: string) {
  const response = await fetch(path, {
    signal: AbortSignal.timeout(15000),
  }).catch(() => { throw new Error(error); });
  if (!response.ok) {
    throw new Error(response.status === 401 ? "Your session has expired. Please sign in again." : error);
  }
  return response;
}

export async function loadReview(): Promise<SavedExpression[]> {
  const response = await request("/api/review", "Unable to load your review list.");
  return (await response.json()).items;
}

export const reviewKey = (item: Pick<SavedExpression, "id" | "language">) =>
  `${item.language}:${item.id}`;
