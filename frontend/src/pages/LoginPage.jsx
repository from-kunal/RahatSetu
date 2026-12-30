import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { login, clearAuthError } from '../store/slices/authSlice';
import { Link } from 'react-router-dom';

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

  const handleSubmit = (e) => {
    e.preventDefault();
    doLogin(email.trim(), password);
  };

  return (
    <div className="login-page">
      <div className="login-head">
        <span className="eyebrow">Responder access</span>
        <h1>Ward &amp; volunteer login</h1>
        <p>Sign in with your ward admin or volunteer account.</p>
      </div>

      <form className="card login-form" onSubmit={handleSubmit}>
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@organization.org"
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
