import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { login, clearAuthError } from '../store/slices/authSlice';
import { Link } from 'react-router-dom';

const DEMO_ACCOUNTS = [
  {
    key: 'admin',
    label: 'Login as Ward Admin',
    name: 'Tikapur Ward Control Room',
    email: 'admin@tikapur.gov.np',
    password: 'admin123',
    desc: 'See the map, triage SOS, assign volunteers',
  },
  {
    key: 'ram',
    label: 'Login as Ram Volunteer',
    name: 'Ram Prasad Chaudhary · Red Cross',
    email: 'ram@redcross.org',
    password: 'ram123',
    desc: 'Deliver assigned tasks and confirm with OTP',
  },
  {
    key: 'sita',
    label: 'Login as Sita Volunteer',
    name: 'Sita Tharu · Red Cross',
    email: 'sita@redcross.org',
    password: 'sita123',
    desc: 'Deliver assigned tasks and confirm with OTP',
  },
];

const homeFor = (role) => {
  if (role === 'wardAdmin') return '/dashboard';
  if (role === 'volunteer') return '/volunteer';
  return '/';
};

export default function LoginPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading, error } = useSelector((s) => s.auth);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [activeDemo, setActiveDemo] = useState('');

  const from = location.state && location.state.from;

  useEffect(() => {
    dispatch(clearAuthError());
  }, [dispatch]);

  useEffect(() => {
    if (user) {
      navigate(from || homeFor(user.role), { replace: true });
    }
  }, [user, from, navigate]);

  const doLogin = async (em, pw) => {
    try {
      const res = await dispatch(login({ email: em, password: pw })).unwrap();
      navigate(from || homeFor(res.user.role), { replace: true });
    } catch {
      // error text comes from auth.error
    }
  };

  const handleDemo = (acct) => {
    setActiveDemo(acct.key);
    setEmail(acct.email);
    setPassword(acct.password);
    doLogin(acct.email, acct.password);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    doLogin(email.trim(), password);
  };

  return (
    <div className="login-page">
      <div className="login-head">
        <span className="eyebrow">Responder access</span>
        <h1>Ward &amp; volunteer login</h1>
        <p>One tap demo accounts for the control room and Red Cross volunteers.</p>
      </div>

      <div className="demo-grid">
        {DEMO_ACCOUNTS.map((acct) => (
          <button
            key={acct.key}
            type="button"
            className={`demo-card ${activeDemo === acct.key ? 'demo-active' : ''}`}
            onClick={() => handleDemo(acct)}
            disabled={loading}
          >
            <span className="demo-role">{acct.key === 'admin' ? 'WARD ADMIN' : 'VOLUNTEER'}</span>
            <strong>{acct.label}</strong>
            <span className="demo-name">{acct.name}</span>
            <span className="demo-desc">{acct.desc}</span>
            <span className="demo-cred">
              {acct.email} · {acct.password}
            </span>
          </button>
        ))}
      </div>

      <div className="login-divider">
        <span>or enter credentials manually</span>
      </div>

      <form className="card login-form" onSubmit={handleSubmit}>
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@tikapur.gov.np"
            autoComplete="username"
            required
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p className="form-err">{error}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Logging in...' : 'Login'}
        </button>
        <p className="login-note">New citizen? <Link to="/register">Create a verified account</Link></p>
        <p className="login-note">Citizens never need an account to report a need or view transparency.</p>
      </form>
    </div>
  );
}
