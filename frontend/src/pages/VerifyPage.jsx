import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { resendOtp, verifyEmail, clearAuthError, setAuth } from '../store/slices/authSlice';
import { reconnectSocket } from '../services/socket';

export default function VerifyPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { loading, error } = useSelector((s) => s.auth);
  const [email, setEmail] = useState(location.state?.email || '');
  const [otp, setOtp] = useState('');
  const [message, setMessage] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    dispatch(clearAuthError());
    try {
      const data = await dispatch(verifyEmail({ email, otp })).unwrap();
      dispatch(setAuth({ token: data.token, user: data.user }));
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      reconnectSocket();
      navigate(location.state?.from || '/', { replace: true });
    } catch {
      // The auth slice exposes the error.
    }
  };

  const resend = async () => {
    dispatch(clearAuthError());
    try {
      const data = await dispatch(resendOtp({ email })).unwrap();
      setMessage(data.message);
    } catch {
      // The auth slice exposes the error.
    }
  };

  return (
    <div className="login-page">
      <div className="login-head">
        <span className="eyebrow">Email verification</span>
        <h1>Enter your OTP</h1>
        <p>{location.state?.message || 'Enter the 6-digit code sent to your email. The code expires in 10 minutes.'}</p>
      </div>
      <form className="card login-form" onSubmit={submit}>
        <label className="field"><span>Email</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
        <label className="field"><span>6-digit code</span><input className="otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength="6" value={otp} onChange={(event) => setOtp(event.target.value)} required /></label>
        {message && <p className="form-success">{message}</p>}
        {error && <p className="form-err">{error}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={loading}>{loading ? 'Verifying...' : 'Verify account'}</button>
        <button type="button" className="btn btn-ghost btn-block" onClick={resend} disabled={loading || !email}>Resend code</button>
      </form>
    </div>
  );
}
