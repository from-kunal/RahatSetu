import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { logout } from '../store/slices/authSlice';
import { clearNeeds } from '../store/slices/needsSlice';
import { clearDistributions } from '../store/slices/distributionSlice';

export default function Navbar() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.auth);
  const queue = useSelector((s) => {
    const userId = s.auth.user && (s.auth.user.id || s.auth.user._id);
    if (!s.auth.token || !userId) return [];
    return s.offline.queue.filter((item) => !item.ownerId || item.ownerId === userId);
  });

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
          <a
            href="https://github.com/from-kunal/RahatSetu"
            target="_blank"
            rel="noreferrer"
            className="nav-github"
            aria-label="RahatSetu on GitHub"
            title="RahatSetu on GitHub"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
              <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.295-1.552 3.3-1.23 3.3-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.598-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
            </svg>
          </a>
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
                <em>{user.role === 'wardAdmin' ? 'Ward Admin' : user.role === 'volunteer' ? 'Volunteer' : 'Citizen'}</em>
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
