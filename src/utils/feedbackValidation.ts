export const MAX_NAME_LENGTH = 80;
export const MAX_EMAIL_LENGTH = 160;
export const MAX_COMMENT_LENGTH = 2000;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_VIDEO_DURATION_SECONDS = 10;
export const VIDEO_DURATION_TOLERANCE_SECONDS = 10.5;

const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
] as const;

export const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
] as const;

export interface FeedbackFieldValidationResult {
  valid: boolean;
  trimmedEmail: string;
  trimmedName: string;
  trimmedComment: string;
  errors: {
    email?: string;
    comment?: string;
  };
}

export function validateFeedbackFields(input: {
  email?: unknown;
  name?: unknown;
  comment: unknown;
}): FeedbackFieldValidationResult {
  const rawEmail =
    typeof input.email === 'string'
      ? input.email
      : typeof input.name === 'string'
        ? input.name
        : '';
  const rawComment = typeof input.comment === 'string' ? input.comment : '';
  const trimmedEmail = rawEmail.trim();
  const trimmedComment = rawComment.trim();
  const errors: { email?: string; comment?: string } = {};

  if (!trimmedEmail) {
    errors.email = 'Por favor, ingresa tu correo electrónico.';
  } else if (trimmedEmail.length > MAX_EMAIL_LENGTH) {
    errors.email = `El correo electrónico debe tener ${MAX_EMAIL_LENGTH} caracteres o menos.`;
  } else if (!EMAIL_FORMAT_RE.test(trimmedEmail)) {
    errors.email = 'Por favor, ingresa un correo electrónico válido (ej. jugador@correo.com).';
  }

  if (!trimmedComment) {
    errors.comment = 'Por favor, escribe tu comentario o problema.';
  } else if (trimmedComment.length > MAX_COMMENT_LENGTH) {
    errors.comment = `El comentario debe tener ${MAX_COMMENT_LENGTH} caracteres o menos.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    trimmedEmail,
    trimmedName: trimmedEmail,
    trimmedComment,
    errors,
  };
}

const EXTENSION_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

export function resolveEffectiveMimeType(mimeType: string, fileName?: string): string {
  const normalized = mimeType.toLowerCase().trim();
  if (
    (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalized) ||
    (ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(normalized)
  ) {
    return normalized;
  }
  if ((!normalized || normalized === 'application/octet-stream') && fileName) {
    const dotIndex = fileName.lastIndexOf('.');
    if (dotIndex !== -1) {
      const ext = fileName.slice(dotIndex).toLowerCase();
      if (EXTENSION_TO_MIME[ext]) {
        return EXTENSION_TO_MIME[ext];
      }
    }
  }
  return normalized;
}

export interface MediaValidationInput {
  mimeType: string;
  sizeBytes: number;
  durationSeconds?: number;
  fileName?: string;
}

export interface MediaValidationResult {
  valid: boolean;
  kind?: 'image' | 'video';
  resolvedMimeType?: string;
  error?: string;
}

export function validateMediaFile(input: MediaValidationInput): MediaValidationResult {
  const normalizedMime = resolveEffectiveMimeType(input.mimeType, input.fileName);

  if ((ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalizedMime)) {
    if (input.sizeBytes <= 0) {
      return { valid: false, error: 'El archivo de imagen seleccionado está vacío.' };
    }
    if (input.sizeBytes > MAX_IMAGE_BYTES) {
      return { valid: false, error: 'Las imágenes deben pesar 10 MB o menos.' };
    }
    return { valid: true, kind: 'image', resolvedMimeType: normalizedMime };
  }

  if ((ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(normalizedMime)) {
    if (input.sizeBytes <= 0) {
      return { valid: false, error: 'El archivo de video seleccionado está vacío.' };
    }
    if (input.sizeBytes > MAX_VIDEO_BYTES) {
      return { valid: false, error: 'Los videos deben pesar 25 MB o menos.' };
    }
    if (
      typeof input.durationSeconds === 'number' &&
      Number.isFinite(input.durationSeconds) &&
      input.durationSeconds > VIDEO_DURATION_TOLERANCE_SECONDS
    ) {
      return {
        valid: false,
        error: `El video debe durar ${MAX_VIDEO_DURATION_SECONDS} segundos o menos (el clip seleccionado dura ${input.durationSeconds.toFixed(1)} s).`,
      };
    }
    return { valid: true, kind: 'video', resolvedMimeType: normalizedMime };
  }

  return {
    valid: false,
    error: 'Tipo de archivo no compatible. Sube una imagen PNG, JPG, GIF o WEBP, o un video MP4, WEBM o MOV.',
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildTelegramShareUrl(submission: {
  name: string;
  comment: string;
  mediaUrl?: string;
}): string {
  const lines = [
    `Comentarios de HOLLOW DARKNESS (${submission.name})`,
    '',
    submission.comment,
  ];
  const shareTarget =
    submission.mediaUrl && /^https?:\/\//i.test(submission.mediaUrl)
      ? submission.mediaUrl
      : 'https://t.me';
  const text = encodeURIComponent(lines.join('\n'));
  return `https://t.me/share/url?url=${encodeURIComponent(shareTarget)}&text=${text}`;
}

export function buildMailtoUrl(
  adminEmail: string,
  submission: { name: string; comment: string },
): string {
  const safeEmail = adminEmail.trim();
  const subject = encodeURIComponent(`Comentarios de HOLLOW DARKNESS de ${submission.name}`);
  const body = encodeURIComponent(
    `Correo: ${submission.name}\n\nComentario:\n${submission.comment}`,
  );
  return `mailto:${encodeURIComponent(safeEmail)}?subject=${subject}&body=${body}`;
}
