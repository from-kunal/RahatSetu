const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('./middleware/auth');
const User = require('./models/User');

let io = null;

// Everything a non-admin socket is allowed to see about a need.
// No name, phone, GPS coordinates, tole, family size or vulnerability details.
const PUBLIC_NEED_FIELDS = [
  '_id',
  'houseId',
  'ward',
  'needType',
  'status',
  'urgency',
  'isSOS',
  'isPotentialDuplicate',
  'createdAt',
  'updatedAt',
  'deliveredAt',
];

/** Strip household PII before broadcasting a need to non-admin sockets (allow-list). */
const redact = (payload) => {
  if (!payload) return payload;
  const obj = typeof payload.toObject === 'function' ? payload.toObject() : payload;
  const out = {};
  PUBLIC_NEED_FIELDS.forEach((k) => {
    if (obj[k] !== undefined) out[k] = obj[k];
  });
  return out;
};

/**
 * Attaches Socket.io to the HTTP server.
 *
 * Sockets that present a wardAdmin JWT in handshake.auth.token join the "admins" room
 * and receive full needs (with name + phone + location). Everyone else joins "public"
 * and receives the allow-listed summary - enough to trigger a re-fetch of the PII-free
 * transparency page, never enough to leak a household's identity or home location.
 */
const initSocket = (httpServer, clientUrl) => {
  io = new Server(httpServer, {
    cors: { origin: clientUrl || '*', methods: ['GET', 'POST'] },
  });

  io.use(async (socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token) return next();

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch {
      return next();
    }

    try {
      const user = await User.findById(decoded.id).select('role').lean();
      if (user) {
        socket.data.userId = String(user._id);
        socket.data.role = user.role;
      }
    } catch (err) {
      return next(err);
    }

    next();
  });

  io.on('connection', (socket) => {
    const isAdmin = socket.data.role === 'wardAdmin';
    socket.join(isAdmin ? 'admins' : 'public');
    console.log(`[socket] client connected: ${socket.id} (${isAdmin ? 'admin' : 'public'})`);
    socket.on('disconnect', () => console.log(`[socket] client left: ${socket.id}`));
  });

  return io;
};

/**
 * Safe emit helper. Routes call emit('new-need', need), emit('need-updated', need)
 * or emit('stock-updated', stock) without worrying about rooms or PII.
 * No-op if Socket.io isn't initialised (e.g. in tests).
 */
const emit = async (event, payload) => {
  if (!io) return;
  if (event === 'new-need' || event === 'need-updated') {
    const adminSockets = await io.in('admins').fetchSockets();
    const userIds = adminSockets.map((socket) => socket.data.userId).filter(Boolean);
    const activeAdminIds = new Set(
      (await User.find({ _id: { $in: userIds }, role: 'wardAdmin' }).select('_id').lean()).map((user) =>
        String(user._id)
      )
    );

    await Promise.all(
      adminSockets.map(async (socket) => {
        if (activeAdminIds.has(socket.data.userId)) {
          socket.emit(event, payload);
          return;
        }
        await socket.leave('admins');
        await socket.join('public');
        socket.data.role = null;
        socket.emit(event, redact(payload));
      })
    );
    io.to('public').emit(event, redact(payload));
  } else {
    io.emit(event, payload); // stock-updated has no personal data
  }
};

module.exports = { initSocket, emit, getIO: () => io };
