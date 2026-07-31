export type WorkerState = 'ACTIVE' | 'IDLE' | 'OFFLINE';

const THRESHOLDS = {
  ACTIVE: { minTime: 5_000, minDistance: 15 },
  IDLE: { minTime: 30_000, minDistance: 50 },
};
const COOLDOWN = 2_000;
const GPS_NOISE = 10;
const MAX_REALISTIC_SPEED = 50; // m/s (~180 km/h)

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

class LocationTracker {
  // Raw stream — updated on EVERY GPS callback (jump detection + speed fallback)
  private lastReceivedLocation: { lat: number; long: number } | null = null;
  private lastReceivedTime = 0;

  // Sent stream — updated only after a successful API send
  private lastSentLocation: { lat: number; long: number } | null = null;
  private lastSentTime = 0;

  onLocation(
    lat: number,
    long: number,
    rawSpeed: number | null,
    state: WorkerState,
    token: string,
    userId: number,
  ): void {
    const now = Date.now();

    const rawDist = this.lastReceivedLocation
      ? haversine(this.lastReceivedLocation.lat, this.lastReceivedLocation.long, lat, long)
      : 0;
    const rawDelta = Math.max(now - this.lastReceivedTime, 1);
    const computedSpeed = rawDist / (rawDelta / 1000);

    // Velocity-based GPS jump filter (uses raw stream for accurate delta)
    if (this.lastReceivedLocation && computedSpeed > MAX_REALISTIC_SPEED) {
      this.lastReceivedLocation = { lat, long };
      this.lastReceivedTime = now;
      return;
    }

    const effectiveSpeed =
      rawSpeed != null && rawSpeed >= 0 ? rawSpeed : computedSpeed;

    this.lastReceivedLocation = { lat, long };
    this.lastReceivedTime = now;

    if (!this.shouldSend(lat, long, effectiveSpeed, state, now)) return;

    const body = JSON.stringify({ user_id: userId, lat, long });
    fetch(`${process.env.EXPO_PUBLIC_API_URL}/company-transport/location`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body,
    })
      .then(() => {
        this.lastSentLocation = { lat, long };
        this.lastSentTime = now;
      })
      .catch(() => {
        // silent — next GPS tick will retry naturally
      });
  }

  private shouldSend(
    lat: number,
    long: number,
    speed: number,
    state: WorkerState,
    now: number,
  ): boolean {
    if (state === 'OFFLINE') return false;

    if (now - this.lastSentTime < COOLDOWN) return false;

    const thresholds = THRESHOLDS[state];
    const timeSinceLast = now - this.lastSentTime;

    if (this.lastSentLocation) {
      const dist = haversine(this.lastSentLocation.lat, this.lastSentLocation.long, lat, long);

      if (dist < GPS_NOISE) return false;

      if (lat === this.lastSentLocation.lat && long === this.lastSentLocation.long) return false;

      let effectiveMinTime = thresholds.minTime;
      if (speed > 10) effectiveMinTime *= 0.6;
      else if (speed < 1) effectiveMinTime *= 1.5;

      return timeSinceLast >= effectiveMinTime || dist >= thresholds.minDistance;
    }

    // First update — send immediately (if not OFFLINE and cooldown passed)
    return true;
  }
}

export const locationTracker = new LocationTracker();
