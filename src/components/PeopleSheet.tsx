import { useState } from 'react';
import {
  Battery,
  BatteryCharging,
  BellRing,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Crosshair,
  EyeOff,
  Navigation,
} from 'lucide-react';
import type { CircleMember } from '../types';
import {
  buildDirectionsUrl,
  formatDistance,
  formatRelativeTime,
  haversineMeters,
  isFreshLive,
  platformLabel,
} from '../lib/geo';

interface PeopleSheetProps {
  members: CircleMember[];
  selectedMemberId: string | null;
  placesById: Record<string, string>;
  onSelectMember: (id: string | null) => void;
  onCenterMember: (member: CircleMember) => void;
  onPingMember: (member: CircleMember) => Promise<void>;
  nowMs: number;
}

export function PeopleSheet({
  members,
  selectedMemberId,
  placesById,
  onSelectMember,
  onCenterMember,
  onPingMember,
  nowMs,
}: PeopleSheetProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [pingingId, setPingingId] = useState<string | null>(null);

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

  const handlePing = async (member: CircleMember) => {
    setPingingId(member.id);
    try {
      await onPingMember(member);
    } finally {
      setPingingId(null);
    }
  };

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
                    {!selected.is_sharing
                      ? 'Location sharing paused (Ghost Mode)'
                      : placesById[selected.id] ||
                        (selected.lat !== null && selected.lng !== null
                          ? `${selected.lat.toFixed(4)}, ${selected.lng.toFixed(4)}`
                          : 'Waiting for GPS signal…')}
                  </div>
                  {selected.status_note && (
                    <div className="status-note-chip" style={{ marginTop: '3px' }}>
                      “{selected.status_note}”
                    </div>
                  )}
                </div>
              </div>

              <div className="detail-stats">
                <div className="stat-card">
                  <span className="stat-label">Distance</span>
                  <span className="stat-value">{getDistanceText(selected)}</span>
                </div>
                <div className="stat-card">
                  <span className="stat-label">Updated</span>
                  <span className="stat-value">
                    {formatRelativeTime(selected.last_updated_at, nowMs)}
                  </span>
                </div>
                <div className="stat-card">
                  <span className="stat-label">Battery</span>
                  <span className="stat-value">
                    {selected.battery_level !== null ? `${selected.battery_level}%` : '—'}
                  </span>
                </div>
              </div>

              <div className="detail-actions">
                {!selected.is_self && selected.is_sharing && selected.lat !== null && selected.lng !== null && (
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

                {selected.lat !== null && selected.lng !== null && (selected.is_self || selected.is_sharing) && (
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
            members.map((member) => {
              const live = isFreshLive(member.last_updated_at, nowMs) && member.is_sharing;
              const place = !member.is_sharing
                ? 'Sharing paused'
                : placesById[member.id] ||
                  (member.lat !== null && member.lng !== null
                    ? `${member.lat.toFixed(4)}, ${member.lng.toFixed(4)}`
                    : 'Waiting for GPS…');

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
                      <span className="member-battery">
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
            })
          )}
        </div>
      )}
    </section>
  );
}
