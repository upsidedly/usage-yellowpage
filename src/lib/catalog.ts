export type ApiKind =
  | "function"
  | "class"
  | "method"
  | "property"
  | "module"
  | "constant"
  | "attribute"
  | "enum-member";

export type SearchScope = "core" | "all";

export type ResultTypeFilter = "all" | "api" | "task";

export type MatchReason =
  | "exact-name"
  | "qualified-name"
  | "name-prefix"
  | "name-substring"
  | "fuzzy-name"
  | "alias"
  | "parameter"
  | "summary"
  | "intent-alias"
  | "name";

export type TaskMatchReason = "task-title" | "task-synonym" | "task-summary";

export type TaskDevice = "cpu" | "cuda" | "mps";

export type TaskContextFilters = {
  inputs: string[];
  outputs: string[];
  devices: TaskDevice[];
};

export type LibraryInfo = {
  id: string;
  name: string;
  version: string;
  symbolCount: number;
  docsUrl: string;
  homepage: string;
  license: string;
};

export type CatalogManifest = {
  schemaVersion: number;
  pythonVersion: string;
  contentHash: string;
  symbolCount: number;
  primarySymbolCount: number;
  searchUrl: string;
  extendedSearchUrl: string;
  taskUrl: string;
  taskCount: number;
  detailShards: string[];
  libraries: LibraryInfo[];
  kinds: Record<ApiKind, number>;
  licensesUrl: string;
  snapshotDate: string;
  changesUrl: string;
  canonicalityVersion: number;
};

export type SearchRecord = {
  id: string;
  name: string;
  qualifiedName: string;
  library: string;
  kind: ApiKind;
  summary: string;
  deprecated: boolean;
  canonicality?: number;
  matchReason?: MatchReason;
};

export type ApiSearchResult = SearchRecord & {
  resultType: "api";
};

export type TaskVerification = {
  mode: "runtime";
  level: "offline-executed" | "loopback-executed";
  assertion: string;
  verifiedAt: string;
  packageVersions: Record<string, string>;
};

export type TaskRecord = {
  id: string;
  title: string;
  summary: string;
  category: string;
  synonyms: string[];
  libraries: string[];
  apiNames: string[];
  apiIds?: Record<string, string>;
  inputTypes: string[];
  outputTypes: string[];
  devices: TaskDevice[];
  imports: string;
  code: string;
  notes: string[];
  constraints: string[];
  provenance?: "project-curated";
  verification: TaskVerification;
};

export type TaskSearchResult = {
  resultType: "task";
  id: string;
  name: string;
  qualifiedName: string;
  summary: string;
  kind: "task";
  libraries: string[];
  inputTypes: string[];
  outputTypes: string[];
  devices: TaskDevice[];
  matchReason: TaskMatchReason;
};

export type SearchResultItem = ApiSearchResult | TaskSearchResult;

export type TaskSearchAsset = {
  schemaVersion: number;
  index: unknown;
  tasks: TaskRecord[];
};

export type CatalogChanges = {
  schemaVersion: number;
  status: "baseline" | "compared";
  currentSnapshot: string;
  previousSnapshot: string | null;
  packageChanges: Array<{
    library: string;
    from: string;
    to: string;
  }>;
  added: number;
  removed: number;
  changed: number;
};

export type DocumentationItem = {
  name: string;
  annotation: string;
  default: string;
  description: string;
};

export type DocumentationSection = {
  kind: string;
  title: string;
  body: string;
  items: DocumentationItem[];
};

export type ApiObject = SearchRecord & {
  aliases: string[];
  libraryName: string;
  version: string;
  parameterNames: string[];
  detailShard: number;
  signatures: string[];
  description: string;
  sections: DocumentationSection[];
  docsUrl: string;
  parentId: string | null;
  unavailable: string[];
};

export type WorkerInitializeRequest = {
  type: "initialize";
  requestId: number;
  searchUrl: string;
  extendedSearchUrl: string;
  taskUrl: string;
};

export type WorkerSearchRequest = {
  type: "search";
  requestId: number;
  query: string;
  libraries: string[];
  kinds: ApiKind[];
  scope: SearchScope;
  resultType: ResultTypeFilter;
  taskFilters: TaskContextFilters;
  limit: number;
};

export type WorkerLoadMoreRequest = {
  type: "loadMore";
  requestId: number;
  searchId: number;
  offset: number;
  limit: number;
};

export type WorkerStatusRequest = {
  type: "status";
  requestId: number;
};

export type WorkerRequest =
  | WorkerInitializeRequest
  | WorkerSearchRequest
  | WorkerLoadMoreRequest
  | WorkerStatusRequest;

export type WorkerReadyResponse = {
  type: "ready";
  requestId: number;
  symbolCount: number;
  taskCount: number;
  elapsedMs: number;
};

export type WorkerSearchResponse = {
  type: "results";
  requestId: number;
  searchId: number;
  query: string;
  total: number;
  items: SearchResultItem[];
  elapsedMs: number;
};

export type WorkerMoreResponse = {
  type: "more";
  requestId: number;
  searchId: number;
  total: number;
  items: SearchResultItem[];
  elapsedMs: number;
};

export type WorkerStatusResponse = {
  type: "status";
  requestId: number;
  ready: boolean;
  symbolCount: number;
  taskCount: number;
};

export type WorkerErrorResponse = {
  type: "error";
  requestId: number;
  operation: "initialize" | "search" | "loadMore";
  source: "core" | "extended" | "tasks" | "worker";
  recoverable: boolean;
  message: string;
};

export type WorkerResponse =
  | WorkerReadyResponse
  | WorkerSearchResponse
  | WorkerMoreResponse
  | WorkerStatusResponse
  | WorkerErrorResponse;
