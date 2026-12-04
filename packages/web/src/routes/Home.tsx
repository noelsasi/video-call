import { useState } from "react";
import { useNavigate } from "react-router";
import { AdminKeyError, adminKey, createRoom, hostToken } from "../lib/rooms";

/**
 * Only the admin can start a call. The admin key is entered once and kept in
 * this browser; "Start a call" asks the server to create the room.
 */
export function Home() {
  const navigate = useNavigate();
  const [key, setKey] = useState(adminKey.get());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { roomId, hostToken: token } = await createRoom(key.trim());
      adminKey.set(key.trim());
      hostToken.set(roomId, token);
      navigate(`/call/${roomId}`);
    } catch (err) {
      if (err instanceof AdminKeyError) adminKey.clear();
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <main className="center-page">
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim() && !busy) void start();
        }}
      >
        <h1>Private video call</h1>
        <p className="muted">
          One link, two people. No accounts, nothing recorded. Video goes directly between you and
          the other person, end-to-end encrypted.
        </p>
        <div className="share">
          <label htmlFor="admin-key" className="muted small">
            Admin key
          </label>
          <input
            id="admin-key"
            type="password"
            autoComplete="off"
            placeholder="Enter your admin key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </div>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary btn-large" type="submit" disabled={busy || !key.trim()}>
          {busy ? "Starting…" : "Start a call"}
        </button>
      </form>
    </main>
  );
}
