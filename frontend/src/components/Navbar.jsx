import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { logout } from '../store/slices/authSlice';
import { clearNeeds } from '../store/slices/needsSlice';
import { clearDistributions } from '../store/slices/distributionSlice';

export default function Navbar() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.auth);
  const queue = useSelector((s) => s.offline.queue);

  const handleLogout = () => {
    dispatch(logout());
    dispatch(clearNeeds());
    dispatch(clearDistributions());
    navigate('/');
  };

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="brand" aria-label="RahatSetu Tikapur home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="22" height="22">
              <path
                d="M4 21c4-6 8-6 12 0s8 6 12 0"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path d="M16 5v11M10.5 10.5h11" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </span>
          <span className="brand-text">
            <strong>RahatSetu</strong>
            <small>राहत सेतु · Tikapur</small>
          </span>
        </Link>

        <nav className="nav-links" aria-label="Main navigation">
          <NavLink to="/" end>
            Home
          </NavLink>
          <NavLink to="/report">Report Need</NavLink>
          <NavLink to="/transparency">Transparency</NavLink>
          <NavLink to="/archive">Past Deliveries</NavLink>
          {user?.role === 'wardAdmin' && <NavLink to="/dashboard">Dashboard</NavLink>}
          {user?.role === 'volunteer' && <NavLink to="/volunteer">My Tasks</NavLink>}
        </nav>

        <div className="nav-right">
          {queue.length > 0 && (
            <span className="pill pill-amber" title="Reports saved offline, waiting to sync">
              {queue.length} queued
            </span>
          )}
          {user ? (
            <>
              <span className="nav-user" title={user.email}>
                <span className="nav-user-dot" />
                {user.name}
                <em>{user.role === 'wardAdmin' ? 'Ward Admin' : 'Volunteer'}</em>
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout}>
                Logout
              </button>
            </>
          ) : (
            <>
              <Link to="/register" className="btn btn-ghost btn-sm">Register</Link>
              <Link to="/login" className="btn btn-outline btn-sm">Login</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
