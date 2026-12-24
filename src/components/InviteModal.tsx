import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Share2, X } from 'lucide-react';
import type { Session } from '../types';
import { buildInviteLink } from '../lib/invite';

interface InviteModalProps {
  session: Session;
  onClose: () => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function InviteModal({ session, onClose, onToast }: InviteModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const inviteCode = session.inviteCode ?? '';
  const inviteLink = inviteCode ? buildInviteLink(inviteCode) : '';

  useEffect(() => {
    if (!inviteLink) return;
    let active = true;
    QRCode.toDataURL(inviteLink, {
      width: 392,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [inviteLink]);

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
      onToast(type === 'code' ? 'Secret code copied!' : 'Invite link copied!', 'success');
    } catch {
      onToast('Could not copy automatically. Long-press to copy.', 'warning');
    }
  };

  const handleShare = async () => {
    if (!inviteLink) return;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Join "${session.circleName}" on NearUs`,
          text: `Join my private NearUs location circle using secret code: ${inviteCode}`,
          url: inviteLink,
        });
        return;
      } catch {
        // User cancelled or share failed — fall back to clipboard
      }
    }
    await copyText(inviteLink, 'link');
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Invite Your Friend</h2>
          <button type="button" className="icon-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {session.mode === 'demo' && (
          <div className="setup-banner">
            <strong>Demo Mode:</strong> To connect two real phones (iPhone + Android), link a
            free Supabase project in Settings first.
          </div>
        )}

        {inviteCode ? (
          <>
            <p className="helper-text">
              Send this link or let your friend scan the QR code with their iPhone or Android
              camera. They&apos;ll join <strong>{session.circleName}</strong> automatically.
            </p>

            {qrUrl && (
              <div className="qr-card">
                <img src={qrUrl} alt="QR code to join circle" />
                <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569' }}>
                  Scan with iPhone or Android Camera
                </span>
              </div>
            )}

            <div className="secret-code-box">
              <div>
                <div className="stat-label">Secret Code</div>
                <div className="secret-code-text">{inviteCode}</div>
              </div>
              <button
                type="button"
                className="action-btn"
                style={{ padding: '8px 12px' }}
                onClick={() => void copyText(inviteCode, 'code')}
              >
                {copiedCode ? <Check size={15} /> : <Copy size={15} />}
                {copiedCode ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="detail-actions">
              <button type="button" className="action-btn primary" onClick={() => void handleShare()}>
                <Share2 size={15} /> Share Link
              </button>
              <button
                type="button"
                className="action-btn"
                onClick={() => void copyText(inviteLink, 'link')}
              >
                {copiedLink ? <Check size={15} /> : <Copy size={15} />}
                {copiedLink ? 'Copied' : 'Copy Link'}
              </button>
            </div>
          </>
        ) : (
          <p className="helper-text">
            You joined this circle using an invite code. Ask the person who created{' '}
            <strong>{session.circleName}</strong> to share the code again to invite another
            device (for security, we only store a SHA-256 hash of the code on the server).
          </p>
        )}
      </div>
    </div>
  );
}
