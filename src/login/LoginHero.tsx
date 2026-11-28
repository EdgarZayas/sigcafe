import { useEffect, useRef, useState } from "react";

const reducedMotion = "(prefers-reduced-motion: reduce)";
const media = "/media/acceso";

export function LoginHero() {
  const intro = useRef<HTMLVideoElement>(null);
  const turn = useRef<HTMLVideoElement>(null);
  const [reduce, setReduce] = useState(() => matchMedia(reducedMotion).matches);
  const [failed, setFailed] = useState(false);
  const [introFinished, setIntroFinished] = useState(false);
  const [visible, setVisible] = useState<"still" | "intro" | "turn">("still");

  useEffect(() => {
    const preference = matchMedia(reducedMotion);
    const update = () => setReduce(preference.matches);
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const player = introFinished ? turn.current : intro.current;
    if (!player || reduce || failed) return;

    let active = true;
    void player.play().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
      player.pause();
    };
  }, [failed, introFinished, reduce]);

  return (
    <div className="hero">
      <div
        className="latte-stage"
        data-visible={reduce || failed ? "still" : visible}
        aria-hidden="true"
      >
        <img src={`${media}/taza-corazon.webp`} alt="" width="420" height="354" />
        <video
          className="latte-intro"
          ref={intro}
          src={`${media}/taza-entrada.mp4`}
          preload={reduce ? "none" : "auto"}
          muted
          playsInline
          onPlaying={() => setVisible("intro")}
          onEnded={() => setIntroFinished(true)}
          onError={() => setFailed(true)}
        />
        <video
          className="latte-turn"
          ref={turn}
          src={`${media}/taza-bucle.mp4`}
          preload={reduce ? "none" : "auto"}
          muted
          playsInline
          loop
          // Keep the last intro frame visible until the loop is playing.
          onPlaying={() => setVisible("turn")}
          onError={() => setFailed(true)}
        />
      </div>
      <strong>
        CADA TAZA.
        <br />
        CADA VENTA.
        <br />
        BAJO CONTROL.
      </strong>
    </div>
  );
}
