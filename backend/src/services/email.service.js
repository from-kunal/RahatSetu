const GMAIL_API_TIMEOUT_MS = 5000;

const requestJson = async (url, options, action) => {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(GMAIL_API_TIMEOUT_MS),
    });
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw new Error(`Google ${action} request timed out`);
    }
    throw new Error(`Could not reach Google ${action}: ${err.message}`);
  }

  const body = await response.json();
  if (!response.ok) {
    const detail = body.error_description || body.error?.message || body.error || `HTTP ${response.status}`;
    throw new Error(`Google ${action} failed: ${detail}`);
  }
  return body;
};

const getAccessToken = async () => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN || !process.env.GOOGLE_USER) {
    throw new Error('Email is not configured. Set GOOGLE_USER, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN.');
  }

  const body = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    refresh_token: GOOGLE_REFRESH_TOKEN,
    grant_type: 'refresh_token',
  });
  const token = await requestJson(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    },
    'OAuth token refresh'
  );
  if (!token.access_token) throw new Error('Google OAuth token response did not contain an access token');
  return token.access_token;
};

const encodeHeader = (value, name) => {
  const text = String(value);
  if (/[\r\n]/.test(text)) throw new Error(`Invalid ${name} email header`);
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
};

const validateHeaderValue = (value, name) => {
  const text = String(value);
  if (/[\r\n]/.test(text)) throw new Error(`Invalid ${name} email header`);
  return text;
};

const encodeBody = (text) =>
  (Buffer.from(String(text || ''), 'utf8').toString('base64').match(/.{1,76}/g) || []).join('\r\n');

const sendViaGmailApi = async (message) => {
  const accessToken = await getAccessToken();
  const boundary = `rahatsetu_${require('crypto').randomBytes(12).toString('hex')}`;
  const rawMessage = [
    `To: ${validateHeaderValue(message.to, 'recipient')}`,
    `From: ${validateHeaderValue(message.from, 'sender')}`,
    `Subject: ${encodeHeader(message.subject, 'subject')}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBody(message.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBody(message.html),
    `--${boundary}--`,
    '',
  ].join('\r\n');

  return requestJson(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: Buffer.from(rawMessage, 'utf8').toString('base64url') }),
    },
    'Gmail send'
  );
};

const sendMail = async (message) => {
  if (process.env.NODE_ENV === 'test') {
    global.__RAHAT_TEST_EMAILS = global.__RAHAT_TEST_EMAILS || [];
    global.__RAHAT_TEST_EMAILS.push(message);
    return { messageId: 'test-email-not-sent' };
  }
  return sendViaGmailApi(message);
};

const sendOtpEmail = async (to, otp) => {
  return sendMail({
    from: `"RahatSetu" <${process.env.GOOGLE_USER}>`,
    to,
    subject: 'RahatSetu verification code',
    text: `Your RahatSetu OTP is ${otp}. It expires in 10 minutes.`,
    html: `
      <div style="font-family:Arial,sans-serif">
        <h2>RahatSetu - OTP verification</h2>
        <p>Your verification code is:</p>
        <div style="font-size:28px;font-weight:bold;letter-spacing:6px">${otp}</div>
        <p>This code expires in 10 minutes.</p>
      </div>
    `,
  });
};

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return entities[char];
  });

const sendDeliveryEmail = async ({ to, reporterName, houseId, item, qty, unit, deliveredAt }) => {
  const goods = `${qty} ${unit} ${item}`;
  const deliveredTime = new Date(deliveredAt).toLocaleString();
  return sendMail({
    from: `"RahatSetu" <${process.env.GOOGLE_USER}>`,
    to,
    subject: `RahatSetu relief delivered for ${houseId}`,
    text: `Hello ${reporterName},\n\nThe relief for household ${houseId} has been delivered.\n\nGoods received: ${goods}\nDelivered at: ${deliveredTime}\n\n- RahatSetu`,
    html: `
      <div style="font-family:Arial,sans-serif">
        <h2>RahatSetu relief delivery confirmed</h2>
        <p>Hello ${escapeHtml(reporterName)},</p>
        <p>The relief requested for household <strong>${escapeHtml(houseId)}</strong> has been delivered.</p>
        <p><strong>Goods received:</strong> ${escapeHtml(goods)}</p>
        <p><strong>Delivered at:</strong> ${escapeHtml(deliveredTime)}</p>
        <p>- RahatSetu</p>
      </div>
    `,
  });
};

module.exports = { sendOtpEmail, sendDeliveryEmail };
