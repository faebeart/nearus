import { useState } from 'react';
import { Check, LocateFixed, Search, X } from 'lucide-react';
import { PLACE_PRESETS, type CircleMember, type DraftPlace } from '../types';
import { forwardGeocode } from '../lib/geo';

interface PlacePickerSheetProps {
  draft: DraftPlace;
  self: CircleMember | undefined;
  onChange: (next: DraftPlace) => void;
  onFocusCoords: (lat: number, lng: number) => void;
  onSave: () => Promise<void>;
  onCancel: () => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function PlacePickerSheet({
  draft,
  self,
  onChange,
  onFocusCoords,
  onSave,
  onCancel,
  onToast,
}: PlacePickerSheetProps) {
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSearch = async () => {
    if (address.trim().length < 3) {
      onToast('Gib eine Adresse oder Stadt ein.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const found = await forwardGeocode(address);
      if (!found) {
        onToast('Adresse nicht gefunden.', 'warning');
        return;
      }
      onChange({ ...draft, lat: found.lat, lng: found.lng });
      onFocusCoords(found.lat, found.lng);
    } finally {
      setBusy(false);
    }
  };

  const handleUseMyLocation = () => {
    if (self && self.lat !== null && self.lng !== null) {
      onChange({ ...draft, lat: self.lat, lng: self.lng });
      onFocusCoords(self.lat, self.lng);
      return;
    }
    if (!navigator.geolocation) {
      onToast('GPS nicht verfügbar.', 'error');
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onChange({ ...draft, lat: pos.coords.latitude, lng: pos.coords.longitude });
        onFocusCoords(pos.coords.latitude, pos.coords.longitude);
        setBusy(false);
      },
      () => {
        onToast('Standort konnte nicht abgerufen werden.', 'error');
        setBusy(false);
      },
      { enableHighAccuracy: true, timeout: 12_000 }
    );
  };

  const handleSaveClick = async () => {
    if (!draft.name.trim()) {
      onToast('Bitte gib dem Ort einen Namen.', 'warning');
      return;
    }
    setBusy(true);
    try {
      await onSave();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ort konnte nicht gespeichert werden.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="people-sheet place-picker-sheet expanded" aria-label="Ort auf Karte platzieren">
      <div className="picker-header">
        <div>
          <div className="sheet-title" style={{ fontSize: '16px' }}>
            Ort auf Karte platzieren
          </div>
          <div className="helper-text" style={{ fontSize: '12px' }}>
            Tippe auf die Karte oder ziehe den Pin — Radius ist live sichtbar
          </div>
        </div>
        <button type="button" className="icon-close" onClick={onCancel} aria-label="Abbrechen">
          <X size={17} />
        </button>
      </div>

      <div className="sheet-body" style={{ gap: '10px' }}>
        <div className="preset-row">
          {PLACE_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              className={`preset-chip ${draft.name === preset.name ? 'active' : ''}`}
              onClick={() =>
                onChange({
                  ...draft,
                  name: preset.name,
                  emoji: preset.emoji,
                  personal: preset.personal,
                })
              }
            >
              {preset.emoji} {preset.name}
            </button>
          ))}
        </div>

        <div className="code-input-row">
          <input
            className="text-input"
            style={{ width: '54px', textAlign: 'center', fontSize: '18px', padding: '9px 6px' }}
            value={draft.emoji}
            onChange={(e) => onChange({ ...draft, emoji: e.target.value.slice(0, 4) })}
            aria-label="Ort Emoji"
          />
          <input
            className="text-input"
            style={{ padding: '9px 12px' }}
            placeholder="Ortsname (z. B. Zuhause)"
            value={draft.name}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
            maxLength={40}
          />
        </div>

        <div className="code-input-row">
          <input
            className="text-input"
            style={{ padding: '9px 12px' }}
            placeholder="Adresse suchen…"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSearch();
              }
            }}
          />
          <button
            type="button"
            className="action-btn"
            style={{ padding: '0 12px', flexShrink: 0 }}
            onClick={() => void handleSearch()}
            disabled={busy}
            aria-label="Adresse suchen"
          >
            <Search size={15} />
          </button>
          <button
            type="button"
            className="action-btn"
            style={{ padding: '0 12px', flexShrink: 0 }}
            onClick={handleUseMyLocation}
            disabled={busy}
            aria-label="Mein Standort"
            title="Mein Standort"
          >
            <LocateFixed size={15} />
          </button>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="picker-radius">
            <span>Erkennungs-Radius</span>
            <span>{draft.radiusM} m</span>
          </label>
          <input
            id="picker-radius"
            type="range"
            min={60}
            max={300}
            step={10}
            value={draft.radiusM}
            onChange={(e) => onChange({ ...draft, radiusM: Number(e.target.value) })}
          />
        </div>

        <div className="toggle-row">
          <span className="helper-text">
            {draft.personal
              ? 'Persönlich (für andere: „DeinName\'s Ort“)'
              : 'Geteilter Ort (für alle gleich)'}
          </span>
          <button
            type="button"
            className={`switch ${draft.personal ? 'on' : ''}`}
            onClick={() => onChange({ ...draft, personal: !draft.personal })}
            role="switch"
            aria-checked={draft.personal}
            aria-label="Persönlicher Ort"
          />
        </div>

        <div className="detail-actions">
          <button type="button" className="action-btn" onClick={onCancel} disabled={busy}>
            Abbrechen
          </button>
          <button
            type="button"
            className="action-btn primary"
            onClick={() => void handleSaveClick()}
            disabled={busy}
          >
            <Check size={15} /> {busy ? 'Speichere…' : 'Ort speichern'}
          </button>
        </div>
      </div>
    </section>
  );
}
