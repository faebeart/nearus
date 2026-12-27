import { useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  EyeOff,
  LogOut,
  MapPin,
  Plus,
  Smartphone,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import {
  AVATAR_COLORS,
  AVATAR_EMOJIS,
  type CircleMember,
  type SavedPlace,
  type Session,
  type SupabaseConfig,
} from '../types';
import { getPushDebugInfo, getVapidPublicKey, isPushSupported } from '../lib/push';
import {
  buildOwnTracksConfig,
  buildOwnTracksDeepLink,
  buildOwnTracksUrl,
  downloadOwnTracksFile,
  testOwnTracksEndpoint,
} from '../lib/owntracks';
import type { PwaInstallState } from '../hooks/usePwaInstall';

interface SettingsModalProps {
  session: Session;
  allSupabaseTokens: string[];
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
  onStartPlacePicker: () => void;
  onDeletePlace: (placeId: string) => Promise<void>;
  onTogglePush: (onStep?: (step: string) => void) => Promise<void>;
  onTestPush: () => Promise<void>;
  onAddCircle: () => void;
  onLeaveCircle: () => Promise<void>;
  onSaveSupabaseConfig: (config: SupabaseConfig) => void;
  onClose: () => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function SettingsModal({
  session,
  allSupabaseTokens,
  self,
  places,
  pushEnabled,
  supabaseConfig,
  pwa,
  onUpdateProfile,
  onStartPlacePicker,
  onDeletePlace,
  onTogglePush,
  onTestPush,
  onAddCircle,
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
  const [pushStep, setPushStep] = useState<string | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);
  const [otBusy, setOtBusy] = useState(false);
  const [otResult, setOtResult] = useState<{ ok: boolean; text: string } | null>(null);
  const pushDebug = getPushDebugInfo();

  const ownTracksUrl =
    supabaseConfig && allSupabaseTokens.length > 0
      ? buildOwnTracksUrl(supabaseConfig.url, allSupabaseTokens)
      : '';
  const ownTracksConfig = ownTracksUrl
    ? buildOwnTracksConfig({
        url: ownTracksUrl,
        displayName: self?.display_name,
        intervalSec: 1800,
      })
    : null;
  const ownTracksDeepLink = ownTracksConfig ? buildOwnTracksDeepLink(ownTracksConfig) : '';

  const handleTestOwnTracks = async () => {
    if (!ownTracksUrl) return;
    setOtBusy(true);
    setOtResult(null);
    try {
      const lat = self?.lat ?? 47.5596;
      const lng = self?.lng ?? 7.5886;
      const res = await testOwnTracksEndpoint(ownTracksUrl, lat, lng);
      if (res.ok) {
        const msg = `Verbunden! ${res.updated || 1} Circle aktualisiert.`;
        setOtResult({ ok: true, text: msg });
        onToast(msg, 'success');
      } else {
        const msg = res.error || 'Test fehlgeschlagen';
        setOtResult({ ok: false, text: msg });
        onToast(msg, 'error');
      }
    } finally {
      setOtBusy(false);
    }
  };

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

  const handlePushClick = async () => {
    setPushBusy(true);
    setPushStep('Starte…');
    setPushError(null);
    try {
      await onTogglePush((step) => setPushStep(step));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Push-Fehler';
      setPushError(message);
      onToast(message, 'error');
    } finally {
      setPushBusy(false);
      setPushStep(null);
    }
  };

  const handleForceReload = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      }
    } catch {
      // Ignore
    }
    window.location.reload();
  };

  const handleTestPushClick = async () => {
    setPushBusy(true);
    setPushError(null);
    try {
      await onTestPush();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Test fehlgeschlagen';
      setPushError(message);
      onToast(message, 'error');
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
          <h3 className="section-title">
            <MapPin size={13} /> Lieblingsorte
          </h3>

          {places.length === 0 && (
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

          <button
            type="button"
            className="action-btn primary"
            onClick={onStartPlacePicker}
          >
            <Plus size={15} /> Auf Karte hinzufügen
          </button>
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
            <>
              <div className="toggle-row">
                <div>
                  <div style={{ fontWeight: 650, fontSize: '14.5px' }}>
                    Wave &amp; Ping Push{' '}
                    {pushEnabled && (
                      <span style={{ color: 'var(--success)', fontSize: '12px' }}>· Aktiv ✓</span>
                    )}
                  </div>
                  <div className="helper-text">
                    {pushBusy
                      ? pushStep || 'Aktiviere Push-Benachrichtigungen…'
                      : 'Android: 3 Quick-Reply-Buttons direkt in der Mitteilung ohne App zu öffnen. iPhone: öffnet beim Tippen direkt die 1-Tap-Antwortleiste.'}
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
              {pushError && <div className="inline-error">{pushError}</div>}
              {pushEnabled && (
                <button
                  type="button"
                  className="secondary-cta"
                  disabled={pushBusy}
                  onClick={() => void handleTestPushClick()}
                >
                  <Bell size={14} /> Echten Server-Push testen
                </button>
              )}
              <div className="helper-text" style={{ fontSize: '11px', opacity: 0.72 }}>
                Build v13 · Erlaubnis: {pushDebug.permission} · SW:{' '}
                {pushDebug.hasSwController ? 'aktiv' : 'lädt'} · Key: {pushDebug.vapidLen} Zeichen
              </div>
            </>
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

        {/* 30-Min Background Sync via OwnTracks (Android & iPhone) */}
        <div className="settings-section">
          <h3 className="section-title">
            <Zap size={13} /> Hintergrund-Tracking (alle 30 Min)
          </h3>
          <p className="helper-text">
            Weil Browser geschlossene Web-Apps stoppen, nutzt NearUs die kostenlose
            Open-Source-App <strong>OwnTracks</strong> (~1–2 % Akku/Tag) — läuft auf{' '}
            <strong>iPhone &amp; Android</strong> leise im Hintergrund und schickt GPS + Akku
            alle 30 Min direkt in all deine Circles.
          </p>

          <div className="detail-actions">
            <a
              className="action-btn"
              href="https://play.google.com/store/apps/details?id=org.owntracks.android"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: '12.5px', padding: '9px 10px' }}
            >
              <ExternalLink size={14} /> Android (Play)
            </a>
            <a
              className="action-btn"
              href="https://apps.apple.com/app/owntracks/id692424691"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: '12.5px', padding: '9px 10px' }}
            >
              <ExternalLink size={14} /> iPhone (App Store)
            </a>
          </div>

          {session.mode === 'demo' || !ownTracksConfig ? (
            <p className="helper-text">
              Verfügbar, sobald du in einem Live-Circle (Supabase) bist.
            </p>
          ) : (
            <>
              <a className="action-btn primary" href={ownTracksDeepLink}>
                <Zap size={15} /> Direkt in OwnTracks einrichten (1-Tap)
              </a>

              <div className="detail-actions">
                <button
                  type="button"
                  className="action-btn"
                  style={{ fontSize: '12.5px', padding: '9px 10px' }}
                  onClick={() => {
                    downloadOwnTracksFile(ownTracksConfig);
                    onToast('nearus-owntracks.otrc heruntergeladen!', 'success');
                  }}
                >
                  <Download size={14} /> Config (.otrc)
                </button>
                <button
                  type="button"
                  className="action-btn"
                  style={{ fontSize: '12.5px', padding: '9px 10px' }}
                  onClick={() => void copy('ot-url', ownTracksUrl, 'OwnTracks URL')}
                >
                  {copiedKey === 'ot-url' ? <Check size={14} /> : <Copy size={14} />} URL kopieren
                </button>
              </div>

              <button
                type="button"
                className="secondary-cta"
                disabled={otBusy}
                onClick={() => void handleTestOwnTracks()}
              >
                {otBusy ? 'Teste Verbindung…' : 'Verbindung testen'}
              </button>

              {otResult && (
                <div
                  className={otResult.ok ? 'home-picked-pill' : 'inline-error'}
                  style={{ fontSize: '12px' }}
                >
                  {otResult.ok ? `✓ ${otResult.text}` : otResult.text}
                </div>
              )}

              <p className="helper-text" style={{ fontSize: '11.5px' }}>
                In OwnTracks erlauben: <strong>iPhone</strong> → Standort „Immer“.{' '}
                <strong>Android</strong> → Standort „Immer zulassen“ + Akku-Optimierung aus.
              </p>
            </>
          )}

          <details style={{ marginTop: '4px' }}>
            <summary
              className="helper-text"
              style={{ cursor: 'pointer', fontWeight: 650, color: 'var(--accent)' }}
            >
              Alternative ohne Extra-App: Apple Shortcuts (iPhone)
            </summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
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
                  <span>JSON Body</span>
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
          </details>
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

        {/* Circle Management */}
        <div className="settings-section">
          <h3 className="section-title">
            <LogOut size={13} /> Circle
          </h3>
          <button
            type="button"
            className="action-btn primary"
            onClick={onAddCircle}
          >
            <Plus size={15} /> Neuen Circle hinzufügen
          </button>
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

        <button
          type="button"
          className="secondary-cta"
          onClick={() => void handleForceReload()}
        >
          App aktualisieren / neu laden (v13)
        </button>
      </div>
    </div>
  );
}
