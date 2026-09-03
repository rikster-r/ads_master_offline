import { useMemo, useState } from 'react';
import { isOrganizationActive } from '@/lib/organizations';
import { useOrganizations } from './useOrganizations';

// Separate from useOrganizations (which stays unfiltered — it backs pickers
// and lookups elsewhere that need every organization regardless of
// cooperation status) so the Organizations tab can default to active-only,
// mirroring useHousesList's relationship to useHouses.
export function useOrganizationsList() {
  const { organizations, error, isLoading, mutate } = useOrganizations();
  const [showAll, setShowAll] = useState(false);

  const filteredOrganizations = useMemo(() => {
    const all = organizations ?? [];
    return showAll ? all : all.filter((o) => isOrganizationActive(o.end_cooperation));
  }, [organizations, showAll]);

  return {
    organizations: filteredOrganizations,
    total: filteredOrganizations.length,
    showAll,
    setShowAll,
    error,
    isLoading,
    mutate,
  };
}
