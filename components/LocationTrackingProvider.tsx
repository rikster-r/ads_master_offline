import { activeExecutionStatuses } from '@/constants/requests';
import { useUser } from '@/context/currentUser';
import { useRequests } from '@/hooks/useRequests';
import { isUser } from '@/lib/roles';
import { locationTracker, WorkerState } from '@/services/locationTracker';
import * as Location from 'expo-location';
import { useEffect, useRef } from 'react';

function computeWorkerState(shiftActive: boolean, requests: Request[] | undefined): WorkerState {
  if (!shiftActive) return 'OFFLINE';
  const onActiveJob = requests?.some((r) => activeExecutionStatuses.includes(r.status)) ?? false;
  return onActiveJob ? 'ACTIVE' : 'IDLE';
}

// Mounted only for userRoles (служебный транспорт, исполнитель) — useRequests() and GPS run only here
function WorkerLocationTracker() {
  const { user, token, shiftActive } = useUser();
  const { requests } = useRequests();
  const userId = user!.id;

  // Mutable ref so GPS callback always reads latest values without restarting subscription
  const stateRef = useRef({ shiftActive, requests, token });
  useEffect(() => {
    stateRef.current = { shiftActive, requests, token };
  }, [shiftActive, requests, token]);

  useEffect(() => {
    let subscription: Location.LocationSubscription | null = null;

    (async () => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return;

      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 2000,
          distanceInterval: 5,
        },
        (loc) => {
          const { latitude: lat, longitude: long, speed } = loc.coords;
          const { shiftActive, requests, token } = stateRef.current;
          if (!token) return;
          const workerState = computeWorkerState(shiftActive, requests);
          locationTracker.onLocation(lat, long, speed, workerState, token, userId);
        },
      );
    })();

    return () => {
      subscription?.remove();
    };
  }, [userId]);

  return null;
}

export function LocationTrackingProvider({ children }: { children: React.ReactNode }) {
  const { user } = useUser();
  const shouldTrack = !!user && isUser(user);

  return (
    <>
      {shouldTrack && <WorkerLocationTracker />}
      {children}
    </>
  );
}
