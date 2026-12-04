export interface GeoPosition {
  lat: number;
  lng: number;
  accuracy: number;
}

export type GeoResult =
  { ok: true; position: GeoPosition } | { ok: false; reason: "denied" | "unavailable" };

/**
 * Ask the browser for the current location. This always shows the native
 * permission prompt, so the guest explicitly consents before anything is sent.
 */
export function getLocation(): Promise<GeoResult> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) {
      resolve({ ok: false, reason: "unavailable" });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          ok: true,
          position: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          },
        }),
      (err) =>
        resolve({
          ok: false,
          reason: err.code === err.PERMISSION_DENIED ? "denied" : "unavailable",
        }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}
