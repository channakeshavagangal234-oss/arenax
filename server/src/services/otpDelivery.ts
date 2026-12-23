/**
 * Sends OTP codes by email or mobile.
 *
 * Providers are chosen from environment variables:
 *   Email    : RESEND_API_KEY or SENDGRID_API_KEY (EMAIL_FROM for the sender)
 *   WhatsApp : META_WHATSAPP_TOKEN + META_WHATSAPP_PHONE_NUMBER_ID (template with one variable {{1}} = code)
 *              or TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_WHATSAPP_FROM (whatsapp:+...)
 *   SMS      : TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM, or MSG91_AUTH_KEY + MSG91_TEMPLATE_ID
 *
 * In local development, when no provider is set, the code is written to the SERVER log only.
 * Production never falls back: it returns an error so a code can never leak to a client.
 */
import { config, isProd } from '../env.js';
import { HttpError } from '../http.js';

export type OtpChannel = 'EMAIL' | 'MOBILE';

export interface OtpMessage {
  channel: OtpChannel;
  destination: string;
  code: string;
  purpose: string;
}

export interface DeliveryResult {
  delivered: boolean;
  provider: string;
}

let devSink: ((message: OtpMessage) => void) | null = null;

/** Test hook. Only used when the development logger is active (never in production). */
export function setDevOtpSink(sink: ((message: OtpMessage) => void) | null): void {
  devSink = sink;
}

function messageText(message: OtpMessage): string {
  return `Your ArenaX ${message.purpose.toLowerCase()} code is ${message.code}. It is valid for ${config.otpExpiryMinutes} minutes. Do not share this code with anyone.`;
}

async function post(url: string, headers: Record<string, string>, body: string): Promise<Response> {
  const response = await fetch(url, { method: 'POST', headers, body });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Provider answered ${response.status}: ${text.slice(0, 200)}`);
  }
  return response;
}

async function sendEmail(message: OtpMessage): Promise<DeliveryResult> {
  if (config.resend.apiKey) {
    const from = config.resend.from || 'ArenaX <onboarding@resend.dev>';
    await post(
      'https://api.resend.com/emails',
      { Authorization: `Bearer ${config.resend.apiKey}`, 'Content-Type': 'application/json' },
      JSON.stringify({ from, to: [message.destination], subject: 'Your ArenaX verification code', text: messageText(message) }),
    );
    return { delivered: true, provider: 'resend' };
  }
  if (config.sendgrid.apiKey) {
    await post(
      'https://api.sendgrid.com/v3/mail/send',
      { Authorization: `Bearer ${config.sendgrid.apiKey}`, 'Content-Type': 'application/json' },
      JSON.stringify({
        personalizations: [{ to: [{ email: message.destination }] }],
        from: { email: config.sendgrid.from || 'no-reply@arenax.app', name: 'ArenaX' },
        subject: 'Your ArenaX verification code',
        content: [{ type: 'text/plain', value: messageText(message) }],
      }),
    );
    return { delivered: true, provider: 'sendgrid' };
  }
  throw new HttpError(503, 'Email delivery is not configured. Set RESEND_API_KEY or SENDGRID_API_KEY on the server.');
}

async function sendTwilio(message: OtpMessage): Promise<DeliveryResult> {
  const { accountSid, authToken, from, whatsappFrom } = config.twilio;
  if (!accountSid || !authToken) throw new Error('Twilio credentials are missing.');
  const useWhatsapp = message.channel === 'MOBILE' && Boolean(whatsappFrom);
  const sender = useWhatsapp ? whatsappFrom : from;
  if (!sender) throw new Error('Twilio sender number is missing.');
  const to = useWhatsapp && !message.destination.startsWith('whatsapp:') ? `whatsapp:${message.destination}` : message.destination;
  const form = new URLSearchParams({ To: to, From: sender, Body: messageText(message) });
  await post(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
    {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    form.toString(),
  );
  return { delivered: true, provider: useWhatsapp ? 'twilio-whatsapp' : 'twilio-sms' };
}

async function sendMetaWhatsapp(message: OtpMessage): Promise<DeliveryResult> {
  const { token, phoneNumberId, templateName } = config.metaWhatsapp;
  if (!token || !phoneNumberId) throw new Error('Meta WhatsApp credentials are missing.');
  const to = message.destination.replace(/\D/g, '');
  await post(
    `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`,
    { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: 'en' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: message.code }] }],
      },
    }),
  );
  return { delivered: true, provider: 'meta-whatsapp' };
}

async function sendMsg91(message: OtpMessage): Promise<DeliveryResult> {
  const { authKey, templateId } = config.msg91;
  if (!authKey || !templateId) throw new Error('MSG91 credentials are missing.');
  await post(
    'https://control.msg91.com/api/v5/flow/',
    { authkey: authKey, 'Content-Type': 'application/json' },
    JSON.stringify({
      template_id: templateId,
      short_url: '0',
      recipients: [{ mobiles: message.destination.replace(/\D/g, ''), OTP: message.code }],
    }),
  );
  return { delivered: true, provider: 'msg91' };
}

async function sendMobile(message: OtpMessage): Promise<DeliveryResult> {
  const metaReady = Boolean(config.metaWhatsapp.token && config.metaWhatsapp.phoneNumberId);
  const twilioReady = Boolean(config.twilio.accountSid && config.twilio.authToken);
  if (metaReady) return sendMetaWhatsapp(message);
  if (twilioReady && (config.twilio.whatsappFrom || config.twilio.from)) return sendTwilio(message);
  if (config.msg91.authKey && config.msg91.templateId) return sendMsg91(message);
  throw new HttpError(
    503,
    'SMS or WhatsApp delivery is not configured. Set TWILIO_* or MSG91_* or META_WHATSAPP_* on the server.',
  );
}

export function deliveryStatus(): Record<string, boolean> {
  return {
    resend: Boolean(config.resend.apiKey),
    sendgrid: Boolean(config.sendgrid.apiKey),
    twilio: Boolean(config.twilio.accountSid && config.twilio.authToken && config.twilio.from),
    twilioWhatsapp: Boolean(config.twilio.accountSid && config.twilio.authToken && config.twilio.whatsappFrom),
    msg91: Boolean(config.msg91.authKey && config.msg91.templateId),
    metaWhatsapp: Boolean(config.metaWhatsapp.token && config.metaWhatsapp.phoneNumberId),
  };
}

export async function deliverOtp(message: OtpMessage): Promise<DeliveryResult> {
  const emailReady = Boolean(config.resend.apiKey || config.sendgrid.apiKey);
  const mobileReady = Boolean(
    (config.metaWhatsapp.token && config.metaWhatsapp.phoneNumberId) ||
      (config.twilio.accountSid && config.twilio.authToken && (config.twilio.from || config.twilio.whatsappFrom)) ||
      (config.msg91.authKey && config.msg91.templateId),
  );
  const providerReady = message.channel === 'EMAIL' ? emailReady : mobileReady;

  if (!providerReady) {
    if (!isProd) {
      // Local development only: the code goes to the server log, never to the browser.
      // eslint-disable-next-line no-console
      console.info(`[arenax][dev-otp] ${message.channel} ${message.destination} (${message.purpose}): ${message.code}`);
      devSink?.(message);
      return { delivered: false, provider: 'development-log' };
    }
    throw message.channel === 'EMAIL'
      ? new HttpError(503, 'Email delivery is not configured on this server.')
      : new HttpError(503, 'SMS or WhatsApp delivery is not configured on this server.');
  }

  try {
    return message.channel === 'EMAIL' ? await sendEmail(message) : await sendMobile(message);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // eslint-disable-next-line no-console
    console.error('[arenax] OTP delivery failed:', error instanceof Error ? error.message : error);
    throw new HttpError(502, 'Could not send the verification code. Try again in a moment.');
  }
}
