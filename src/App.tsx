import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  Globe,
  Layers,
  Maximize2,
  Monitor,
  Moon,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
  UserPlus,
} from 'lucide-react';
import type {
  CircleMember,
  LocationPayload,
  MapStyle,
  Platform,
  Session,
  SupabaseConfig,
  ToastMessage,
} from './types';
import { MapView } from './components/MapView';
import { Onboarding } from './components/Onboarding';
import { PeopleSheet } from './components/PeopleSheet';
import { InviteModal } from './components/InviteModal';
import { SettingsModal } from './components/SettingsModal';
import { ToastStack } from './components/Toast';
import { useGeolocation } from './hooks/useGeolocation';
import { usePwaInstall } from './hooks/usePwaInstall';
import { reverseGeocode } from './lib/geo';
import {
  clearDemoData,
  createDemoSession,
  getDemoMembers,
  stepDemoFriend,
  updateDemoSelfLocation,
  updateDemoSelfProfile,
} from './lib/demo';
import {
  clearSession,
  loadMapStyle,
  loadSession,
  saveMapStyle,
  saveRuntimeSupabaseConfig,
  saveSession,
} from './lib/storage';
import {
  resetSupabaseClient,
  resolveSupabaseConfig,
  rpcCreateCircle,
  rpcGetCircleMembers,
  rpcJoinCircle,
  rpcLeaveCircle,
  rpcPingMember,
  rpcUpdateMyLocation,
  rpcUpdateMyProfile,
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
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const [members, setMembers] = useState<CircleMember[]>(() => {
    const existing = loadSession();
    return existing?.mode === 'demo' ? getDemoMembers() : [];
  });
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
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
  const [refreshing, setRefreshing] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const realtimeRef = useRef<CircleRealtimeHandle | null>(null);
  const lastHandledPingRef = useRef<string | null>(null);
  const mapMenuRef = useRef<HTMLDivElement | null>(null);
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

  // Tick every 15s to keep "Live now / 2m ago" labels fresh
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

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
      return;
    }

    try {
      const next = await rpcGetCircleMembers(session.deviceToken);
      setMembers(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      if (/invalid or expired/i.test(msg)) {
        clearSession();
        setSession(null);
        setMembers([]);
        pushToast('Your circle session expired. Please rejoin with the code.', 'warning');
      }
    }
  }, [session, pushToast]);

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
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to share location';
        pushToast(msg, 'error');
      }
    },
    [session, fetchMembers, pushToast]
  );

  const geo = useGeolocation({
    enabled: Boolean(session),
    onUpdate: handleLocationUpdate,
  });

  // React to incoming pings from a friend
  useEffect(() => {
    if (!selfMember?.ping_requested_at) return;
    if (lastHandledPingRef.current === selfMember.ping_requested_at) return;
    lastHandledPingRef.current = selfMember.ping_requested_at;
    const who = selfMember.ping_requested_by || 'Your friend';
    pushToast(`${who} pinged your location — refreshing GPS…`, 'info');
    void geo.requestNow(true);
  }, [selfMember?.ping_requested_at, selfMember?.ping_requested_by, pushToast, geo]);

  // Subscribe to Realtime updates + 15s fallback poll (for Apple Shortcuts REST updates)
  useEffect(() => {
    if (!session) return;

    void fetchMembers();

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

  const handleCreateCircle = async (params: {
    circleName: string;
    inviteCode: string;
    displayName: string;
    avatarEmoji: string;
    avatarColor: string;
    platform: Platform;
  }) => {
    const res = await rpcCreateCircle(params);
    const nextSession: Session = {
      mode: 'supabase',
      circleId: res.circle_id,
      circleName: res.circle_name,
      inviteCode: params.inviteCode,
      memberId: res.member_id,
      deviceToken: res.device_token,
    };
    saveSession(nextSession);
    setSession(nextSession);
    setShowInvite(true);
    pushToast(`Created "${res.circle_name}"! Share the code with your friend.`, 'success');
  };

  const handleJoinCircle = async (params: {
    inviteCode: string;
    displayName: string;
    avatarEmoji: string;
    avatarColor: string;
    platform: Platform;
  }) => {
    const res = await rpcJoinCircle(params);
    const nextSession: Session = {
      mode: 'supabase',
      circleId: res.circle_id,
      circleName: res.circle_name,
      inviteCode: params.inviteCode,
      memberId: res.member_id,
      deviceToken: res.device_token,
    };
    saveSession(nextSession);
    setSession(nextSession);
    // Clean ?code= from URL without triggering reload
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
  }) => {
    const { session: demoSession, members: demoMembers } = createDemoSession(params);
    saveSession(demoSession);
    setSession(demoSession);
    setMembers(demoMembers);
    setFitRequestKey((k) => k + 1);
    pushToast('Demo Mode active — showing a simulated friend nearby.', 'info');
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await geo.requestNow(true);
      await fetchMembers();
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
      pushToast(`Ping sent to ${member.display_name}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to ping member', 'error');
    }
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
    clearSession();
    setSession(null);
    setMembers([]);
    setSelectedMemberId(null);
    setPlacesById({});
    setShowSettings(false);
    setShowInvite(false);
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

  const selectMapStyle = (style: MapStyle) => {
    setMapStyle(style);
    saveMapStyle(style);
    setShowMapMenu(false);
  };

  if (!session) {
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
        selectedMemberId={selectedMemberId}
        onSelectMember={(id) => setSelectedMemberId(id)}
        mapStyle={mapStyle}
        fitRequestKey={fitRequestKey}
        centerTarget={centerTarget}
      />

      {/* Top HUD */}
      <header className="hud-top">
        <div className="glass-pill">
          <span className={`brand-dot ${statusDotClass}`} />
          <div className="brand-meta">
            <span className="brand-title">{session.circleName}</span>
            <span className="brand-sub">{statusLabel}</span>
          </div>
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

      {session.mode === 'demo' && (
        <div className="demo-ribbon">
          <Sparkles size={12} /> Demo Mode — Simulated Friend
        </div>
      )}

      {geo.error && (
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

      {/* Find My-style People Bottom Sheet */}
      <PeopleSheet
        members={members}
        selectedMemberId={selectedMemberId}
        placesById={placesById}
        onSelectMember={setSelectedMemberId}
        onCenterMember={handleCenterMember}
        onPingMember={handlePingMember}
        nowMs={nowMs}
      />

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
          self={selfMember}
          supabaseConfig={configState.config}
          pwa={pwa}
          onUpdateProfile={handleUpdateProfile}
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
