// Supabase Edge Function: send-push
// Sends Web Push notifications with Quick-Reply actions (Android) and
// deep-link quick-reply (iOS Home Screen PWA).
//
// Required Edge Function Secrets:
//   VAPID_PUBLIC_KEY
//   VAPID_PRIVATE_KEY
//   VAPID_SUBJECT  (e.g. "mailto:you@example.com")
//
// Deploy with:
//   supabase functions deploy send-push --no-verify-jwt

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const QUICK_REPLY_ACTIONS = [
  { action: 'status:Unterwegs 🚶', title: '🚶 Unterwegs' },
  { action: 'status:Gleich da ⚡', title: '⚡ Gleich da' },
  { action: 'status:Zuhause 🏠', title: '🏠 Zuhause' },
];

interface SendPushRequest {
  device_token: string;
  target_member_id: string;
  type: 'wave' | 'ping';
  emoji?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY');
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY');
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:nearus@example.com';

    if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Push secrets not configured' }),
        { status: 503, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    const body = (await req.json()) as SendPushRequest;
    if (!body?.device_token || !body?.target_member_id) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Missing required fields' }),
        { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);

    const { data: caller, error: callerErr } = await admin
      .from('members')
      .select('id, circle_id, display_name')
      .eq('device_token', body.device_token)
      .single();

    if (callerErr || !caller) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Invalid session' }),
        { status: 401, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    const { data: target, error: targetErr } = await admin
      .from('members')
      .select('id, circle_id, push_subscription')
      .eq('id', body.target_member_id)
      .eq('circle_id', caller.circle_id)
      .single();

    if (targetErr || !target) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Target member not found' }),
        { status: 404, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    if (!target.push_subscription) {
      return new Response(
        JSON.stringify({ ok: true, sent: false, reason: 'no_subscription' }),
        { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    const emoji = (body.emoji ?? '👋').slice(0, 8);
    const isWave = body.type === 'wave';

    const payload = JSON.stringify({
      title: isWave ? `${emoji} ${caller.display_name}` : `📍 ${caller.display_name}`,
      body: isWave
        ? `hat dich angestupst — antworte direkt mit deinem Status`
        : `fragt nach deinem aktuellen Standort`,
      tag: isWave ? `wave-${caller.id}` : `ping-${caller.id}`,
      type: body.type,
      emoji,
      from: caller.display_name,
      actions: QUICK_REPLY_ACTIONS,
    });

    try {
      await webpush.sendNotification(target.push_subscription, payload, {
        TTL: 60 * 60,
        urgency: 'high',
      });
    } catch (pushErr) {
      const statusCode = (pushErr as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await admin
          .from('members')
          .update({ push_subscription: null })
          .eq('id', target.id);
      }
      return new Response(
        JSON.stringify({ ok: true, sent: false, statusCode }),
        { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ ok: true, sent: true }),
      { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Unknown error' }),
      { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  }
});
