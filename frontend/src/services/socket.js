import { io } from 'socket.io-client';

const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || (import.meta.env.PROD ? window.location.origin : 'http://localhost:5001');

// One shared connection for the whole app.
// auth is a callback so every (re)connect reads the latest JWT: wardAdmin sockets join
// the "admins" room and receive full needs; anonymous/volunteer sockets get redacted ones.
export const socket = io(SOCKET_URL, {
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionDelay: 1500,
  auth: (cb) => cb({ token: localStorage.getItem('token') || '' }),
});

/** Call after login/logout so the socket re-handshakes with the new (or no) token. */
export const reconnectSocket = () => {
  socket.disconnect();
  socket.connect();
};

export default socket;
