import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Crosshair,
  Globe,
  Layers,
  Maximize2,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
  UserPlus,
  X,
} from 'lucide-react';
import {
  QUICK_REPLY_OPTIONS,
  type CircleMember,
  type DraftPlace,
  type HomePlaceInput,
  type LocationPayload,
  type MapStyle,
  type Platform,
  type RouteMode,
  type RouteResult,
  type SavedPlace,
  type Session,
  type SupabaseConfig,
  type ToastMessage,
} from './types';
import { MapView } from './components/MapView';
import { Onboarding } from './components/Onboarding';
import { PeopleSheet } from './components/PeopleSheet';
import { PlacePickerSheet } from './components/PlacePickerSheet';
import { InviteModal } from './components/InviteModal';
import { SettingsModal } from './components/SettingsModal';
import { ToastStack } from './components/Toast';
import { useGeolocation } from './hooks/useGeolocation';
import { usePwaInstall } from './hooks/usePwaInstall';
import { fetchRoute, haversineMeters, reverseGeocode } from './lib/geo';
import { getInviteCodeFromUrl } from './lib/invite';
import {
  clearPushAuthInSw,
  getExistingPushSubscription,
  subscribeToWebPush,
  syncPushAuthToSw,
  unsubscribeFromWebPush,
  withTimeout,
} from './lib/push';
import {
  clearDemoData,
  createDemoSession,
  deleteDemoPlace,
  getDemoMembers,
  getDemoPlaces,
  stepDemoFriend,
  updateDemoSelfLocation,
  updateDemoSelfProfile,
  upsertDemoPlace,
} from './lib/demo';
import {
  loadActiveCircleId,
  loadMapStyle,
  loadSessions,
  removeStoredSession,
  saveActiveCircleId,
  saveMapStyle,
  saveRuntimeSupabaseConfig,
  upsertStoredSession,
} from './lib/storage';
import {
  invokeSendPush,
  resetSupabaseClient,
  resolveSupabaseConfig,
  rpcClearMyWave,
  rpcCreateCircle,
  rpcDeletePlace,
  rpcGetCircleMembers,
  rpcGetCirclePlaces,
  rpcJoinCircle,
  rpcLeaveCircle,
  rpcPingMember,
  rpcSavePushSubscription,
  rpcUpdateMyLocation,
  rpcUpdateMyProfile,
  rpcUpsertPlace,
  rpcWaveMember,
  subscribeToCircle,
  type CircleRealtimeHandle,
} from './lib/supabase';

const MAP_STYLE_OPTIONS: { value: MapStyle; label: string; Icon: typeof Monitor }[] = [
  { value: 'auto', label: 'Auto', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'satellite', label: 'Satellite', Icon: Globe },
];

export function App() {
  const [configState, setConfigState] = useState(() => resolveSupabaseConfig());
  const [sessions, setSessions] = useState<Session[]>(() => loadSessions());
  const [activeCircleId, setActiveCircleId] = useState<string | null>(() => {
    const list = loadSessions();
    const saved = loadActiveCircleId();
    return list.find((s) => s.circleId === saved)?.circleId ?? list[0]?.circleId ?? null;
  });
  const [showAddCircle, setShowAddCircle] = useState(() => {
    const list = loadSessions();
    const urlCode = getInviteCodeFromUrl();
    if (!urlCode) return false;
    return !list.some((s) => s.inviteCode?.toUpperCase() === urlCode);
  });
  const session = useMemo(
    () => sessions.find((s) => s.circleId === activeCircleId) ?? sessions[0] ?? null,
    [sessions, activeCircleId]
  );
  const [members, setMembers] = useState<CircleMember[]>(() => {
    const list = loadSessions();
    const saved = loadActiveCircleId();
    const active = list.find((s) => s.circleId === saved) ?? list[0] ?? null;
    return active?.mode === 'demo' ? getDemoMembers() : [];
  });
  const [places, setPlaces] = useState<SavedPlace[]>(() => {
    const list = loadSessions();
    const saved = loadActiveCircleId();
    const active = list.find((s) => s.circleId === saved) ?? list[0] ?? null;
    return active?.mode === 'demo' ? getDemoPlaces() : [];
  });
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [routeMode, setRouteMode] = useState<RouteMode>('air');
  const [routeFitKey, setRouteFitKey] = useState(0);
  const [activeRoute, setActiveRoute] = useState<RouteResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  const [mapStyle, setMapStyle] = useState<MapStyle>(() => loadMapStyle());
  const [fitRequestKey, setFitRequestKey] = useState(0);
  const [centerTarget, setCenterTarget] = useState<{
    lat: number;
    lng: number;
    key: number;
  } | null>(null);
  const [placesById, setPlacesById] = useState<Record<string, string>>({});
  const [showInvite, setShowInvite] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMapMenu, setShowMapMenu] = useState(false);
  const [showCircleMenu, setShowCircleMenu] = useState(false);
  const [placeDraft, setPlaceDraft] = useState<DraftPlace | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [quickReplyBanner, setQuickReplyBanner] = useState<{
    emoji: string;
    from: string;
  } | null>(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('quickreply=1')) {
      return { emoji: '👋', from: 'Dein Circle' };
    }
    return null;
  });
  const [refreshing, setRefreshing] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const realtimeRef = useRef<CircleRealtimeHandle | null>(null);
  const lastHandledPingRef = useRef<string | null>(null);
  const lastHandledWaveRef = useRef<string | null>(null);
  const pendingPingRefreshRef = useRef(
    typeof window !== 'undefined' && window.location.search.includes('ping=1')
  );
  const lastRouteRef = useRef<{
    mode: RouteMode;
    targetId: string;
    fromLat: number;
    fromLng: number;
    toLat: number;
    toLng: number;
    fetchedAt: number;
  } | null>(null);
  const mapMenuRef = useRef<HTMLDivElement | null>(null);
  const circleMenuRef = useRef<HTMLDivElement | null>(null);
  const pwa = usePwaInstall();

  const pushToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const selfMember = useMemo(() => members.find((m) => m.is_self), [members]);
  const selectedMember = useMemo(
    () => (selectedMemberId ? members.find((m) => m.id === selectedMemberId) ?? null : null),
    [members, selectedMemberId]
  );

  // Clean ?quickreply=1 / ?ping=1 from URL if opened via push notification
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      window.location.search.includes('quickreply=1') ||
      window.location.search.includes('ping=1')
    ) {
      const params = new URLSearchParams(window.location.search);
      params.delete('quickreply');
      params.delete('ping');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.origin}${window.location.pathname}${
        nextSearch ? `?${nextSearch}` : ''
      }`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  // Listen to SW message when user taps a push notification while app is open
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_QUICK_REPLY') {
        setQuickReplyBanner({
          emoji: event.data.payload?.emoji || '👋',
          from: event.data.payload?.from || 'Dein Circle',
        });
      } else if (event.data?.type === 'HANDLE_PING') {
        pendingPingRefreshRef.current = true;
        pushToast('Standort wird aktualisiert… 📍', 'info');
        void geo.requestNow(true).then(() => {
          pendingPingRefreshRef.current = false;
          pushToast('Aktueller Standort gesendet! ✓', 'success');
        });
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync push auth details into Service Worker for Android background Quick-Reply
  useEffect(() => {
    if (session?.mode === 'supabase' && configState.config) {
      void syncPushAuthToSw(configState.config, session.deviceToken);
      void getExistingPushSubscription().then((sub) => setPushEnabled(Boolean(sub)));
    } else {
      setPushEnabled(false);
    }
  }, [session?.mode, session?.deviceToken, configState.config]);

  // Tick every 15s to keep freshness & movement labels accurate
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const handleChangeRouteMode = useCallback((mode: RouteMode) => {
    setRouteMode(mode);
    if (mode !== 'air') {
      setRouteFitKey((k) => k + 1);
    }
  }, []);

  // Reset optional route when switching/deselecting friend
  useEffect(() => {
    setRouteMode('air');
    setActiveRoute(null);
    lastRouteRef.current = null;
  }, [selectedMemberId]);

  // Fetch and live-update OSRM route when Walk / Bike / Car is active
  useEffect(() => {
    if (
      routeMode === 'air' ||
      !selectedMember ||
      selectedMember.is_self ||
      !selectedMember.is_sharing ||
      !selfMember ||
      selfMember.lat === null ||
      selfMember.lng === null ||
      selectedMember.lat === null ||
      selectedMember.lng === null
    ) {
      setActiveRoute(null);
      setRouteLoading(false);
      lastRouteRef.current = null;
      return;
    }

    const fromLat = selfMember.lat;
    const fromLng = selfMember.lng;
    const toLat = selectedMember.lat;
    const toLng = selectedMember.lng;
    const targetId = selectedMember.id;
    const prev = lastRouteRef.current;
    const isInitial = !prev || prev.mode !== routeMode || prev.targetId !== targetId;

    if (!isInitial) {
      const selfMoved = haversineMeters(prev.fromLat, prev.fromLng, fromLat, fromLng);
      const friendMoved = haversineMeters(prev.toLat, prev.toLng, toLat, toLng);
      if (selfMoved < 12 && friendMoved < 12) {
        return;
      }
    }

    let cancelled = false;
    let timerId: number | undefined;

    const runFetch = () => {
      if (isInitial) {
        setRouteLoading(true);
      }
      void fetchRoute(routeMode, fromLat, fromLng, toLat, toLng)
        .then((res) => {
          if (cancelled) return;
          if (res) {
            lastRouteRef.current = {
              mode: routeMode,
              targetId,
              fromLat,
              fromLng,
              toLat,
              toLng,
              fetchedAt: Date.now(),
            };
            setActiveRoute(res);
          } else if (isInitial) {
            pushToast('Route konnte gerade nicht berechnet werden.', 'warning');
            setRouteMode('air');
          }
        })
        .finally(() => {
          if (!cancelled && isInitial) {
            setRouteLoading(false);
          }
        });
    };

    const elapsed = prev ? Date.now() - prev.fetchedAt : Infinity;
    const minIntervalMs = 4000;
    if (!isInitial && elapsed < minIntervalMs) {
      timerId = window.setTimeout(runFetch, minIntervalMs - elapsed);
    } else {
      runFetch();
    }

    return () => {
      cancelled = true;
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, [
    routeMode,
    selectedMember?.id,
    selectedMember?.is_self,
    selectedMember?.is_sharing,
    selectedMember?.lat,
    selectedMember?.lng,
    selfMember?.lat,
    selfMember?.lng,
    pushToast,
  ]);

  // Reverse-geocode members smoothly when coordinates change
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      for (const m of members) {
        if (m.lat === null || m.lng === null || (!m.is_self && !m.is_sharing)) continue;
        const label = await reverseGeocode(m.lat, m.lng);
        if (cancelled || !label) continue;
        setPlacesById((prev) => (prev[m.id] === label ? prev : { ...prev, [m.id]: label }));
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [members]);

  const handleSaveSupabaseConfig = useCallback(
    (cfg: SupabaseConfig) => {
      saveRuntimeSupabaseConfig(cfg);
      resetSupabaseClient();
      setConfigState(resolveSupabaseConfig());
      pushToast('Supabase connection saved', 'success');
    },
    [pushToast]
  );

  const fetchMembers = useCallback(async () => {
    if (!session) return;
    if (session.mode === 'demo') {
      const current = getDemoMembers();
      const self = current.find((m) => m.is_self);
      setMembers(stepDemoFriend(current, self?.lat ?? undefined, self?.lng ?? undefined));
      setPlaces(getDemoPlaces());
      return;
    }

    try {
      const next = await rpcGetCircleMembers(session.deviceToken);
      setMembers(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      if (/invalid or expired/i.test(msg)) {
        const { sessions: nextList, nextActive } = removeStoredSession(session.circleId);
        setSessions(nextList);
        setActiveCircleId(nextActive?.circleId ?? null);
        if (!nextActive) {
          void clearPushAuthInSw();
        }
        setMembers([]);
        setPlaces([]);
        pushToast('Your circle session expired. Please rejoin with the code.', 'warning');
      }
    }
  }, [session, pushToast]);

  const fetchPlaces = useCallback(async () => {
    if (!session) return;
    if (session.mode === 'demo') {
      setPlaces(getDemoPlaces());
      return;
    }
    try {
      const next = await rpcGetCirclePlaces(session.deviceToken);
      setPlaces(next);
    } catch {
      // Soft-fail if user hasn't re-run the updated schema.sql yet
    }
  }, [session]);

  const handleLocationUpdate = useCallback(
    async (payload: LocationPayload) => {
      if (!session) return;
      if (session.mode === 'demo') {
        const next = updateDemoSelfLocation(payload);
        setMembers(next);
        return;
      }

      try {
        await rpcUpdateMyLocation(session.deviceToken, payload);
        realtimeRef.current?.notifyRefresh();
        await fetchMembers();

        // Keep other joined Supabase circles fresh in the background
        for (const other of sessions) {
          if (other.mode === 'supabase' && other.circleId !== session.circleId) {
            void rpcUpdateMyLocation(other.deviceToken, payload).catch(() => {});
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to share location';
        pushToast(msg, 'error');
      }
    },
    [session, sessions, fetchMembers, pushToast]
  );

  const geo = useGeolocation({
    enabled: Boolean(session),
    onUpdate: handleLocationUpdate,
  });

  // React to opening the app directly from a Ping push notification (?ping=1)
  useEffect(() => {
    if (!session || !pendingPingRefreshRef.current) return;
    pendingPingRefreshRef.current = false;
    pushToast('Standort wird aktualisiert… 📍', 'info');
    void geo.requestNow(true).then(() => {
      pushToast('Aktueller Standort gesendet! ✓', 'success');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.circleId]);

  // React to incoming pings from a friend
  useEffect(() => {
    if (!selfMember?.ping_requested_at) return;
    if (lastHandledPingRef.current === selfMember.ping_requested_at) return;
    lastHandledPingRef.current = selfMember.ping_requested_at;
    const who = selfMember.ping_requested_by || 'Your friend';
    pushToast(`${who} pinged your location — refreshing GPS…`, 'info');
    void geo.requestNow(true);
  }, [selfMember?.ping_requested_at, selfMember?.ping_requested_by, pushToast, geo]);

  // React to incoming waves ("Anstupsen") with vibration + Quick-Reply banner
  useEffect(() => {
    if (!selfMember?.wave_at) return;
    if (lastHandledWaveRef.current === selfMember.wave_at) return;
    lastHandledWaveRef.current = selfMember.wave_at;
    setQuickReplyBanner({
      emoji: selfMember.wave_emoji || '👋',
      from: selfMember.wave_from || 'Dein Freund',
    });
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([80, 50, 120]);
    }
  }, [selfMember?.wave_at, selfMember?.wave_emoji, selfMember?.wave_from]);

  // Subscribe to Realtime updates + 15s fallback poll
  useEffect(() => {
    if (!session) return;

    void fetchMembers();
    void fetchPlaces();

    if (session.mode === 'demo') {
      const timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void fetchMembers();
        }
      }, 6000);
      return () => window.clearInterval(timer);
    }

    const handle = subscribeToCircle(session.circleId, () => {
      void fetchMembers();
      void fetchPlaces();
    });
    realtimeRef.current = handle;

    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchMembers();
      }
    }, 15_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchMembers();
        void fetchPlaces();
        void geo.requestNow(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      handle.unsubscribe();
      realtimeRef.current = null;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.circleId, session?.deviceToken, session?.mode]);

  const maybeSaveOnboardingHome = async (
    deviceToken: string,
    homePlace?: HomePlaceInput | null
  ) => {
    if (!homePlace) return;
    try {
      await rpcUpsertPlace(deviceToken, {
        name: 'Zuhause',
        emoji: '🏠',
        lat: homePlace.lat,
        lng: homePlace.lng,
        radiusM: 120,
        personal: true,
      });
    } catch {
      // Soft-fail if schema.sql hasn't been re-run yet
    }
  };

  const handleCreateCircle = async (params: {
    circleName: string;
    inviteCode: string;
    displayName: string;
    avatarEmoji: string;
    avatarColor: string;
    platform: Platform;
    homePlace?: HomePlaceInput | null;
  }) => {
    const res = await rpcCreateCircle(params);
    await maybeSaveOnboardingHome(res.device_token, params.homePlace);
    const nextSession: Session = {
      mode: 'supabase',
      circleId: res.circle_id,
      circleName: res.circle_name,
      inviteCode: params.inviteCode,
      memberId: res.member_id,
      deviceToken: res.device_token,
    };
    const nextSessions = upsertStoredSession(nextSession);
    setSessions(nextSessions);
    setActiveCircleId(nextSession.circleId);
    setShowAddCircle(false);
    setSelectedMemberId(null);
    setPlacesById({});
    setMembers([]);
    setPlaces([]);
    setFitRequestKey((k) => k + 1);
    setShowInvite(true);
    pushToast(`Created "${res.circle_name}"! Share the code with your friend.`, 'success');
  };

  const handleJoinCircle = async (params: {
    inviteCode: string;
    displayName: string;
    avatarEmoji: string;
    avatarColor: string;
    platform: Platform;
    homePlace?: HomePlaceInput | null;
  }) => {
    const res = await rpcJoinCircle(params);
    await maybeSaveOnboardingHome(res.device_token, params.homePlace);
    const nextSession: Session = {
      mode: 'supabase',
      circleId: res.circle_id,
      circleName: res.circle_name,
      inviteCode: params.inviteCode,
      memberId: res.member_id,
      deviceToken: res.device_token,
    };
    const nextSessions = upsertStoredSession(nextSession);
    setSessions(nextSessions);
    setActiveCircleId(nextSession.circleId);
    setShowAddCircle(false);
    setSelectedMemberId(null);
    setPlacesById({});
    setMembers([]);
    setPlaces([]);
    setFitRequestKey((k) => k + 1);
    if (window.location.search.includes('code=')) {
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState({}, '', cleanUrl);
    }
    pushToast(`Joined "${res.circle_name}"!`, 'success');
  };

  const handleStartDemo = (params: {
    displayName: string;
    avatarEmoji: string;
    avatarColor: string;
    platform: Platform;
    homePlace?: HomePlaceInput | null;
  }) => {
    const {
      session: demoSession,
      members: demoMembers,
      places: demoPlaces,
    } = createDemoSession(params);
    const nextSessions = upsertStoredSession(demoSession);
    setSessions(nextSessions);
    setActiveCircleId(demoSession.circleId);
    setShowAddCircle(false);
    setSelectedMemberId(null);
    setPlacesById({});
    setMembers(demoMembers);
    setPlaces(demoPlaces);
    setFitRequestKey((k) => k + 1);
    pushToast('Demo Mode active — showing a simulated friend nearby.', 'info');
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await geo.requestNow(true);
      await fetchMembers();
      await fetchPlaces();
    } finally {
      setRefreshing(false);
    }
  };

  const handleUpdateProfile = async (updates: {
    displayName?: string;
    avatarEmoji?: string;
    avatarColor?: string;
    isSharing?: boolean;
    statusNote?: string;
  }) => {
    if (!session) return;
    if (session.mode === 'demo') {
      setMembers(updateDemoSelfProfile(updates));
      return;
    }
    await rpcUpdateMyProfile(session.deviceToken, updates);
    realtimeRef.current?.notifyRefresh();
    await fetchMembers();
  };

  const handleSetQuickStatus = async (statusNote: string) => {
    await handleUpdateProfile({ statusNote });
    if (quickReplyBanner) {
      setQuickReplyBanner(null);
      if (session?.mode === 'supabase') {
        void rpcClearMyWave(session.deviceToken).catch(() => {});
      }
      pushToast(statusNote ? `Antwort gesendet: ${statusNote}` : 'Status gelöscht', 'success');
    }
  };

  const handleDismissWave = () => {
    setQuickReplyBanner(null);
    if (session?.mode === 'supabase') {
      void rpcClearMyWave(session.deviceToken).catch(() => {});
    }
  };

  const handlePingMember = async (member: CircleMember) => {
    if (!session) return;
    if (session.mode === 'demo') {
      await fetchMembers();
      pushToast(`Pinged ${member.display_name}! (simulated update)`, 'success');
      return;
    }
    try {
      await rpcPingMember(session.deviceToken, member.id);
      realtimeRef.current?.notifyRefresh();
      const pushRes = await invokeSendPush(session.deviceToken, member.id, 'ping');
      if (pushRes.sent) {
        pushToast(`Ping + Push an ${member.display_name} gesendet!`, 'success');
      } else if (member.has_push && pushRes.error) {
        pushToast(`Ping gesendet (Push-Fehler: ${pushRes.error})`, 'warning');
      } else {
        pushToast(`Ping sent to ${member.display_name}`, 'success');
      }
      // Follow-up polls so the sender sees the fresh GPS immediately after reply
      window.setTimeout(() => {
        if (document.visibilityState === 'visible') void fetchMembers();
      }, 4000);
      window.setTimeout(() => {
        if (document.visibilityState === 'visible') void fetchMembers();
      }, 10_000);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to ping member', 'error');
    }
  };

  const handleWaveMember = async (member: CircleMember, emoji: string) => {
    if (!session) return;
    if (session.mode === 'demo') {
      setQuickReplyBanner({ emoji, from: `${member.display_name} (Demo-Vorschau)` });
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([60, 40, 80]);
      }
      return;
    }
    try {
      await rpcWaveMember(session.deviceToken, member.id, emoji);
      realtimeRef.current?.notifyRefresh();
      const pushRes = await invokeSendPush(session.deviceToken, member.id, 'wave', emoji);
      if (pushRes.sent) {
        pushToast(`${emoji} an ${member.display_name} gesendet (inkl. Push)!`, 'success');
      } else if (member.has_push && pushRes.error) {
        pushToast(`${emoji} gesendet — Push-Fehler: ${pushRes.error}`, 'warning');
      } else {
        pushToast(`${emoji} an ${member.display_name} gesendet!`, 'success');
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Wave konnte nicht gesendet werden (bitte schema.sql in Supabase aktualisieren).',
        'error'
      );
    }
  };

  const handleStartPlacePicker = () => {
    const startLat = selfMember?.lat ?? 47.5596;
    const startLng = selfMember?.lng ?? 7.5886;
    setShowSettings(false);
    setSelectedMemberId(null);
    setPlaceDraft({
      name: 'Zuhause',
      emoji: '🏠',
      lat: startLat,
      lng: startLng,
      radiusM: 120,
      personal: true,
    });
    setCenterTarget({ lat: startLat, lng: startLng, key: Date.now() });
  };

  const handleSaveDraftPlace = async () => {
    if (!placeDraft) return;
    await handleSavePlace({
      name: placeDraft.name.trim(),
      emoji: placeDraft.emoji,
      lat: placeDraft.lat,
      lng: placeDraft.lng,
      radiusM: placeDraft.radiusM,
      personal: placeDraft.personal,
    });
    const savedLabel = `${placeDraft.emoji} ${placeDraft.name.trim()}`;
    setPlaceDraft(null);
    pushToast(`${savedLabel} gespeichert!`, 'success');
  };

  const handleSavePlace = async (params: {
    name: string;
    emoji: string;
    lat: number;
    lng: number;
    radiusM: number;
    personal: boolean;
  }) => {
    if (!session) return;
    if (session.mode === 'demo') {
      setPlaces(upsertDemoPlace(params));
      return;
    }
    await rpcUpsertPlace(session.deviceToken, params);
    realtimeRef.current?.notifyRefresh();
    await fetchPlaces();
  };

  const handleDeletePlace = async (placeId: string) => {
    if (!session) return;
    if (session.mode === 'demo') {
      setPlaces(deleteDemoPlace(placeId));
      pushToast('Ort gelöscht', 'info');
      return;
    }
    try {
      await rpcDeletePlace(session.deviceToken, placeId);
      realtimeRef.current?.notifyRefresh();
      await fetchPlaces();
      pushToast('Ort gelöscht', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Löschen fehlgeschlagen', 'error');
    }
  };

  const handleTogglePush = async (onStep?: (step: string) => void) => {
    if (!session || session.mode !== 'supabase') return;
    if (pushEnabled) {
      onStep?.('Push deaktivieren…');
      await unsubscribeFromWebPush();
      await withTimeout(
        rpcSavePushSubscription(session.deviceToken, null),
        10_000,
        'Supabase hat beim Entfernen nicht geantwortet (Timeout).'
      );
      for (const other of sessions) {
        if (other.mode === 'supabase' && other.circleId !== session.circleId) {
          void rpcSavePushSubscription(other.deviceToken, null).catch(() => {});
        }
      }
      setPushEnabled(false);
      pushToast('Push-Benachrichtigungen deaktiviert', 'info');
    } else {
      const sub = await subscribeToWebPush(onStep);
      onStep?.('5/5 In Supabase speichern…');
      const subJson = sub.toJSON();
      await withTimeout(
        rpcSavePushSubscription(session.deviceToken, subJson),
        10_000,
        'Push-Abo konnte nicht in Supabase gespeichert werden (bitte schema.sql prüfen).'
      );
      for (const other of sessions) {
        if (other.mode === 'supabase' && other.circleId !== session.circleId) {
          void rpcSavePushSubscription(other.deviceToken, subJson).catch(() => {});
        }
      }
      await syncPushAuthToSw(configState.config, session.deviceToken);
      setPushEnabled(true);
      pushToast('Push-Benachrichtigungen aktiviert!', 'success');
    }
  };

  const handleTestPush = async () => {
    if (!session || session.mode !== 'supabase') return;
    await syncPushAuthToSw(configState.config, session.deviceToken);
    const res = await invokeSendPush(session.deviceToken, session.memberId, 'test');
    if (!res.sent) {
      throw new Error(res.error || 'Server-Push konnte nicht gesendet werden.');
    }
    pushToast('Echter Server-Push gesendet! Schau oben in deine Mitteilungen.', 'success');
  };

  const handleSwitchCircle = (circleId: string) => {
    setShowCircleMenu(false);
    if (circleId === session?.circleId) return;
    const target = sessions.find((s) => s.circleId === circleId);
    if (!target) return;
    saveActiveCircleId(circleId);
    setActiveCircleId(circleId);
    setSelectedMemberId(null);
    setPlaceDraft(null);
    setRouteMode('air');
    setActiveRoute(null);
    setPlacesById({});
    setQuickReplyBanner(null);
    if (target.mode === 'demo') {
      setMembers(getDemoMembers());
      setPlaces(getDemoPlaces());
    } else {
      setMembers([]);
      setPlaces([]);
    }
    setFitRequestKey((k) => k + 1);
  };

  const handleLeaveCircle = async () => {
    if (!session) return;
    try {
      if (session.mode === 'supabase') {
        await rpcLeaveCircle(session.deviceToken);
        realtimeRef.current?.notifyRefresh();
      } else {
        clearDemoData();
      }
    } catch {
      // Clear local session regardless
    }
    const { sessions: nextSessions, nextActive } = removeStoredSession(session.circleId);
    setSessions(nextSessions);
    setActiveCircleId(nextActive?.circleId ?? null);
    if (!nextActive) {
      void clearPushAuthInSw();
      setMembers([]);
      setPlaces([]);
    } else if (nextActive.mode === 'demo') {
      setMembers(getDemoMembers());
      setPlaces(getDemoPlaces());
    } else {
      setMembers([]);
      setPlaces([]);
    }
    setSelectedMemberId(null);
    setPlacesById({});
    setQuickReplyBanner(null);
    setShowSettings(false);
    setShowInvite(false);
    setFitRequestKey((k) => k + 1);
    pushToast('Left the circle', 'info');
  };

  const handleCenterMember = (member: CircleMember) => {
    if (member.lat === null || member.lng === null) return;
    setCenterTarget({ lat: member.lat, lng: member.lng, key: Date.now() });
  };

  const handleLocateMe = () => {
    if (selfMember && selfMember.lat !== null && selfMember.lng !== null) {
      handleCenterMember(selfMember);
      setSelectedMemberId(selfMember.id);
    } else {
      void geo.requestNow(true);
    }
  };

  useEffect(() => {
    if (!showMapMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (mapMenuRef.current && !mapMenuRef.current.contains(e.target as Node)) {
        setShowMapMenu(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [showMapMenu]);

  useEffect(() => {
    if (!showCircleMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (circleMenuRef.current && !circleMenuRef.current.contains(e.target as Node)) {
        setShowCircleMenu(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [showCircleMenu]);

  const selectMapStyle = (style: MapStyle) => {
    setMapStyle(style);
    saveMapStyle(style);
    setShowMapMenu(false);
  };

  if (!session || showAddCircle) {
    return (
      <>
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <Onboarding
          supabaseConfigured={Boolean(configState.config)}
          configSource={configState.source}
          onCreateCircle={handleCreateCircle}
          onJoinCircle={handleJoinCircle}
          onStartDemo={handleStartDemo}
          onSaveSupabaseConfig={handleSaveSupabaseConfig}
          onCancel={sessions.length > 0 ? () => setShowAddCircle(false) : undefined}
        />
      </>
    );
  }

  const isGhost = selfMember ? !selfMember.is_sharing : false;
  const statusDotClass = isGhost ? 'ghost' : geo.error ? 'error' : '';
  const statusLabel = isGhost
    ? 'Ghost Mode · Hidden'
    : geo.status === 'locating'
      ? 'Finding GPS…'
      : geo.error
        ? 'Location blocked'
        : session.mode === 'demo'
          ? 'Demo · Live'
          : 'Live sharing';

  return (
    <div className="app-shell">
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      <MapView
        members={members}
        places={places}
        activeRoute={activeRoute}
        draftPlace={placeDraft}
        onMapPickLocation={
          placeDraft
            ? (lat, lng) => setPlaceDraft((prev) => (prev ? { ...prev, lat, lng } : prev))
            : undefined
        }
        selectedMemberId={selectedMemberId}
        onSelectMember={(id) => {
          if (!placeDraft) setSelectedMemberId(id);
        }}
        mapStyle={mapStyle}
        fitRequestKey={fitRequestKey}
        fitRouteKey={routeFitKey}
        centerTarget={centerTarget}
      />

      {/* Incoming Wave / Quick-Reply Banner */}
      {quickReplyBanner && (
        <div className="wave-reply-banner" role="alertdialog" aria-label="Schnell-Antwort">
          <div className="wave-reply-header">
            <span className="wave-reply-emoji">{quickReplyBanner.emoji}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="wave-reply-title">{quickReplyBanner.from}</div>
              <div className="wave-reply-sub">Direkt antworten:</div>
            </div>
            <button
              type="button"
              className="icon-close"
              style={{ width: '28px', height: '28px' }}
              onClick={handleDismissWave}
              aria-label="Schließen"
            >
              <X size={15} />
            </button>
          </div>
          <div className="wave-reply-options">
            {QUICK_REPLY_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                className="wave-reply-btn"
                onClick={() => void handleSetQuickStatus(opt)}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Top HUD */}
      <header className="hud-top">
        <div className="circle-switcher-anchor" ref={circleMenuRef}>
          <button
            type="button"
            className="glass-pill clickable"
            onClick={() => setShowCircleMenu((open) => !open)}
            aria-expanded={showCircleMenu}
            aria-haspopup="menu"
            aria-label="Circle wechseln oder hinzufügen"
          >
            <span className={`brand-dot ${statusDotClass}`} />
            <div className="brand-meta" style={{ textAlign: 'left' }}>
              <span className="brand-title">{session.circleName}</span>
              <span className="brand-sub">{statusLabel}</span>
            </div>
            <ChevronDown
              size={15}
              color="var(--text-secondary)"
              style={{
                marginLeft: '2px',
                transform: showCircleMenu ? 'rotate(180deg)' : undefined,
                transition: 'transform 0.16s ease',
              }}
            />
          </button>

          {showCircleMenu && (
            <div className="circle-menu-popover" role="menu" aria-label="Deine Circles">
              {sessions.map((s) => {
                const isActive = s.circleId === session.circleId;
                return (
                  <button
                    key={s.circleId}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isActive}
                    className={`circle-menu-item ${isActive ? 'selected' : ''}`}
                    onClick={() => handleSwitchCircle(s.circleId)}
                  >
                    <span className="circle-menu-name">{s.circleName}</span>
                    {s.mode === 'demo' && <span className="platform-chip">Demo</span>}
                    {isActive && <Check size={15} className="map-style-check" />}
                  </button>
                );
              })}
              <div className="circle-menu-divider" />
              <button
                type="button"
                role="menuitem"
                className="circle-menu-item add"
                onClick={() => {
                  setShowCircleMenu(false);
                  setShowAddCircle(true);
                }}
              >
                <Plus size={15} />
                <span>Neuen Circle hinzufügen</span>
              </button>
            </div>
          )}
        </div>

        <div className="hud-actions-row">
          <button
            type="button"
            className="icon-fab primary"
            onClick={() => setShowInvite(true)}
            aria-label="Invite friend"
            title="Invite friend"
          >
            <UserPlus size={19} />
          </button>
          <button
            type="button"
            className="icon-fab"
            onClick={() => setShowSettings(true)}
            aria-label="Settings"
            title="Settings"
          >
            <Settings size={19} />
          </button>
        </div>
      </header>

      {session.mode === 'demo' && !quickReplyBanner && (
        <div className="demo-ribbon">
          <Sparkles size={12} /> Demo Mode — Simulated Friend
        </div>
      )}

      {geo.error && !quickReplyBanner && (
        <div className="geo-banner" role="alert">
          <span>{geo.error}</span>
          <button type="button" onClick={() => void geo.requestNow(true)}>
            Retry
          </button>
        </div>
      )}

      {/* Right map control stack */}
      <div className="hud-right-stack">
        <button
          type="button"
          className="icon-fab"
          onClick={() => setFitRequestKey((k) => k + 1)}
          aria-label="Fit all people"
          title="Fit all people"
        >
          <Maximize2 size={18} />
        </button>
        <button
          type="button"
          className="icon-fab"
          onClick={handleLocateMe}
          aria-label="Center on me"
          title="Center on me"
        >
          <Crosshair size={18} />
        </button>
        <div className="map-style-anchor" ref={mapMenuRef}>
          <button
            type="button"
            className={`icon-fab ${showMapMenu ? 'active' : ''}`}
            onClick={() => setShowMapMenu((open) => !open)}
            aria-label="Choose map style"
            aria-expanded={showMapMenu}
            aria-haspopup="menu"
            title="Choose map style"
          >
            <Layers size={18} />
          </button>
          {showMapMenu && (
            <div className="map-style-popover" role="menu" aria-label="Map styles">
              {MAP_STYLE_OPTIONS.map(({ value, label, Icon }) => {
                const selected = mapStyle === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    className={`map-style-option ${selected ? 'selected' : ''}`}
                    onClick={() => selectMapStyle(value)}
                  >
                    <Icon size={15} />
                    <span>{label}</span>
                    {selected && <Check size={15} className="map-style-check" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <button
          type="button"
          className="icon-fab"
          onClick={() => void handleManualRefresh()}
          aria-label="Refresh locations"
          title="Refresh locations"
          disabled={refreshing}
        >
          <RefreshCw size={18} className={refreshing ? 'spin' : ''} />
        </button>
      </div>

      {/* Place Picker Sheet OR Find My-style People Bottom Sheet */}
      {placeDraft ? (
        <PlacePickerSheet
          draft={placeDraft}
          self={selfMember}
          onChange={setPlaceDraft}
          onFocusCoords={(lat, lng) => setCenterTarget({ lat, lng, key: Date.now() })}
          onSave={handleSaveDraftPlace}
          onCancel={() => setPlaceDraft(null)}
          onToast={pushToast}
        />
      ) : (
        <PeopleSheet
          members={members}
          places={places}
          selectedMemberId={selectedMemberId}
          placesById={placesById}
          routeMode={routeMode}
          activeRoute={activeRoute}
          routeLoading={routeLoading}
          onChangeRouteMode={handleChangeRouteMode}
          onSelectMember={setSelectedMemberId}
          onCenterMember={handleCenterMember}
          onPingMember={handlePingMember}
          onWaveMember={handleWaveMember}
          onSetQuickStatus={handleSetQuickStatus}
          nowMs={nowMs}
        />
      )}

      {showInvite && (
        <InviteModal
          session={session}
          onClose={() => setShowInvite(false)}
          onToast={pushToast}
        />
      )}

      {showSettings && (
        <SettingsModal
          session={session}
          allSupabaseTokens={sessions
            .filter((s) => s.mode === 'supabase')
            .map((s) => s.deviceToken)}
          self={selfMember}
          places={places}
          pushEnabled={pushEnabled}
          supabaseConfig={configState.config}
          pwa={pwa}
          onUpdateProfile={handleUpdateProfile}
          onStartPlacePicker={handleStartPlacePicker}
          onDeletePlace={handleDeletePlace}
          onTogglePush={handleTogglePush}
          onTestPush={handleTestPush}
          onAddCircle={() => {
            setShowSettings(false);
            setShowAddCircle(true);
          }}
          onLeaveCircle={handleLeaveCircle}
          onSaveSupabaseConfig={handleSaveSupabaseConfig}
          onClose={() => setShowSettings(false)}
          onToast={pushToast}
        />
      )}
    </div>
  );
}

export default App;
