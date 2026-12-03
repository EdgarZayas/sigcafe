import { useEffect, useRef, useState } from "react";
import "./CafeEasterEgg.css";

const songPath = "/media/easter-egg/riquito-riquito.mp3";
const dogPath = "/media/easter-egg/doggy-hat.png";

export function CafeEasterEgg() {
  const [visible, setVisible] = useState(false);
  const [popping, setPopping] = useState(false);
  const visibleRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const popTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const audio = new Audio(songPath);
    audio.loop = true;
    audio.preload = "none";
    audioRef.current = audio;

    const toggle = () => {
      const next = !visibleRef.current;
      visibleRef.current = next;
      setVisible(next);
      if (next) {
        void audio.play().catch(() => {});
      } else {
        audio.pause();
        audio.currentTime = 0;
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        toggle();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(popTimer.current);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
    };
  }, []);

  function hide() {
    visibleRef.current = false;
    setVisible(false);
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
  }

  function pop() {
    window.clearTimeout(popTimer.current);
    setPopping(false);
    window.requestAnimationFrame(() => setPopping(true));
    popTimer.current = window.setTimeout(() => setPopping(false), 480);
    if (audioRef.current?.paused) void audioRef.current.play().catch(() => {});
  }

  if (!visible) return null;

  return (
    <div className="cafe-easter-egg">
      <button
        className={`cafe-easter-egg__dog${popping ? " is-popping" : ""}`}
        type="button"
        onClick={pop}
        aria-label="Perrito del cafecito, hacer pop"
      >
        <img src={dogPath} alt="Perrito blanco con sombrero café" draggable="false" />
      </button>
      <button
        className="cafe-easter-egg__close"
        type="button"
        onClick={hide}
        aria-label="Ocultar perrito y detener la música"
        title="Ocultar · Ctrl+M"
      >
        ×
      </button>
    </div>
  );
}
