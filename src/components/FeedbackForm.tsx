import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Image as ImageIcon, Film, Upload, X, AlertCircle } from 'lucide-react';
import {
  MAX_COMMENT_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_VIDEO_DURATION_SECONDS,
  formatFileSize,
  resolveEffectiveMimeType,
  validateFeedbackFields,
  validateMediaFile,
} from '../utils/feedbackValidation';

const HERO_BANNER_SRC = '/assets/aistudio/IMG-20261116-WA0031_cf269cc3.jpg';

interface AttachedMedia {
  file: File;
  kind: 'image' | 'video';
  previewUrl: string;
  durationSeconds?: number;
}

interface FeedbackFormProps {
  onSubmitted: () => void;
}

function readVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timerId);
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute('src');
      video.load();
    };

    const timerId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('No se pudo leer la duración del video a tiempo. Prueba con un clip MP4 o WEBM.'));
    }, 10000);

    video.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      const duration = video.duration;
      cleanup();
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error('No se pudo leer la duración del video.'));
        return;
      }
      resolve(duration);
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('No se pudo analizar el archivo de video seleccionado.'));
    };

    video.src = objectUrl;
  });
}

export function FeedbackForm({ onSubmitted }: FeedbackFormProps) {
  const [email, setEmail] = useState('');
  const [comment, setComment] = useState('');
  const [attachment, setAttachment] = useState<AttachedMedia | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; comment?: string }>({});
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingMedia, setIsCheckingMedia] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const commentInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    return () => {
      if (attachment?.previewUrl) {
        URL.revokeObjectURL(attachment.previewUrl);
      }
    };
  }, [attachment]);

  const clearAttachment = () => {
    if (attachment?.previewUrl) {
      URL.revokeObjectURL(attachment.previewUrl);
    }
    setAttachment(null);
    setMediaError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setMediaError(null);
    setSubmitError(null);

    const effectiveMime = resolveEffectiveMimeType(file.type, file.name);
    const isVideo = effectiveMime.startsWith('video/');
    let durationSeconds: number | undefined;

    if (isVideo) {
      setIsCheckingMedia(true);
      try {
        durationSeconds = await readVideoDuration(file);
      } catch (err) {
        setIsCheckingMedia(false);
        setMediaError(
          err instanceof Error
            ? err.message
            : 'No se pudo verificar la duración del video. Prueba con un clip MP4 o WEBM.',
        );
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      setIsCheckingMedia(false);
    }

    const validation = validateMediaFile({
      mimeType: effectiveMime,
      fileName: file.name,
      sizeBytes: file.size,
      durationSeconds,
    });

    if (!validation.valid || !validation.kind) {
      setMediaError(validation.error ?? 'Archivo adjunto no válido.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (attachment?.previewUrl) {
      URL.revokeObjectURL(attachment.previewUrl);
    }

    const previewUrl = URL.createObjectURL(file);
    setAttachment({
      file,
      kind: validation.kind,
      previewUrl,
      durationSeconds,
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    const validation = validateFeedbackFields({ email, comment });
    setFieldErrors(validation.errors);

    if (!validation.valid) {
      if (validation.errors.email) {
        emailInputRef.current?.focus();
      } else if (validation.errors.comment) {
        commentInputRef.current?.focus();
      }
      return;
    }

    if (mediaError) {
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('email', validation.trimmedEmail);
      formData.append('comment', validation.trimmedComment);

      if (attachment) {
        formData.append('media', attachment.file);
        if (typeof attachment.durationSeconds === 'number') {
          formData.append('mediaDurationSeconds', String(attachment.durationSeconds));
        }
      }

      const response = await fetch('/api/feedback', {
        method: 'POST',
        body: formData,
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        errors?: { email?: string; comment?: string };
      };

      if (!response.ok) {
        if (data.errors) {
          setFieldErrors(data.errors);
        }
        setSubmitError(
          data.error ?? 'No se pudo enviar tu comentario en este momento. Inténtalo de nuevo.',
        );
        return;
      }

      setEmail('');
      setComment('');
      setFieldErrors({});
      clearAttachment();
      onSubmitted();
    } catch {
      setSubmitError(
        'Error de red al enviar el comentario. Revisa tu conexión e inténtalo de nuevo.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="p-4 pb-0 sm:p-6 sm:pb-0">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-[#0d1014]">
            {!bannerFailed ? (
              <img
                src={HERO_BANNER_SRC}
                alt="Arte principal del juego Hollow Darkness"
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="mx-auto max-h-64 w-full object-contain sm:max-h-80"
              />
            ) : (
              <div className="flex h-36 w-full items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 sm:h-48">
                <span className="font-mono text-xs tracking-wider text-slate-200">
                  HOLLOW DARKNESS
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 pb-8 pt-6 sm:px-8 sm:pb-9 sm:pt-7">
          <header className="mb-7 space-y-1.5">
            <h1 className="text-[12pt] font-bold tracking-wide text-slate-900 [text-wrap:balance]">
              Comentarios de HOLLOW DARKNESS
            </h1>
            <p className="text-[12pt] text-slate-600">
              Ayúdanos a mejorar el juego.
            </p>
          </header>

          <form onSubmit={handleSubmit} noValidate className="space-y-6">
            {/* Campo 1: Correo electrónico obligatorio */}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor="feedback-email"
                  className="block text-[12pt] font-semibold text-slate-900"
                >
                  Tu correo electrónico <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <span className="text-xs text-slate-500">Obligatorio</span>
              </div>
              <input
                ref={emailInputRef}
                id="feedback-email"
                name="email"
                type="email"
                inputMode="email"
                required
                maxLength={MAX_EMAIL_LENGTH}
                autoComplete="email"
                placeholder="tu-correo@ejemplo.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'feedback-email-error' : undefined}
                className={`block min-h-[44px] w-full rounded-lg border px-3.5 py-2.5 text-[12pt] text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8] ${
                  fieldErrors.email
                    ? 'border-rose-500 bg-rose-50/40'
                    : 'border-slate-300 bg-white hover:border-slate-400'
                }`}
              />
              {fieldErrors.email && (
                <p
                  id="feedback-email-error"
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-rose-600"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{fieldErrors.email}</span>
                </p>
              )}
            </div>

            {/* Campo 2: Comentario obligatorio */}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor="feedback-comment"
                  className="block text-[12pt] font-semibold text-slate-900"
                >
                  Tu comentario <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {comment.length}/{MAX_COMMENT_LENGTH} · Obligatorio
                </span>
              </div>
              <textarea
                ref={commentInputRef}
                id="feedback-comment"
                name="comment"
                required
                rows={4}
                maxLength={MAX_COMMENT_LENGTH}
                placeholder="Describe el error, problema de jugabilidad o sugerencia que encontraste..."
                value={comment}
                onChange={(event) => {
                  setComment(event.target.value);
                  if (fieldErrors.comment) {
                    setFieldErrors((prev) => ({ ...prev, comment: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.comment)}
                aria-describedby={fieldErrors.comment ? 'feedback-comment-error' : undefined}
                className={`block w-full resize-y rounded-lg border px-3.5 py-2.5 text-[12pt] leading-relaxed text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8] ${
                  fieldErrors.comment
                    ? 'border-rose-500 bg-rose-50/40'
                    : 'border-slate-300 bg-white hover:border-slate-400'
                }`}
              />
              {fieldErrors.comment && (
                <p
                  id="feedback-comment-error"
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-rose-600"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{fieldErrors.comment}</span>
                </p>
              )}
            </div>

            {/* Campo 3: Imagen o video de 10 segundos (opcional) */}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  id="feedback-media-label"
                  htmlFor="feedback-media"
                  className="block text-[12pt] font-semibold text-slate-900"
                >
                  Adjuntar imagen o video de 10 segundos
                </label>
                <span className="text-xs text-slate-500">Opcional</span>
              </div>

              <input
                ref={fileInputRef}
                id="feedback-media"
                name="media"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                onChange={handleFileChange}
                tabIndex={-1}
                aria-hidden="true"
                className="hidden"
              />

              {!attachment ? (
                <button
                  type="button"
                  aria-labelledby="feedback-media-label"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isCheckingMedia}
                  className="group flex min-h-[96px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center transition-colors hover:border-[#1D4ED8] hover:bg-blue-50/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                >
                  <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white text-slate-600 shadow-xs transition-colors group-hover:text-[#1D4ED8]">
                    <Upload className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-slate-800">
                      {isCheckingMedia
                        ? 'Verificando duración del video...'
                        : 'Haz clic para adjuntar una captura o un video'}
                    </p>
                    <p className="text-xs text-slate-500">
                      PNG, JPG, GIF, WEBP (hasta 10 MB) · MP4, WEBM, MOV (máx. {MAX_VIDEO_DURATION_SECONDS} s, 25 MB)
                    </p>
                  </div>
                </button>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5 text-xs text-slate-600">
                      {attachment.kind === 'image' ? (
                        <ImageIcon className="h-4 w-4 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                      ) : (
                        <Film className="h-4 w-4 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                      )}
                      <span className="truncate font-medium text-slate-900">
                        {attachment.file.name}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatFileSize(attachment.file.size)}
                      </span>
                      {typeof attachment.durationSeconds === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {attachment.durationSeconds.toFixed(1)} s
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={clearAttachment}
                      aria-label={`Quitar archivo adjunto ${attachment.file.name}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mt-3 overflow-hidden rounded-lg border border-slate-200 bg-slate-950/5">
                    {attachment.kind === 'image' ? (
                      <img
                        src={attachment.previewUrl}
                        alt="Vista previa de la captura adjunta"
                        className="max-h-56 w-full object-contain bg-white"
                      />
                    ) : (
                      <video
                        src={attachment.previewUrl}
                        controls
                        className="max-h-56 w-full bg-slate-950"
                      />
                    )}
                  </div>
                </div>
              )}

              {mediaError && (
                <p
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-rose-600"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{mediaError}</span>
                </p>
              )}
            </div>

            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="pt-1">
              <button
                type="submit"
                disabled={isSubmitting || isCheckingMedia}
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg bg-[#1D4ED8] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0"
              >
                {isSubmitting ? 'Enviando...' : 'Enviar'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
