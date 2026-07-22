export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
export const SOURCE_URL = process.env.NEXT_PUBLIC_SOURCE_URL ?? "";

export function withBasePath(path: string): string {
  return `${BASE_PATH}${path}`;
}
