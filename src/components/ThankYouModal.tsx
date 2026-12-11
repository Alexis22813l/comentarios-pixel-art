import { useEffect, useRef } from 'react';
import { CheckCircle2, X } from 'lucide-react';

interface ThankYouModalProps {
  open: boolean;
  onClose: () => void;
}

export function ThankYouModal({ open, onClose }: ThankYouModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="thank-you-modal-title"
        className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ventana de confirmación"
          className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex flex-col items-start gap-4">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <h2
              id="thank-you-modal-title"
              className="text-2xl font-bold tracking-tight text-slate-900"
            >
              ¡Gracias por tus comentarios!
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Tu reporte ha sido guardado y enviado al equipo del juego. Agradecemos tu ayuda para seguir mejorándolo.
            </p>
          </div>

          <div className="mt-2 flex w-full justify-end">
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#1D4ED8] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              Listo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
