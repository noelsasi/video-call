import { CamIcon, HangUpIcon, MicIcon } from "./Icons";

interface Props {
  micOn: boolean;
  camOn: boolean;
  onToggleMic(): void;
  onToggleCam(): void;
  onHangUp(): void;
  hangUpLabel: string;
}

export function Controls({ micOn, camOn, onToggleMic, onToggleCam, onHangUp, hangUpLabel }: Props) {
  return (
    <nav className="controls" aria-label="Call controls">
      <button
        className={`ctrl ${micOn ? "" : "ctrl-off"}`}
        onClick={onToggleMic}
        aria-pressed={!micOn}
        aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
      >
        <MicIcon off={!micOn} />
        <span>{micOn ? "Mute" : "Unmute"}</span>
      </button>
      <button
        className={`ctrl ${camOn ? "" : "ctrl-off"}`}
        onClick={onToggleCam}
        aria-pressed={!camOn}
        aria-label={camOn ? "Turn camera off" : "Turn camera on"}
      >
        <CamIcon off={!camOn} />
        <span>{camOn ? "Camera off" : "Camera on"}</span>
      </button>
      <button className="ctrl ctrl-danger" onClick={onHangUp} aria-label={hangUpLabel}>
        <HangUpIcon />
        <span>{hangUpLabel}</span>
      </button>
    </nav>
  );
}
