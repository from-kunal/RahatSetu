const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    type: 'OAuth2',
    user: process.env.GOOGLE_USER,
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    refreshToken: process.env.GOOGLE_REFRESH_TOKEN,
  },
});

const sendMail = async (message) => {
  if (process.env.NODE_ENV === 'test') {
    global.__RAHAT_TEST_EMAILS = global.__RAHAT_TEST_EMAILS || [];
    global.__RAHAT_TEST_EMAILS.push(message);
    return { messageId: 'test-email-not-sent' };
  }
  return transporter.sendMail(message);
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
