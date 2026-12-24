import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Database,
  Home,
  LocateFixed,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  AVATAR_COLORS,
  AVATAR_EMOJIS,
  type HomePlaceInput,
  type Platform,
  type SupabaseConfig,
} from '../types';
import { detectPlatform, forwardGeocode } from '../lib/geo';
import { generateInviteCode, getInviteCodeFromUrl, normalizeInviteCode } from '../lib/invite';
import { MiniMapPicker } from './MiniMapPicker';

interface OnboardingProps {
  supabaseConfigured: boolean;
  configSource: 'env' | 'local' | 'none';
  onCreateCircle: (params: {
    circleName: string;
    inviteCode: string;
    displayName: string;
    avatarEmoji: string;
    avatarColor: string;
    platform: Platform;
    homePlace?: HomePlaceInput | null;
  }) => Promise<void>;
  onJoinCircle: (params: {
    inviteCode: string;
    displayName: string;
    avatarEmoji: string;
    avatarColor: string;
    platform: Platform;
    homePlace?: HomePlaceInput | null;
  }) => Promise<void>;
  onStartDemo: (params: {
    displayName: string;
    avatarEmoji: string;
    avatarColor: string;
    platform: Platform;
    homePlace?: HomePlaceInput | null;
  }) => void;
  onSaveSupabaseConfig: (config: SupabaseConfig) => void;
  onCancel?: () => void;
}

export function Onboarding({
  supabaseConfigured,
  configSource,
  onCreateCircle,
  onJoinCircle,
  onStartDemo,
  onSaveSupabaseConfig,
  onCancel,
}: OnboardingProps) {
  const urlCode = getInviteCodeFromUrl();
  const [tab, setTab] = useState<'create' | 'join'>(urlCode ? 'join' : 'create');
  const [circleName, setCircleName] = useState('Us Two');
  const [inviteCode, setInviteCode] = useState(urlCode ?? generateInviteCode());
  const [displayName, setDisplayName] = useState('');
  const [avatarEmoji, setAvatarEmoji] = useState(AVATAR_EMOJIS[0]);
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [platform] = useState<Platform>(() => detectPlatform());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Optional Home setup
  const [homeOpen, setHomeOpen] = useState(false);
  const [homeQuery, setHomeQuery] = useState('');
  const [homePlace, setHomePlace] = useState<HomePlaceInput | null>(null);
  const [homeBusy, setHomeBusy] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);

  const [showConfig, setShowConfig] = useState(false);
  const [sbUrl, setSbUrl] = useState('');
  const [sbKey, setSbKey] = useState('');

  const handleFindHomeAddress = async () => {
    setHomeError(null);
    if (homeQuery.trim().length < 3) {
      setHomeError('Bitte gib eine Adresse oder Stadt ein.');
      return;
    }
    setHomeBusy(true);
    try {
      const result = await forwardGeocode(homeQuery);
      if (!result) {
        setHomeError('Adresse nicht gefunden. Versuche Straße + Stadt.');
        return;
      }
      setHomePlace(result);
    } finally {
      setHomeBusy(false);
    }
  };

  const handleUseCurrentGps = () => {
    setHomeError(null);
    if (!navigator.geolocation) {
      setHomeError('GPS wird von diesem Browser nicht unterstützt.');
      return;
    }
    setHomeBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setHomePlace({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Aktueller Standort',
        });
        setHomeBusy(false);
      },
      () => {
        setHomeError('Standort konnte nicht abgerufen werden.');
        setHomeBusy(false);
      },
      { enableHighAccuracy: true, timeout: 12_000 }
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!displayName.trim()) {
      setError('Please enter your name so your friend knows who you are.');
      return;
    }

    const normalized = normalizeInviteCode(inviteCode);
    if (normalized.length < 6) {
      setError('Secret invite code must be at least 6 characters.');
      return;
    }

    if (!supabaseConfigured) {
      setError('Connect a free Supabase project first, or tap "Try Interactive Demo" below.');
      return;
    }

    setBusy(true);
    try {
      if (tab === 'create') {
        await onCreateCircle({
          circleName: circleName.trim() || 'Our Circle',
          inviteCode: normalized,
          displayName: displayName.trim(),
          avatarEmoji,
          avatarColor,
          platform,
          homePlace,
        });
      } else {
        await onJoinCircle({
          inviteCode: normalized,
          displayName: displayName.trim(),
          avatarEmoji,
          avatarColor,
          platform,
          homePlace,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveConfig = (e: FormEvent) => {
    e.preventDefault();
    const url = sbUrl.trim();
    const anonKey = sbKey.trim();
    if (!url.startsWith('https://') || anonKey.length < 20) {
      setError('Enter a valid Supabase Project URL (https://...) and anon public key.');
      return;
    }
    onSaveSupabaseConfig({ url, anonKey });
    setShowConfig(false);
    setError(null);
  };

  return (
    <div className="onboarding-page">
      <div className="onboarding-card">
        {onCancel && (
          <button
            type="button"
            className="text-btn onboarding-back-btn"
            onClick={onCancel}
          >
            <ArrowLeft size={16} /> Zurück zur Karte
          </button>
        )}
        <div className="onboarding-hero">
          <img
            src="./icons/icon-192.png"
            alt="NearUs icon"
            className="app-icon-preview"
          />
          <h1 className="onboarding-title">NearUs</h1>
          <p className="onboarding-subtitle">
            Find My-style live location sharing between <strong>iPhone</strong> &amp;{' '}
            <strong>Android</strong> in a private circle. No accounts needed.
          </p>
        </div>

        {!supabaseConfigured && !showConfig && (
          <div className="setup-banner">
            <div>
              <strong>Preview mode:</strong> No Supabase backend is linked yet. Try the
              interactive demo right now, or paste your free Supabase URL &amp; anon key.
            </div>
            <div className="setup-banner-actions">
              <button
                type="button"
                className="action-btn primary"
                style={{ flex: 1, padding: '8px 10px', fontSize: '12.5px' }}
                onClick={() =>
                  onStartDemo({
                    displayName: displayName.trim() || 'You',
                    avatarEmoji,
                    avatarColor,
                    platform,
                    homePlace,
                  })
                }
              >
                <Sparkles size={14} /> Try Interactive Demo
              </button>
              <button
                type="button"
                className="action-btn"
                style={{ padding: '8px 11px', fontSize: '12.5px' }}
                onClick={() => setShowConfig(true)}
              >
                <Database size={14} /> Connect
              </button>
            </div>
          </div>
        )}

        {showConfig ? (
          <form className="form-stack" onSubmit={handleSaveConfig}>
            <div className="field">
              <label className="field-label" htmlFor="sb-url">
                Supabase Project URL
              </label>
              <input
                id="sb-url"
                className="text-input"
                placeholder="https://xxxxx.supabase.co"
                value={sbUrl}
                onChange={(e) => setSbUrl(e.target.value)}
                autoComplete="off"
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="sb-key">
                Supabase Anon Public Key
              </label>
              <input
                id="sb-key"
                className="text-input"
                placeholder="sb_publishable_..."
                value={sbKey}
                onChange={(e) => setSbKey(e.target.value)}
                autoComplete="off"
              />
            </div>
            <p className="helper-text">
              Run <code>supabase/schema.sql</code> once in your Supabase SQL Editor, then paste
              your keys from Project Settings &rarr; API.
            </p>
            {error && <div className="inline-error">{error}</div>}
            <button type="submit" className="primary-cta">
              Save Connection
            </button>
            <button
              type="button"
              className="secondary-cta"
              onClick={() => {
                setShowConfig(false);
                setError(null);
              }}
            >
              Back
            </button>
          </form>
        ) : (
          <>
            <div className="segmented" role="tablist" aria-label="Circle mode">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'create'}
                className={tab === 'create' ? 'active' : ''}
                onClick={() => {
                  setTab('create');
                  setError(null);
                }}
              >
                Create Circle
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'join'}
                className={tab === 'join' ? 'active' : ''}
                onClick={() => {
                  setTab('join');
                  setError(null);
                }}
              >
                Join Circle
              </button>
            </div>

            <form className="form-stack" onSubmit={handleSubmit}>
              {tab === 'create' && (
                <div className="field">
                  <label className="field-label" htmlFor="circle-name">
                    Circle Name
                  </label>
                  <input
                    id="circle-name"
                    className="text-input"
                    placeholder="e.g. Us Two, Weekend Trip"
                    value={circleName}
                    onChange={(e) => setCircleName(e.target.value)}
                    maxLength={60}
                  />
                </div>
              )}

              <div className="field">
                <label className="field-label" htmlFor="invite-code">
                  <span>Secret Invite Code</span>
                  {tab === 'create' && (
                    <button
                      type="button"
                      className="text-btn"
                      style={{ padding: 0, fontSize: '12px' }}
                      onClick={() => setInviteCode(generateInviteCode())}
                    >
                      <RefreshCw size={12} /> New code
                    </button>
                  )}
                </label>
                <div className="code-input-row">
                  <input
                    id="invite-code"
                    className="text-input"
                    placeholder="NEAR-XXXX-XXXX"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                </div>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="display-name">
                  <span>Your Name</span>
                  <span>
                    Detected: {platform === 'ios' ? 'iPhone' : platform === 'android' ? 'Android' : 'Web'}
                  </span>
                </label>
                <input
                  id="display-name"
                  className="text-input"
                  placeholder="e.g. Fabian"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={40}
                />
              </div>

              <div className="field">
                <span className="field-label">Pick an Emoji</span>
                <div className="emoji-grid">
                  {AVATAR_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className={`emoji-choice ${avatarEmoji === emoji ? 'selected' : ''}`}
                      onClick={() => setAvatarEmoji(emoji)}
                      aria-label={`Choose ${emoji}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <span className="field-label">Pin Color</span>
                <div className="color-row">
                  {AVATAR_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`color-dot ${avatarColor === color ? 'selected' : ''}`}
                      style={{ background: color }}
                      onClick={() => setAvatarColor(color)}
                      aria-label={`Choose color ${color}`}
                    />
                  ))}
                </div>
              </div>

              {/* Optional Home location setup */}
              <div className="optional-home-box">
                <button
                  type="button"
                  className="optional-home-toggle"
                  onClick={() => setHomeOpen((o) => !o)}
                  aria-expanded={homeOpen}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <Home size={15} />
                    <span>
                      {homePlace ? `🏠 Zuhause gesetzt` : 'Zuhause angeben (optional)'}
                    </span>
                  </span>
                  {homeOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>

                {homeOpen && (
                  <div className="optional-home-content">
                    <p className="helper-text">
                      Statt deiner Straße zeigt die App dann direkt <strong>🏠 Zuhause</strong>.
                      Du kannst das später jederzeit in den Einstellungen ändern.
                    </p>
                    <div className="code-input-row">
                      <input
                        className="text-input"
                        placeholder="Adresse oder Stadt…"
                        value={homeQuery}
                        onChange={(e) => setHomeQuery(e.target.value)}
                      />
                      <button
                        type="button"
                        className="action-btn"
                        style={{ padding: '0 13px', flexShrink: 0 }}
                        onClick={() => void handleFindHomeAddress()}
                        disabled={homeBusy}
                        aria-label="Adresse suchen"
                      >
                        <Search size={15} />
                      </button>
                    </div>
                    <button
                      type="button"
                      className="secondary-cta"
                      onClick={handleUseCurrentGps}
                      disabled={homeBusy}
                    >
                      <LocateFixed size={14} /> Aktuellen Standort nutzen
                    </button>
                    <MiniMapPicker value={homePlace} onChange={(next) => setHomePlace(next)} />
                    {homeError && <div className="inline-error">{homeError}</div>}
                    {homePlace && (
                      <div className="home-picked-pill">
                        <span>
                          🏠 {homePlace.label || `${homePlace.lat.toFixed(4)}, ${homePlace.lng.toFixed(4)}`}
                        </span>
                        <button
                          type="button"
                          className="text-btn"
                          style={{ padding: 0, fontSize: '12px' }}
                          onClick={() => setHomePlace(null)}
                        >
                          Entfernen
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {error && <div className="inline-error">{error}</div>}

              <button type="submit" className="primary-cta" disabled={busy}>
                {busy
                  ? 'Connecting…'
                  : tab === 'create'
                    ? 'Create Private Circle'
                    : 'Join Circle'}
                <ArrowRight size={17} />
              </button>

              {supabaseConfigured && (
                <button
                  type="button"
                  className="secondary-cta"
                  onClick={() =>
                    onStartDemo({
                      displayName: displayName.trim() || 'You',
                      avatarEmoji,
                      avatarColor,
                      platform,
                      homePlace,
                    })
                  }
                >
                  <Sparkles size={14} /> Try Interactive Demo
                </button>
              )}
            </form>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                fontSize: '12px',
                color: 'var(--text-tertiary)',
              }}
            >
              <ShieldCheck size={14} />
              <span>
                {configSource === 'local'
                  ? 'Using custom Supabase connection · Invite code hashed'
                  : 'Private circle · Invite code hashed with SHA-256'}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
