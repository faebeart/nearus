import { useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Database,
  Download,
  EyeOff,
  LocateFixed,
  LogOut,
  MapPin,
  Plus,
  Search,
  Smartphone,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import {
  AVATAR_COLORS,
  AVATAR_EMOJIS,
  PLACE_PRESETS,
  type CircleMember,
  type SavedPlace,
  type Session,
  type SupabaseConfig,
} from '../types';
import { forwardGeocode } from '../lib/geo';
import { getVapidPublicKey, isPushSupported } from '../lib/push';
import type { PwaInstallState } from '../hooks/usePwaInstall';

interface SettingsModalProps {
  session: Session;
  self: CircleMember | undefined;
  places: SavedPlace[];
  pushEnabled: boolean;
  supabaseConfig: SupabaseConfig | null;
  pwa: PwaInstallState;
  onUpdateProfile: (updates: {
    displayName?: string;
    avatarEmoji?: string;
    avatarColor?: string;
    isSharing?: boolean;
    statusNote?: string;
  }) => Promise<void>;
  onSavePlace: (params: {
    name: string;
    emoji: string;
    lat: number;
    lng: number;
    radiusM: number;
    personal: boolean;
  }) => Promise<void>;
  onDeletePlace: (placeId: string) => Promise<void>;
  onTogglePush: () => Promise<void>;
  onLeaveCircle: () => Promise<void>;
  onSaveSupabaseConfig: (config: SupabaseConfig) => void;
  onClose: () => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function SettingsModal({
  session,
  self,
  places,
  pushEnabled,
  supabaseConfig,
  pwa,
  onUpdateProfile,
  onSavePlace,
  onDeletePlace,
  onTogglePush,
  onLeaveCircle,
  onSaveSupabaseConfig,
  onClose,
  onToast,
}: SettingsModalProps) {
  const [displayName, setDisplayName] = useState(self?.display_name ?? '');
  const [statusNote, setStatusNote] = useState(self?.status_note ?? '');
  const [avatarEmoji, setAvatarEmoji] = useState(self?.avatar_emoji ?? AVATAR_EMOJIS[0]);
  const [avatarColor, setAvatarColor] = useState(self?.avatar_color ?? AVATAR_COLORS[0]);
  const [saving, setSaving] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  // Saved Places form state
  const [showAddPlace, setShowAddPlace] = useState(false);
  const [placeName, setPlaceName] = useState('Zuhause');
  const [placeEmoji, setPlaceEmoji] = useState('🏠');
  const [placePersonal, setPlacePersonal] = useState(true);
  const [placeRadius, setPlaceRadius] = useState(120);
  const [placeAddress, setPlaceAddress] = useState('');
  const [placeCoords, setPlaceCoords] = useState<{ lat: number; lng: number; label: string } | null>(
    null
  );
  const [placeBusy, setPlaceBusy] = useState(false);

  const [sbUrl, setSbUrl] = useState(supabaseConfig?.url ?? '');
  const [sbKey, setSbKey] = useState(supabaseConfig?.anonKey ?? '');

  const isSharing = self?.is_sharing ?? true;
  const pushSupported = isPushSupported();
  const hasVapid = Boolean(getVapidPublicKey());

  const shortcutEndpoint = supabaseConfig
    ? `${supabaseConfig.url}/rest/v1/rpc/update_my_location`
    : 'https://YOUR_PROJECT_REF.supabase.co/rest/v1/rpc/update_my_location';

  const shortcutBody = JSON.stringify(
    {
      p_device_token: session.deviceToken,
      p_lat: '<Latitude>',
      p_lng: '<Longitude>',
      p_accuracy: 15,
    },
    null,
    2
  );

  const copy = async (id: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(id);
      setTimeout(() => setCopiedKey(null), 1600);
      onToast(`${label} copied`, 'success');
    } catch {
      onToast('Could not copy automatically.', 'warning');
    }
  };

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      await onUpdateProfile({
        displayName: displayName.trim() || self?.display_name,
        avatarEmoji,
        avatarColor,
        statusNote: statusNote.trim(),
      });
      onToast('Profile saved', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSharing = async () => {
    try {
      await onUpdateProfile({ isSharing: !isSharing });
      onToast(
        !isSharing ? 'Location sharing resumed' : 'Ghost Mode enabled — location hidden',
        'info'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update sharing', 'error');
    }
  };

  const handleSearchPlaceAddress = async () => {
    if (placeAddress.trim().length < 3) {
      onToast('Gib eine Adresse oder Stadt ein.', 'warning');
      return;
    }
    setPlaceBusy(true);
    try {
      const found = await forwardGeocode(placeAddress);
      if (!found) {
        onToast('Adresse nicht gefunden.', 'warning');
        return;
      }
      setPlaceCoords(found);
    } finally {
      setPlaceBusy(false);
    }
  };

  const handleUseMyLocationForPlace = () => {
    if (self?.lat !== null && self?.lng !== null && self) {
      setPlaceCoords({ lat: self.lat, lng: self.lng, label: 'Mein aktueller Standort' });
      return;
    }
    if (!navigator.geolocation) {
      onToast('GPS nicht verfügbar.', 'error');
      return;
    }
    setPlaceBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPlaceCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Aktueller Standort',
        });
        setPlaceBusy(false);
      },
      () => {
        onToast('Standort konnte nicht abgerufen werden.', 'error');
        setPlaceBusy(false);
      },
      { enableHighAccuracy: true, timeout: 12_000 }
    );
  };

  const handleSavePlace = async () => {
    if (!placeName.trim()) {
      onToast('Bitte gib dem Ort einen Namen.', 'warning');
      return;
    }
    if (!placeCoords) {
      onToast('Bitte suche eine Adresse oder nutze deinen Standort.', 'warning');
      return;
    }
    setPlaceBusy(true);
    try {
      await onSavePlace({
        name: placeName.trim(),
        emoji: placeEmoji,
        lat: placeCoords.lat,
        lng: placeCoords.lng,
        radiusM: placeRadius,
        personal: placePersonal,
      });
      setShowAddPlace(false);
      setPlaceAddress('');
      setPlaceCoords(null);
      onToast(`${placeEmoji} ${placeName.trim()} gespeichert!`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ort konnte nicht gespeichert werden.', 'error');
    } finally {
      setPlaceBusy(false);
    }
  };

  const handlePushClick = async () => {
    setPushBusy(true);
    try {
      await onTogglePush();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Push-Fehler', 'error');
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Settings</h2>
          <button type="button" className="icon-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {/* Privacy / Ghost Mode */}
        <div className="settings-section">
          <h3 className="section-title">
            <EyeOff size={13} /> Privacy
          </h3>
          <div className="toggle-row">
            <div>
              <div style={{ fontWeight: 650, fontSize: '14.5px' }}>Share My Location</div>
              <div className="helper-text">
                {isSharing
                  ? 'Visible to members of your circle.'
                  : 'Ghost Mode ON — your coordinates are masked server-side.'}
              </div>
            </div>
            <button
              type="button"
              className={`switch ${isSharing ? 'on' : ''}`}
              onClick={() => void handleToggleSharing()}
              aria-label="Toggle location sharing"
              aria-checked={isSharing}
              role="switch"
            />
          </div>
        </div>

        {/* Saved Favorite Places */}
        <div className="settings-section">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 className="section-title">
              <MapPin size={13} /> Lieblingsorte
            </h3>
            <button
              type="button"
              className="text-btn"
              style={{ fontSize: '12.5px', padding: '2px 6px' }}
              onClick={() => setShowAddPlace((v) => !v)}
            >
              <Plus size={14} /> {showAddPlace ? 'Schließen' : 'Hinzufügen'}
            </button>
          </div>

          {places.length === 0 && !showAddPlace && (
            <p className="helper-text">
              Speichere z. B. <strong>Zuhause</strong>, <strong>Arbeit</strong> oder{' '}
              <strong>Uni</strong> — dann steht der Name direkt unter dem Kontakt statt der
              Straße.
            </p>
          )}

          {places.length > 0 && (
            <div className="places-list">
              {places.map((p) => (
                <div key={p.id} className="place-item">
                  <span className="place-item-emoji">{p.emoji}</span>
                  <div className="place-item-meta">
                    <div className="place-item-name">{p.name}</div>
                    <div className="place-item-sub">
                      {p.owner_member_id ? 'Persönlich' : 'Geteilt'} · {p.radius_m} m Radius
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-close"
                    style={{ width: '30px', height: '30px' }}
                    aria-label={`${p.name} löschen`}
                    onClick={() => void onDeletePlace(p.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {showAddPlace && (
            <div className="add-place-form">
              <div className="preset-row">
                {PLACE_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    className={`preset-chip ${placeName === preset.name ? 'active' : ''}`}
                    onClick={() => {
                      setPlaceName(preset.name);
                      setPlaceEmoji(preset.emoji);
                      setPlacePersonal(preset.personal);
                    }}
                  >
                    {preset.emoji} {preset.name}
                  </button>
                ))}
              </div>

              <div className="code-input-row">
                <input
                  className="text-input"
                  style={{ width: '58px', textAlign: 'center', fontSize: '18px' }}
                  value={placeEmoji}
                  onChange={(e) => setPlaceEmoji(e.target.value.slice(0, 4))}
                  aria-label="Ort Emoji"
                />
                <input
                  className="text-input"
                  placeholder="Ortsname (z. B. Zuhause)"
                  value={placeName}
                  onChange={(e) => setPlaceName(e.target.value)}
                  maxLength={40}
                />
              </div>

              <div className="toggle-row">
                <span className="helper-text">
                  {placePersonal
                    ? 'Persönlich (für andere: „DeinName\'s Zuhause“)'
                    : 'Geteilter Ort (für alle gleich)'}
                </span>
                <button
                  type="button"
                  className={`switch ${placePersonal ? 'on' : ''}`}
                  onClick={() => setPlacePersonal((v) => !v)}
                  role="switch"
                  aria-checked={placePersonal}
                  aria-label="Persönlicher Ort"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="place-radius">
                  <span>Erkennungs-Radius</span>
                  <span>{placeRadius} m</span>
                </label>
                <input
                  id="place-radius"
                  type="range"
                  min={60}
                  max={300}
                  step={10}
                  value={placeRadius}
                  onChange={(e) => setPlaceRadius(Number(e.target.value))}
                />
              </div>

              <div className="code-input-row">
                <input
                  className="text-input"
                  placeholder="Adresse suchen…"
                  value={placeAddress}
                  onChange={(e) => setPlaceAddress(e.target.value)}
                />
                <button
                  type="button"
                  className="action-btn"
                  style={{ padding: '0 13px', flexShrink: 0 }}
                  onClick={() => void handleSearchPlaceAddress()}
                  disabled={placeBusy}
                  aria-label="Adresse suchen"
                >
                  <Search size={15} />
                </button>
              </div>

              <button
                type="button"
                className="secondary-cta"
                onClick={handleUseMyLocationForPlace}
                disabled={placeBusy}
              >
                <LocateFixed size={14} /> Meinen aktuellen Standort nutzen
              </button>

              {placeCoords && (
                <div className="home-picked-pill">
                  <span>
                    ✓ {placeCoords.label}
                  </span>
                </div>
              )}

              <button
                type="button"
                className="action-btn primary"
                onClick={() => void handleSavePlace()}
                disabled={placeBusy || !placeCoords}
              >
                {placeBusy ? 'Speichere…' : 'Ort speichern'}
              </button>
            </div>
          )}
        </div>

        {/* Web Push Notifications */}
        <div className="settings-section">
          <h3 className="section-title">
            <Bell size={13} /> Push-Benachrichtigungen
          </h3>
          {session.mode === 'demo' ? (
            <p className="helper-text">
              Push-Mitteilungen funktionieren in deinem Live-Circle mit Supabase.
            </p>
          ) : !pushSupported ? (
            <p className="helper-text">
              Auf dem iPhone bitte NearUs zuerst über <strong>Teilen → Zum Home-Bildschirm</strong>{' '}
              installieren (ab iOS 16.4 verfügbar).
            </p>
          ) : !hasVapid ? (
            <p className="helper-text">
              Noch nicht aktiviert. Lege einmalig <code>VAPID</code>-Keys und die Edge Function{' '}
              <code>send-push</code> an (Anleitung in der <code>README.md</code>).
            </p>
          ) : (
            <div className="toggle-row">
              <div>
                <div style={{ fontWeight: 650, fontSize: '14.5px' }}>
                  Wave &amp; Ping Push
                </div>
                <div className="helper-text">
                  Android: 3 Quick-Reply-Buttons direkt in der Mitteilung ohne App zu öffnen.
                  iPhone: öffnet beim Tippen direkt die 1-Tap-Antwortleiste.
                </div>
              </div>
              <button
                type="button"
                className={`switch ${pushEnabled ? 'on' : ''}`}
                disabled={pushBusy}
                onClick={() => void handlePushClick()}
                role="switch"
                aria-checked={pushEnabled}
                aria-label="Push-Benachrichtigungen umschalten"
              />
            </div>
          )}
        </div>

        {/* Profile */}
        <div className="settings-section">
          <h3 className="section-title">
            <User size={13} /> Your Profile
          </h3>
          <div className="field">
            <label className="field-label" htmlFor="settings-name">
              Display Name
            </label>
            <input
              id="settings-name"
              className="text-input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={40}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="settings-note">
              Status Note (optional)
            </label>
            <input
              id="settings-note"
              className="text-input"
              placeholder="e.g. Unterwegs, Im Gym"
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
              maxLength={120}
            />
          </div>
          <div className="emoji-grid">
            {AVATAR_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className={`emoji-choice ${avatarEmoji === emoji ? 'selected' : ''}`}
                onClick={() => setAvatarEmoji(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
          <div className="color-row">
            {AVATAR_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={`color-dot ${avatarColor === color ? 'selected' : ''}`}
                style={{ background: color }}
                onClick={() => setAvatarColor(color)}
              />
            ))}
          </div>
          <button
            type="button"
            className="action-btn primary"
            onClick={() => void handleSaveProfile()}
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save Profile'}
          </button>
        </div>

        {/* Install App */}
        <div className="settings-section">
          <h3 className="section-title">
            <Smartphone size={13} /> Add to Home Screen
          </h3>
          {pwa.isStandalone ? (
            <p className="helper-text">NearUs is installed on your Home Screen.</p>
          ) : pwa.canPromptInstall ? (
            <button
              type="button"
              className="action-btn primary"
              onClick={() => void pwa.promptInstall()}
            >
              <Download size={15} /> Install NearUs App
            </button>
          ) : pwa.isIosSafari ? (
            <ol className="helper-steps">
              <li>
                Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
              </li>
              <li>
                Scroll down and tap <strong>Add to Home Screen</strong>.
              </li>
              <li>
                Tap <strong>Add</strong> — NearUs opens full-screen like a native app.
              </li>
            </ol>
          ) : (
            <p className="helper-text">
              On <strong>iPhone (Safari)</strong>: tap Share &rarr; Add to Home Screen. On{' '}
              <strong>Android (Chrome)</strong>: tap Menu (&vellip;) &rarr; Add to Home screen
              / Install app.
            </p>
          )}
        </div>

        {/* iPhone Background Sync via Apple Shortcuts */}
        <div className="settings-section">
          <h3 className="section-title">
            <Zap size={13} /> iPhone Background Sync (Shortcuts)
          </h3>
          <p className="helper-text">
            iOS pauses web apps in the background. To update your iPhone location
            automatically (e.g. when leaving home or charging), add a free Apple Shortcut
            with <strong>Get Current Location</strong> &rarr; <strong>Get Contents of URL</strong>{' '}
            (POST JSON):
          </p>

          <div>
            <div className="field-label" style={{ marginBottom: '4px' }}>
              <span>Endpoint URL</span>
              <button
                type="button"
                className="text-btn"
                style={{ fontSize: '11.5px', padding: 0 }}
                onClick={() => void copy('endpoint', shortcutEndpoint, 'Endpoint URL')}
              >
                {copiedKey === 'endpoint' ? <Check size={12} /> : <Copy size={12} />} Copy
              </button>
            </div>
            <pre className="code-block">{shortcutEndpoint}</pre>
          </div>

          <div>
            <div className="field-label" style={{ marginBottom: '4px' }}>
              <span>Headers</span>
              <button
                type="button"
                className="text-btn"
                style={{ fontSize: '11.5px', padding: 0 }}
                onClick={() =>
                  void copy(
                    'apikey',
                    supabaseConfig?.anonKey ?? 'YOUR_SUPABASE_ANON_KEY',
                    'API key'
                  )
                }
              >
                {copiedKey === 'apikey' ? <Check size={12} /> : <Copy size={12} />} Copy key
              </button>
            </div>
            <pre className="code-block">
              {`apikey: ${supabaseConfig?.anonKey ? supabaseConfig.anonKey.slice(0, 22) + '…' : 'YOUR_SUPABASE_ANON_KEY'}\nContent-Type: application/json`}
            </pre>
          </div>

          <div>
            <div className="field-label" style={{ marginBottom: '4px' }}>
              <span>JSON Body (replace Latitude / Longitude with Shortcut variables)</span>
              <button
                type="button"
                className="text-btn"
                style={{ fontSize: '11.5px', padding: 0 }}
                onClick={() => void copy('body', shortcutBody, 'Shortcut JSON body')}
              >
                {copiedKey === 'body' ? <Check size={12} /> : <Copy size={12} />} Copy
              </button>
            </div>
            <pre className="code-block">{shortcutBody}</pre>
          </div>
        </div>

        {/* Supabase Backend Info */}
        {session.mode === 'demo' && (
          <div className="settings-section">
            <h3 className="section-title">
              <Database size={13} /> Connect Real Backend
            </h3>
            <p className="helper-text">
              Currently running in Demo Mode. Paste your Supabase URL &amp; anon key to sync
              real iPhone &amp; Android devices.
            </p>
            <input
              className="text-input"
              placeholder="https://xxxxx.supabase.co"
              value={sbUrl}
              onChange={(e) => setSbUrl(e.target.value)}
            />
            <input
              className="text-input"
              placeholder="Supabase anon public key"
              value={sbKey}
              onChange={(e) => setSbKey(e.target.value)}
            />
            <button
              type="button"
              className="action-btn primary"
              onClick={() => {
                if (!sbUrl.trim().startsWith('https://') || sbKey.trim().length < 20) {
                  onToast('Please enter a valid Supabase URL and anon key.', 'warning');
                  return;
                }
                onSaveSupabaseConfig({ url: sbUrl.trim(), anonKey: sbKey.trim() });
                onToast('Supabase connected! Leave demo to create a live circle.', 'success');
              }}
            >
              Save Supabase Config
            </button>
          </div>
        )}

        {/* Leave Circle */}
        <div className="settings-section">
          <h3 className="section-title">
            <LogOut size={13} /> Circle
          </h3>
          {confirmLeave ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <p className="helper-text">
                Leave <strong>{session.circleName}</strong>? Your device will be removed from
                this circle.
              </p>
              <div className="detail-actions">
                <button
                  type="button"
                  className="action-btn danger"
                  onClick={() => void onLeaveCircle()}
                >
                  Confirm Leave
                </button>
                <button
                  type="button"
                  className="action-btn"
                  onClick={() => setConfirmLeave(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="action-btn danger"
              onClick={() => setConfirmLeave(true)}
            >
              <LogOut size={15} /> {session.mode === 'demo' ? 'Exit Demo Mode' : 'Leave Circle'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
