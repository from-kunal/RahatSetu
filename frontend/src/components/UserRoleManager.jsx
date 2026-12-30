import { useCallback, useEffect, useState } from 'react';
import api, { apiError } from '../services/api';

const ROLE_LABEL = { wardAdmin: 'Admin', volunteer: 'Volunteer', citizen: 'Citizen' };

// Admin panel: every registered login account, with one-click promotion of a
// citizen to volunteer (and back). Takes effect immediately because the
// backend reads the role from the database on every request.
export default function UserRoleManager({ onToast, onChanged }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [emailSearch, setEmailSearch] = useState('');

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/users');
      setUsers(data || []);
      setError('');
    } catch (err) {
      setError(apiError(err, 'Could not load users'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const matchingUsers = users.filter((user) =>
    user.email.toLowerCase().includes(emailSearch.trim().toLowerCase())
  );

  const changeRole = async (user, role) => {
    setBusyId(user._id);
    setError('');
    try {
      const { data } = await api.put(`/auth/users/${user._id}/role`, { role });
      setUsers((list) => list.map((u) => (u._id === user._id ? { ...u, role: data.user.role } : u)));
      onToast?.({
        kind: 'ok',
        text: role === 'volunteer' ? `${user.name} is now a volunteer` : `${user.name} is now a citizen`,
      });
      onChanged?.();
    } catch (err) {
      setError(apiError(err, 'Could not update this user'));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <p className="muted">Loading registered users...</p>;

  return (
    <div className="card user-role-panel">
      {error && <p className="form-err">{error}</p>}
      {users.length === 0 ? (
        <p className="muted">No registered users yet. People who sign up appear here.</p>
      ) : (
        <>
          <label className="user-role-search-label" htmlFor="volunteer-user-email">
            Find a registered user by email
          </label>
          <input
            id="volunteer-user-email"
            className="user-role-search"
            type="search"
            autoComplete="off"
            placeholder="name@example.com"
            value={emailSearch}
            onChange={(event) => setEmailSearch(event.target.value)}
          />
          <p className="muted user-role-help">
            Only verified accounts can become volunteers. Do not enter anyone&apos;s password.
          </p>
          {matchingUsers.length === 0 ? (
            <p className="muted">No registered account matches that email.</p>
          ) : (
            <ul className="user-role-list">
              {matchingUsers.map((user) => (
                <li key={user._id} className="user-role-row">
                  <div className="user-role-info">
                    <strong>{user.name}</strong>
                    <span>
                      {user.email} · Ward {user.ward}
                      {!user.verified && ' · email not verified'}
                    </span>
                  </div>
                  <span className={`pill ${user.role === 'wardAdmin' ? 'pill-green' : user.role === 'volunteer' ? 'pill-amber' : 'pill-slate'}`}>
                    {ROLE_LABEL[user.role] || user.role}
                  </span>
                  {user.role === 'citizen' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busyId === user._id || !user.verified}
                      title={user.verified ? '' : 'This user must verify their email first'}
                      onClick={() => changeRole(user, 'volunteer')}
                    >
                      {busyId === user._id ? 'Updating...' : 'Make volunteer'}
                    </button>
                  )}
                  {user.role === 'volunteer' && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busyId === user._id}
                      onClick={() => changeRole(user, 'citizen')}
                    >
                      {busyId === user._id ? 'Updating...' : 'Remove volunteer'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
