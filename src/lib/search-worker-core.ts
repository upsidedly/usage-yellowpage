import type {
  ApiKind,
  ApiSearchResult,
  ResultTypeFilter,
  SearchResultItem,
  TaskContextFilters,
  TaskSearchResult,
  WorkerSearchRequest,
} from "./catalog";
import { isTaskLikeQuery } from "./task-search";

type ApiSearch = (
  query: string,
  libraries: string[],
  kinds: ApiKind[],
) => ApiSearchResult[];

type TaskSearch = (
  query: string,
  libraries: string[],
  filters: TaskContextFilters,
) => TaskSearchResult[];

export type SearchProviders = {
  searchApis: ApiSearch;
  searchTasks?: TaskSearch;
  reportTaskError?: (error: unknown) => void;
};

export function mergeSearchResults(
  query: string,
  resultType: ResultTypeFilter,
  apiResults: ApiSearchResult[],
  taskResults: TaskSearchResult[],
): SearchResultItem[] {
  if (resultType === "api") return apiResults;
  if (resultType === "task") return taskResults;
  return isTaskLikeQuery(query)
    ? [...taskResults, ...apiResults]
    : [...apiResults, ...taskResults];
}

export function resultsForSearchRequest(
  message: WorkerSearchRequest,
  providers: SearchProviders,
): SearchResultItem[] {
  const apiResults = message.resultType === "task"
    ? []
    : providers.searchApis(message.query, message.libraries, message.kinds);
  let taskResults: TaskSearchResult[] = [];
  if (message.resultType !== "api" && providers.searchTasks) {
    try {
      taskResults = providers.searchTasks(
        message.query,
        message.libraries,
        message.taskFilters,
      );
    } catch (error) {
      providers.reportTaskError?.(error);
    }
  }

  return mergeSearchResults(
    message.query,
    message.resultType,
    apiResults,
    taskResults,
  );
}

export class SearchRequestGate {
  private latestReceivedSearchId = 0;
  private lastCommittedSearchId = 0;

  reset() {
    this.latestReceivedSearchId = 0;
    this.lastCommittedSearchId = 0;
  }

  receive(requestId: number) {
    this.latestReceivedSearchId = Math.max(
      this.latestReceivedSearchId,
      requestId,
    );
  }

  isCurrent(requestId: number): boolean {
    return requestId === this.latestReceivedSearchId;
  }

  commit(requestId: number): boolean {
    if (!this.isCurrent(requestId)) return false;
    this.lastCommittedSearchId = requestId;
    return true;
  }

  canLoadMore(searchId: number): boolean {
    return searchId === this.lastCommittedSearchId;
  }
}

export async function recoverWithFallback<T>(
  attempt: () => Promise<T>,
  fallback: T,
  report: (error: unknown) => void,
): Promise<T> {
  try {
    return await attempt();
  } catch (error) {
    report(error);
    return fallback;
  }
}
