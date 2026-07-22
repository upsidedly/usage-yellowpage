export const RECENT_REFERENCES_KEY = "usage-yellowpage:recent:v1";
export const SAVED_REFERENCES_KEY = "usage-yellowpage:saved:v1";
export const MAX_LOCAL_REFERENCES = 20;

export type StoredReference = {
  resultType: "api" | "task";
  id: string;
  label: string;
  context: string;
  catalogHash: string;
  openedAt: string;
};

function isStoredReference(value: unknown): value is StoredReference {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<StoredReference>;
  return (
    (item.resultType === "api" || item.resultType === "task") &&
    typeof item.id === "string" &&
    item.id.length > 0 &&
    typeof item.label === "string" &&
    typeof item.context === "string" &&
    typeof item.catalogHash === "string" &&
    typeof item.openedAt === "string"
  );
}

export function parseStoredReferences(value: string | null): StoredReference[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isStoredReference).slice(0, MAX_LOCAL_REFERENCES);
  } catch {
    return [];
  }
}

export function readStoredReferences(
  storage: Pick<Storage, "getItem">,
  key: string,
): StoredReference[] {
  try {
    return parseStoredReferences(storage.getItem(key));
  } catch {
    return [];
  }
}

export function writeStoredReferences(
  storage: Pick<Storage, "setItem">,
  key: string,
  items: StoredReference[],
): boolean {
  try {
    storage.setItem(key, JSON.stringify(items.slice(0, MAX_LOCAL_REFERENCES)));
    return true;
  } catch {
    return false;
  }
}

export function upsertRecentReference(
  items: StoredReference[],
  item: StoredReference,
): StoredReference[] {
  return [item, ...items.filter((candidate) =>
    candidate.resultType !== item.resultType || candidate.id !== item.id,
  )].slice(0, MAX_LOCAL_REFERENCES);
}

export function toggleSavedReference(
  items: StoredReference[],
  item: StoredReference,
): StoredReference[] {
  const exists = items.some((candidate) =>
    candidate.resultType === item.resultType && candidate.id === item.id,
  );
  if (exists) {
    return items.filter((candidate) =>
      candidate.resultType !== item.resultType || candidate.id !== item.id,
    );
  }
  return [item, ...items].slice(0, MAX_LOCAL_REFERENCES);
}

export function containsReference(
  items: StoredReference[],
  resultType: StoredReference["resultType"],
  id: string,
): boolean {
  return items.some((item) => item.resultType === resultType && item.id === id);
}
