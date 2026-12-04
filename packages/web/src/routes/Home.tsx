import { useNavigate } from "react-router";
import { generateRoomId } from "@video-call/core";

export function Home() {
  const navigate = useNavigate();
  return (
    <main className="center-page">
      <div className="card">
        <h1>Private video call</h1>
        <p className="muted">
          One link, two people. No accounts, nothing recorded. Video goes directly between you and
          the other person, end-to-end encrypted.
        </p>
        <button
          className="btn btn-primary btn-large"
          onClick={() => navigate(`/call/${generateRoomId()}`)}
        >
          Start a call
        </button>
      </div>
    </main>
  );
}
