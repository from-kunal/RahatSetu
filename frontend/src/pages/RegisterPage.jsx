import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { register, clearAuthError } from '../store/slices/authSlice';

export default function RegisterPage() {
  const dispatch = useDispatch();
  const location = useLocation();
  const navigate = useNavigate();
  const { loading, error } = useSelector((s) => s.auth);
  const [form, setForm] = useState({ name: '', email: '', password: '', ward: 6, phone: '' });
  const [phoneError, setPhoneError] = useState('');

  const update = (event) => {
    dispatch(clearAuthError());
    if (event.target.name === 'phone') setPhoneError('');
    setForm((value) => ({ ...value, [event.target.name]: event.target.value }));
  };

  const normalizePhone = (raw) => {
    let digits = String(raw || '').replace(/[^\d+]/g, '');
    digits = digits.replace(/^\+?977/, '');
    return digits;
  };

  const submit = async (event) => {
    event.preventDefault();
    const phone = normalizePhone(form.phone);
    if (!/^9[6-8]\d{8}$/.test(phone)) {
      setPhoneError('Enter a valid 10-digit Nepali mobile number (e.g. 9812345678).');
      return;
    }
    try {
      await dispatch(register({ ...form, phone })).unwrap();
      navigate('/login', {
        state: {
          from: location.state?.from,
          message: 'Account created. You can log in now. Verify your email before an admin promotes you to volunteer.',
        },
      });
    } catch {
      // The auth slice exposes the error.
    }
  };

  return (
    <div className="login-page">
      <div className="login-head">
        <span className="eyebrow">Citizen account</span>
        <h1>Create an account</h1>
        <p>Register and log in right away. Citizens, volunteers, and ward members can all sign in after registration; email verification is needed before an admin promotes you to volunteer.</p>
      </div>
      <form className="card login-form" onSubmit={submit}>
        <label className="field"><span>Full name</span><input name="name" type="text" autoComplete="name" value={form.name} onChange={update} required /></label>
        <label className="field"><span>Email</span><input name="email" type="email" value={form.email} onChange={update} required /></label>
        <label className="field"><span>Password</span><input name="password" type="password" minLength="6" value={form.password} onChange={update} required /></label>
        <label className="field"><span>Ward</span><input name="ward" type="number" min="1" max="15" value={form.ward} onChange={update} /></label>
        <label className="field">
          <span>Phone number</span>
          <input
            name="phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            placeholder="98XXXXXXXX"
            value={form.phone}
            onChange={update}
            required
          />
          <small className="muted">A valid 10-digit Nepali mobile number is required for relief contact.</small>
        </label>
        {phoneError && <p className="form-err">{phoneError}</p>}
        {error && <p className="form-err">{error}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Creating account...' : 'Register'}
        </button>
        <p className="login-note">Already registered? <Link to="/login" state={location.state?.from ? { from: location.state.from } : undefined}>Login</Link></p>
      </form>
    </div>
  );
}
