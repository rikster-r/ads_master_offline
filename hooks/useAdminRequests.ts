import { useMemo } from 'react';
import useSWRNative from '@nandorojo/swr-react-native';
import useSWRInfinite from 'swr/infinite';
import { useUser } from '@/context/currentUser';
import { fetcherWithToken } from '@/lib/fetcher';

const ITEMS_PER_PAGE = 10;

interface PaginatedRequests {
  data: Request[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
    from: number;
    to: number;
    path: string;
  };
}

export function useAdminRequests(status: string) {
  const { token } = useUser();

  const getKey = (
    pageIndex: number,
    previousPageData: PaginatedRequests | null,
  ) => {
    if (previousPageData && previousPageData.data.length === 0) return null;

    const page = pageIndex + 1;

    return token
      ? [
          `${process.env.EXPO_PUBLIC_API_URL}/requests?page=${page}&statuses[]=${status}`,
          token,
        ]
      : null;
  };

  const { data, error, size, setSize, isLoading, isValidating, mutate } =
    useSWRInfinite<PaginatedRequests>(
      getKey,
      ([url, token]) => fetcherWithToken(url, token),
      {
        revalidateFirstPage: false,
        revalidateAll: false,
      },
    );

  useSWRNative({ mutate });

  const requests = useMemo(() => {
    return data ? data.flatMap((page) => page.data) : [];
  }, [data]);

  const pagination = useMemo(() => {
    if (!data) {
      return {
        currentPage: 0,
        itemsPerPage: ITEMS_PER_PAGE,
        hasMore: false,
        total: 0,
      };
    }

    const lastPage = data[data.length - 1];
    const hasMore = lastPage
      ? lastPage.meta.current_page < lastPage.meta.last_page
      : false;

    return {
      currentPage: size,
      itemsPerPage: ITEMS_PER_PAGE,
      hasMore,
      total: data[0]?.meta.total ?? 0,
    };
  }, [data, size]);

  const fetchNextPage = () => {
    if (pagination.hasMore && !isValidating) {
      setSize(size + 1);
    }
  };

  const refresh = () => mutate();

  return {
    requests,
    pages: data ?? [],
    pagination,
    isLoading,
    isLoadingMore: isValidating && pagination.hasMore,
    error,
    fetchNextPage,
    refresh,
  };
}
