import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest, type PagedResult } from "@/lib/api";
import { toQuery } from "@/lib/fellowship";

type QueryValue = string | number | boolean | null | undefined;

export interface ServerPageState<T> {
  page: PagedResult<T> | null;
  /** Extra data some endpoints send next to the page (e.g. assignment counts). */
  extra: unknown;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

/**
 * Loads one page of a server-side paged list. The request is re-sent whenever the query changes;
 * answers that arrive out of order are ignored.
 *
 * @param select picks the page out of the response data when the endpoint wraps it.
 */
export function useServerPage<T>(
  path: string | null,
  query: Record<string, QueryValue>,
  select?: (data: unknown) => { page: PagedResult<T> | null; extra?: unknown },
): ServerPageState<T> {
  const [page, setPage] = useState<PagedResult<T> | null>(null);
  const [extra, setExtra] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const key = JSON.stringify(query);
  const selectRef = useRef(select);
  selectRef.current = select;

  const refresh = useCallback(async () => {
    if (!path) return;
    const id = ++requestId.current;
    setLoading(true);
    const result = await apiRequest<unknown>("GET", `${path}${toQuery(JSON.parse(key))}`);
    if (id !== requestId.current) return;
    setLoading(false);
    if (!result.ok || !result.body) {
      setError(
        result.httpStatus === 401 || result.httpStatus === 403
          ? "You don't have access to this. Sign out and back in if your role was changed recently."
          : result.body?.message ?? "This list could not be loaded.",
      );
      return;
    }
    setError(null);
    const data = result.body.data;
    if (selectRef.current) {
      const picked = selectRef.current(data);
      setPage(picked.page);
      setExtra(picked.extra ?? null);
    } else {
      setPage(data as PagedResult<T>);
    }
  }, [path, key]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { page, extra, loading, error, refresh };
}
