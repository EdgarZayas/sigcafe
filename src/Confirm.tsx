import { useEffect, useRef } from "react";
export function Confirm({
  title,
  detail,
  onChoose,
}: {
  title: string;
  detail: string;
  onChoose: (ok: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onCancel={(e) => {
        e.preventDefault();
        onChoose(false);
      }}
    >
      <h2 id="confirm-title">{title}</h2>
      <p>{detail}</p>
      <div className="chips">
        <button autoFocus onClick={() => onChoose(false)}>
          Volver
        </button>
        <button className="primary" onClick={() => onChoose(true)}>
          Confirmar
        </button>
      </div>
    </dialog>
  );
}
