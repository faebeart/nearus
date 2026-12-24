import { useCallback, useEffect, useRef, useState } from 'react';
import type { LocationPayload } from '../types';
import { haversineMeters } from '../lib/geo';

interface BatteryManager {
  level: number;
  charging: boolean;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManager>;
}

async function readBattery(): Promise<{ batteryLevel: number | null; isCharging: boolean | null }> {
  try {
    const nav = navigator as NavigatorWithBattery;
    if (typeof nav.getBattery !== 'function') {
      return { batteryLevel: null, isCharging: null };
    }
    const battery = await nav.getBattery();
    return {
      batteryLevel: Math.round(battery.level * 100),
      isCharging: Boolean(battery.charging),
    };
  } catch {
    return { batteryLevel: null, isCharging: null };
  }
}

export interface UseGeolocationOptions {
  enabled: boolean;
  onUpdate: (payload: LocationPayload) => void | Promise<void>;
  minIntervalMs?: number;
  minDistanceMeters?: number;
}

export interface UseGeolocationResult {
  position: LocationPayload | null;
  error: string | null;
  status: 'idle' | 'locating' | 'active' | 'denied' | 'error';
  requestNow: (forceSend?: boolean) => Promise<void>;
}

function mapGeoError(err: GeolocationPositionError): { status: 'denied' | 'error'; message: string } {
  if (err.code === err.PERMISSION_DENIED) {
    return {
      status: 'denied',
      message: 'Location permission is blocked. Enable location access in your browser settings.',
    };
  }
  if (err.code === err.POSITION_UNAVAILABLE) {
    return {
      status: 'error',
      message: 'GPS signal unavailable right now. Try moving near a window or outdoors.',
    };
  }
  return {
    status: 'error',
    message: 'Location lookup timed out. Tap refresh to try again.',
  };
}

export function useGeolocation({
  enabled,
  onUpdate,
  minIntervalMs = 10_000,
  minDistanceMeters = 15,
}: UseGeolocationOptions): UseGeolocationResult {
  const [position, setPosition] = useState<LocationPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<UseGeolocationResult['status']>('idle');

  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  const lastSentAtRef = useRef(0);
  const lastSentPosRef = useRef<{ lat: number; lng: number } | null>(null);

  const emitPosition = useCallback(
    async (pos: GeolocationPosition, forceSend = false) => {
      const { batteryLevel, isCharging } = await readBattery();
      const payload: LocationPayload = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
        heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
        speed: Number.isFinite(pos.coords.speed) ? pos.coords.speed : null,
        batteryLevel,
        isCharging,
      };

      setPosition(payload);
      setError(null);
      setStatus('active');

      const now = Date.now();
      const elapsed = now - lastSentAtRef.current;
      const moved = lastSentPosRef.current
        ? haversineMeters(
            lastSentPosRef.current.lat,
            lastSentPosRef.current.lng,
            payload.lat,
            payload.lng
          )
        : Infinity;

      if (forceSend || elapsed >= minIntervalMs || moved >= minDistanceMeters) {
        lastSentAtRef.current = now;
        lastSentPosRef.current = { lat: payload.lat, lng: payload.lng };
        await onUpdateRef.current(payload);
      }
    },
    [minDistanceMeters, minIntervalMs]
  );

  const requestNow = useCallback(
    async (forceSend = true) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setStatus('error');
        setError('This browser does not support GPS location.');
        return;
      }
      setStatus((prev) => (prev === 'active' ? 'active' : 'locating'));
      return new Promise<void>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            void emitPosition(pos, forceSend).finally(resolve);
          },
          (err) => {
            const mapped = mapGeoError(err);
            setStatus(mapped.status);
            setError(mapped.message);
            resolve();
          },
          { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 }
        );
      });
    },
    [emitPosition]
  );

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('error');
      setError('This browser does not support GPS location.');
      return;
    }

    setStatus('locating');
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        void emitPosition(pos, false);
      },
      (err) => {
        const mapped = mapGeoError(err);
        setStatus(mapped.status);
        setError(mapped.message);
      },
      {
        enableHighAccuracy: true,
        timeout: 20_000,
        maximumAge: 5_000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [enabled, emitPosition]);

  return { position, error, status, requestNow };
}
