import type { ChannelDeliveryResult } from '../src/types/feedback.ts';

export interface NotificationDispatchSummary {
  gmail: ChannelDeliveryResult;
  telegram: ChannelDeliveryResult;
}

export function normalizeTelegramBotToken(raw: string): string {
  let token = raw.trim();
  if (
    (token.startsWith('"') && token.endsWith('"')) ||
    (token.startsWith("'") && token.endsWith("'"))
  ) {
    token = token.slice(1, -1).trim();
  }
  if (/^TELEGRAM_BOT_TOKEN\s*=/i.test(token)) {
    token = token.replace(/^TELEGRAM_BOT_TOKEN\s*=/i, '').trim();
    if (
      (token.startsWith('"') && token.endsWith('"')) ||
      (token.startsWith("'") && token.endsWith("'"))
    ) {
      token = token.slice(1, -1).trim();
    }
  }
  if (/^bot\d+:/i.test(token)) {
    token = token.slice(3);
  }
  return token;
}

export function isValidTelegramBotTokenFormat(token: string): boolean {
  return /^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(token);
}

export interface FeedbackDeliveryDecision {
  delivered: boolean;
  httpStatus: 201 | 502 | 503;
  userErrorMessage?: string;
}

export function evaluateFeedbackDelivery(
  dispatch: NotificationDispatchSummary,
): FeedbackDeliveryDecision {
  if (dispatch.telegram.status === 'sent' || dispatch.gmail.status === 'sent') {
    return {
      delivered: true,
      httpStatus: 201,
    };
  }

  if (
    dispatch.telegram.status === 'not_configured' &&
    dispatch.gmail.status === 'not_configured'
  ) {
    return {
      delivered: false,
      httpStatus: 503,
      userErrorMessage:
        'Las notificaciones del administrador no están configuradas en este servidor. Avisa al administrador para que configure las variables de Telegram en el alojamiento.',
    };
  }

  return {
    delivered: false,
    httpStatus: 502,
    userErrorMessage:
      'No se pudo entregar tu comentario al administrador en este momento. Por favor, inténtalo de nuevo en unos segundos.',
  };
}

export interface TelegramApiResponse {
  ok?: boolean;
  description?: string;
  error_code?: number;
  parameters?: {
    retry_after?: number;
  };
}

export interface TelegramAttemptOutput<T extends TelegramApiResponse = TelegramApiResponse> {
  httpStatus: number;
  payload: T;
}

export async function runTelegramWithRetry<T extends TelegramApiResponse>(
  attemptFn: () => Promise<TelegramAttemptOutput<T>>,
  options?: {
    maxAttempts?: number;
    sleepFn?: (ms: number) => Promise<void>;
  },
): Promise<TelegramAttemptOutput<T>> {
  const maxAttempts = options?.maxAttempts ?? 3;
  const sleep =
    options?.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await attemptFn();
      if (result.httpStatus >= 200 && result.httpStatus < 300 && result.payload.ok) {
        return result;
      }

      const retryAfterSec = result.payload.parameters?.retry_after;
      const isRetryableStatus = result.httpStatus === 429 || result.httpStatus >= 500;

      if (isRetryableStatus && attempt < maxAttempts) {
        const delayMs =
          typeof retryAfterSec === 'number' && retryAfterSec > 0
            ? Math.min(retryAfterSec * 1000, 5000)
            : 400 * attempt;
        await sleep(delayMs);
        continue;
      }

      return result;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await sleep(400 * attempt);
        continue;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('No se pudo conectar con Telegram después de varios intentos.');
}
