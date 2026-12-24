import { useState } from 'react';
import {
  Battery,
  BatteryCharging,
  BellRing,
  Bike,
  Car,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Crosshair,
  EyeOff,
  Footprints,
  Loader2,
  Navigation,
  Route,
} from 'lucide-react';
import {
  QUICK_STATUS_OPTIONS,
  WAVE_EMOJIS,
  type CircleMember,
  type RouteMode,
  type RouteResult,
  type SavedPlace,
} from '../types';
import {
  buildDirectionsUrl,
  describeMovement,
  findMatchingPlace,
  formatDistance,
  formatDuration,
  formatRelativeTime,
  haversineMeters,
  isFreshLive,
  platformLabel,
} from '../lib/geo';

interface PeopleSheetProps {
  members: CircleMember[];
  places: SavedPlace[];
  selectedMemberId: string | null;
  placesById: Record<string, string>;
  routeMode: RouteMode;
  activeRoute: RouteResult | null;
  routeLoading: boolean;
  onChangeRouteMode: (mode: RouteMode) => void;
  onSelectMember: (id: string | null) => void;
  onCenterMember: (member: CircleMember) => void;
  onPingMember: (member: CircleMember) => Promise<void>;
  onWaveMember: (member: CircleMember, emoji: string) => Promise<void>;
  onSetQuickStatus: (status: string) => Promise<void>;
  nowMs: number;
}

const ROUTE_MODES: { mode: RouteMode; label: string; Icon: typeof Route }[] = [
  { mode: 'air', label: 'Luftlinie', Icon: Route },
  { mode: 'walk', label: 'Zu Fuß', Icon: Footprints },
  { mode: 'bike', label: 'Rad', Icon: Bike },
  { mode: 'car', label: 'Auto', Icon: Car },
];

export function PeopleSheet({
  members,
  places,
  selectedMemberId,
  placesById,
  routeMode,
  activeRoute,
  routeLoading,
  onChangeRouteMode,
  onSelectMember,
  onCenterMember,
  onPingMember,
  onWaveMember,
  onSetQuickStatus,
  nowMs,
}: PeopleSheetProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [wavingEmoji, setWavingEmoji] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState<string | null>(null);

  const self = members.find((m) => m.is_self);
  const selected = selectedMemberId
    ? members.find((m) => m.id === selectedMemberId) ?? null
    : null;

  const getDistanceText = (member: CircleMember): string => {
    if (member.is_self) return 'You';
    if (!member.is_sharing) return 'Paused';
    if (
      !self ||
      self.lat === null ||
      self.lng === null ||
      member.lat === null ||
      member.lng === null
    ) {
      return '—';
    }
    return formatDistance(haversineMeters(self.lat, self.lng, member.lat, member.lng));
  };

  const getPlaceText = (member: CircleMember): string => {
    if (!member.is_sharing) return 'Sharing paused';
    const matched = findMatchingPlace(member.lat, member.lng, member.id, places, members);
    if (matched) return matched.label;
    if (placesById[member.id]) return placesById[member.id];
    if (member.lat !== null && member.lng !== null) {
      return `${member.lat.toFixed(4)}, ${member.lng.toFixed(4)}`;
    }
    return 'Waiting for GPS…';
  };

  const handlePing = async (member: CircleMember) => {
    setPingingId(member.id);
    try {
      await onPingMember(member);
    } finally {
      setPingingId(null);
    }
  };

  const handleWave = async (member: CircleMember, emoji: string) => {
    setWavingEmoji(emoji);
    try {
      await onWaveMember(member, emoji);
    } finally {
      setWavingEmoji(null);
    }
  };

  const handleStatusTap = async (label: string) => {
    const next = self?.status_note === label ? '' : label;
    setUpdatingStatus(label);
    try {
      await onSetQuickStatus(next);
    } finally {
      setUpdatingStatus(null);
    }
  };

  const selectedMovement = selected
    ? describeMovement(selected.speed, selected.last_updated_at, nowMs)
    : null;

  return (
    <section
      className={`people-sheet ${collapsed ? 'collapsed' : selected ? 'expanded' : ''}`}
      aria-label="Circle members"
    >
      <button
        type="button"
        className="sheet-handle-btn"
        onClick={() => setCollapsed((c) => !c)}
        aria-label={collapsed ? 'Expand people list' : 'Collapse people list'}
      >
        <span className="sheet-grabber" />
        <div className="sheet-header">
          <div className="sheet-title-group">
            <span className="sheet-title">People</span>
            <span className="count-badge">{members.length}</span>
          </div>
          {collapsed ? (
            <ChevronUp size={18} color="var(--text-secondary)" />
          ) : (
            <ChevronDown size={18} color="var(--text-secondary)" />
          )}
        </div>
      </button>

      {!collapsed && (
        <div className="sheet-body">
          {selected ? (
            <div className="member-detail">
              <div className="detail-back-row">
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => onSelectMember(null)}
                >
                  <ChevronLeft size={16} /> All People
                </button>
                <span className="platform-chip">{platformLabel(selected.platform)}</span>
              </div>

              <div className="detail-hero">
                <div
                  className="avatar-circle lg"
                  style={{ background: selected.avatar_color }}
                >
                  <span>{selected.avatar_emoji}</span>
                  <span
                    className={`avatar-status-dot ${
                      isFreshLive(selected.last_updated_at, nowMs) && selected.is_sharing
                        ? ''
                        : 'stale'
                    }`}
                  />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="member-name" style={{ fontSize: '19px' }}>
                    {selected.is_self ? `${selected.display_name} (You)` : selected.display_name}
                  </div>
                  <div className="member-place" style={{ fontSize: '13.5px' }}>
                    {getPlaceText(selected)}
                  </div>
                  <div className="member-meta-line" style={{ marginTop: '4px' }}>
                    {selectedMovement && (
                      <span className="movement-pill">
                        {selectedMovement.emoji} {selectedMovement.label}
                      </span>
                    )}
                    {selected.status_note && (
                      <span className="status-note-chip">“{selected.status_note}”</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="detail-stats">
                <div className="stat-card">
                  <span className="stat-label">Distance</span>
                  <span className="stat-value">
                    {activeRoute
                      ? formatDistance(activeRoute.distanceMeters)
                      : getDistanceText(selected)}
                  </span>
                </div>
                <div className="stat-card">
                  <span className="stat-label">
                    {activeRoute ? 'ETA' : 'Updated'}
                  </span>
                  <span className="stat-value">
                    {activeRoute
                      ? formatDuration(activeRoute.durationSeconds)
                      : formatRelativeTime(selected.last_updated_at, nowMs)}
                  </span>
                </div>
                <div className="stat-card">
                  <span className="stat-label">Battery</span>
                  <span className="stat-value">
                    {selected.battery_level !== null ? `${selected.battery_level}%` : '—'}
                  </span>
                </div>
              </div>

              {/* Optional real route selector when viewing a friend */}
              {!selected.is_self &&
                selected.is_sharing &&
                self?.lat !== null &&
                self?.lng !== null &&
                selected.lat !== null &&
                selected.lng !== null && (
                  <div className="route-mode-section">
                    <div className="route-mode-row" role="group" aria-label="Route mode">
                      {ROUTE_MODES.map(({ mode, label, Icon }) => (
                        <button
                          key={mode}
                          type="button"
                          className={`route-mode-chip ${routeMode === mode ? 'active' : ''}`}
                          onClick={() => onChangeRouteMode(mode)}
                        >
                          <Icon size={13} />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                    {routeLoading && (
                      <div className="route-eta-line">
                        <Loader2 size={13} className="spin" /> Berechne Route…
                      </div>
                    )}
                    {!routeLoading && activeRoute && (
                      <div className="route-eta-line">
                        <strong>{formatDuration(activeRoute.durationSeconds)}</strong>
                        <span>· {formatDistance(activeRoute.distanceMeters)} echte Route</span>
                      </div>
                    )}
                  </div>
                )}

              {/* Wave ("Anstupsen") emoji bar */}
              {!selected.is_self && (
                <div className="wave-bar">
                  <span className="wave-label">Anstupsen</span>
                  <div className="wave-buttons">
                    {WAVE_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        className="wave-btn"
                        disabled={wavingEmoji !== null}
                        onClick={() => void handleWave(selected, emoji)}
                        aria-label={`Anstupsen mit ${emoji}`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="detail-actions">
                {!selected.is_self &&
                  selected.is_sharing &&
                  selected.lat !== null &&
                  selected.lng !== null && (
                    <a
                      className="action-btn primary"
                      href={buildDirectionsUrl(
                        selected.lat,
                        selected.lng,
                        selected.display_name
                      )}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Navigation size={15} /> Directions
                    </a>
                  )}

                {!selected.is_self && (
                  <button
                    type="button"
                    className={`action-btn ${!selected.is_sharing || selected.lat === null ? 'primary full' : ''}`}
                    onClick={() => void handlePing(selected)}
                    disabled={pingingId === selected.id}
                  >
                    <BellRing size={15} />
                    {pingingId === selected.id ? 'Pinging…' : 'Ping Location'}
                  </button>
                )}

                {selected.lat !== null &&
                  selected.lng !== null &&
                  (selected.is_self || selected.is_sharing) && (
                    <button
                      type="button"
                      className="action-btn full"
                      onClick={() => onCenterMember(selected)}
                    >
                      <Crosshair size={15} /> Center on Map
                    </button>
                  )}
              </div>
            </div>
          ) : (
            <>
              {/* 1-Tap Quick Status Bar */}
              <div className="quick-status-row" aria-label="Schnell-Status">
                {QUICK_STATUS_OPTIONS.map((label) => {
                  const active = self?.status_note === label;
                  return (
                    <button
                      key={label}
                      type="button"
                      className={`quick-status-chip ${active ? 'active' : ''}`}
                      disabled={updatingStatus !== null}
                      onClick={() => void handleStatusTap(label)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {members.map((member) => {
                const live = isFreshLive(member.last_updated_at, nowMs) && member.is_sharing;
                const movement = describeMovement(member.speed, member.last_updated_at, nowMs);
                const place = getPlaceText(member);

                return (
                  <button
                    key={member.id}
                    type="button"
                    className={`member-row ${selectedMemberId === member.id ? 'selected' : ''}`}
                    onClick={() => {
                      onSelectMember(member.id);
                      if (
                        member.lat !== null &&
                        member.lng !== null &&
                        (member.is_self || member.is_sharing)
                      ) {
                        onCenterMember(member);
                      }
                    }}
                  >
                    <div
                      className="avatar-circle"
                      style={{ background: member.avatar_color }}
                    >
                      <span>{member.avatar_emoji}</span>
                      <span className={`avatar-status-dot ${live ? '' : 'stale'}`} />
                    </div>

                    <div className="member-info">
                      <div className="member-name-row">
                        <span className="member-name">
                          {member.is_self ? `${member.display_name} (You)` : member.display_name}
                        </span>
                        <span className="platform-chip">{platformLabel(member.platform)}</span>
                      </div>

                      <span className="member-place">{place}</span>

                      <div className="member-meta-line">
                        <span>{formatRelativeTime(member.last_updated_at, nowMs)}</span>
                        {movement && movement.kind !== 'stationary' && (
                          <span className="movement-pill">
                            {movement.emoji} {movement.label}
                          </span>
                        )}
                        {!member.is_sharing && (
                          <span className="ghost-pill">
                            <EyeOff size={10} /> Ghost
                          </span>
                        )}
                        {member.status_note && (
                          <span className="status-note-chip">· {member.status_note}</span>
                        )}
                      </div>
                    </div>

                    <div className="member-right">
                      <span className="member-distance">{getDistanceText(member)}</span>
                      {member.battery_level !== null && (
                        <span
                          className="member-battery"
                          style={
                            member.battery_level <= 15 && !member.is_charging
                              ? { color: 'var(--danger)', fontWeight: 700 }
                              : undefined
                          }
                        >
                          {member.is_charging ? (
                            <BatteryCharging size={12} color="var(--success)" />
                          ) : (
                            <Battery size={12} />
                          )}
                          {member.battery_level}%
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </section>
  );
}
