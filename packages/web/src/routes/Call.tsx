import { Link, useParams } from "react-router";
import { isValidRoomId } from "@video-call/core";
import { useCall } from "../hooks/useCall";
import { formatDuration } from "../lib/formatDuration";
import { Controls } from "../components/Controls";
import { PermissionHelp } from "../components/PermissionHelp";
import { ShareLink } from "../components/ShareLink";
import { VideoView } from "../components/VideoView";
import { GuestLocationBanner, HostLocationPanel } from "../components/LocationPanel";

export function Call() {
  const { roomId = "" } = useParams();
  if (!isValidRoomId(roomId)) {
    return (
      <main className="center-page">
        <div className="card">
          <h2>This link isn't valid</h2>
          <p className="muted">Check that you copied the whole link.</p>
          <Link className="btn btn-primary" to="/">
            Back to start
          </Link>
        </div>
      </main>
    );
  }
  // key: a different room ID mounts a fresh call
  return <CallRoom key={roomId} roomId={roomId} />;
}

function CallRoom({ roomId }: { roomId: string }) {
  const call = useCall(roomId);
  const { status } = call.state;
  const isHost = call.role === "host";
  const shareUrl = `${window.location.origin}/call/${roomId}`;
  const inCall =
    status === "waiting-for-peer" ||
    status === "connecting" ||
    status === "connected" ||
    status === "reconnecting";
  const timerShown = status === "connected" || status === "reconnecting";

  return (
    <main className="call">
      {/* Screen readers hear every status change. */}
      <div className="sr-only" role="status" aria-live="polite">
        {call.status}
      </div>

      {inCall ? (
        <>
          <VideoView
            stream={call.remoteStream}
            className="remote-video"
            label="Other person's video"
          />
          {status !== "connected" && <div className="remote-placeholder" />}

          <header className="top-bar">
            <span className={`dot dot-${status}`} aria-hidden />
            <span className="status-text">{call.status}</span>
            {timerShown && (
              <span className="timer" aria-label="Call duration">
                {formatDuration(call.seconds)}
              </span>
            )}
          </header>

          {!call.relay && (
            <p className="banner" role="note">
              Relay server unavailable. The call may not connect on some networks.
            </p>
          )}

          {/* Host shares the link while waiting; a guest just waits. */}
          {status === "waiting-for-peer" && isHost && (
            <div className="overlay">
              <ShareLink url={shareUrl} />
            </div>
          )}

          {/* Location: host sees what the guest shared; guest gets a visible opt-in. */}
          {status === "connected" &&
            (isHost ? (
              <div className="loc-wrap">
                <HostLocationPanel location={call.guestLocation} />
              </div>
            ) : (
              <div className="loc-wrap">
                <GuestLocationBanner share={call.locationShare} onShare={call.shareLocation} />
              </div>
            ))}

          <div className="local-wrap">
            <VideoView
              stream={call.localStream}
              muted
              mirrored
              className="local-video"
              label="Your video preview"
            />
            {!call.camOn && <div className="local-off">Camera off</div>}
          </div>

          <Controls
            micOn={call.micOn}
            camOn={call.camOn}
            onToggleMic={call.toggleMic}
            onToggleCam={call.toggleCam}
            onHangUp={call.hangUp}
            hangUpLabel={isHost ? "End call" : "Leave"}
          />
        </>
      ) : (
        <div className="center-page">
          {(status === "idle" || status === "requesting-media") && (
            <div className="card">
              <h1>Ready to join?</h1>
              {isHost && <ShareLink url={shareUrl} />}
              <button
                className="btn btn-primary btn-large"
                onClick={call.join}
                disabled={status === "requesting-media"}
              >
                {status === "requesting-media" ? "Waiting for permission…" : "Join call"}
              </button>
              <p className="muted small">
                Your browser will ask to use your camera and microphone.
                {!isHost && " The host may ask you to share your location."}
              </p>
            </div>
          )}

          {status === "media-denied" && (
            <PermissionHelp error={call.mediaError} onRetry={call.retry} />
          )}

          {status === "ended" && (
            <div className="card">
              <h2>
                {isHost ? "Call ended" : "You left"} ·{" "}
                {formatDuration(call.state.endedAfterSeconds ?? 0)}
              </h2>
              <p className="muted">{isHost ? "The link has expired." : "Thanks for joining."}</p>
              <Link className="btn btn-primary" to="/">
                Back to start
              </Link>
            </div>
          )}

          {status === "link-ended" && (
            <div className="card">
              <h2>This call has ended.</h2>
              <p className="muted">The host ended the call, so this link no longer works.</p>
              <Link className="btn btn-primary" to="/">
                Back to start
              </Link>
            </div>
          )}

          {status === "room-full" && (
            <div className="card">
              <h2>This call already has two people.</h2>
              <Link className="btn btn-primary" to="/">
                Back to start
              </Link>
            </div>
          )}

          {status === "not-found" && (
            <div className="card">
              <h2>This call link isn't valid.</h2>
              <p className="muted">Ask the host for a new link.</p>
              <Link className="btn btn-primary" to="/">
                Back to start
              </Link>
            </div>
          )}

          {status === "error" && (
            <div className="card">
              <h2>{call.status}</h2>
              <button className="btn btn-primary" onClick={call.retry}>
                Retry
              </button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
