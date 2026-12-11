import path from 'node:path';
import fs from 'node:fs';
import nodemailer from 'nodemailer';
import type { ChannelDeliveryResult, FeedbackItem } from '../src/types/feedback.ts';
import { UPLOADS_DIR, getEffectiveSettings } from './store.ts';
import {
  isValidTelegramBotTokenFormat,
  normalizeTelegramBotToken,
  runTelegramWithRetry,
  type TelegramApiResponse,
} from './deliveryHelpers.ts';

interface NotificationDispatchResult {
  gmail: ChannelDeliveryResult;
  telegram: ChannelDeliveryResult;
}

const TELEGRAM_TEXT_TIMEOUT_MS = 15000;
const TELEGRAM_MEDIA_TIMEOUT_MS = 30000;

async function sendGmailNotification(
  item: FeedbackItem,
  appUrl: string,
): Promise<ChannelDeliveryResult> {
  const attemptedAt = new Date().toISOString();
  const { resolved } = getEffectiveSettings();

  if (!resolved.gmailUser || !resolved.gmailAppPassword || !resolved.adminEmail) {
    return {
      status: 'not_configured',
      detail: 'Las credenciales SMTP de Gmail aún no están configuradas.',
      attemptedAt,
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: resolved.gmailUser,
        pass: resolved.gmailAppPassword,
      },
    });

    const lines = [
      `Nuevo comentario recibido en Comentarios de HOLLOW DARKNESS`,
      ``,
      `Correo: ${item.name}`,
      `Fecha: ${new Date(item.createdAt).toLocaleString('es-ES')}`,
      ``,
      `Comentario:`,
      item.comment,
    ];

    const attachments: Array<{ filename: string; path: string }> = [];
    if (item.media) {
      const fullMediaUrl = appUrl ? `${appUrl.replace(/\/$/, '')}${item.media.url}` : item.media.url;
      const tipo = item.media.kind === 'image' ? 'imagen' : 'video';
      lines.push('', `Archivo adjunto (${tipo}): ${fullMediaUrl}`);

      const resolvedMediaPath = path.resolve(UPLOADS_DIR, item.media.filename);
      if (
        resolvedMediaPath.startsWith(UPLOADS_DIR + path.sep) &&
        fs.existsSync(resolvedMediaPath) &&
        item.media.sizeBytes <= 15 * 1024 * 1024
      ) {
        attachments.push({
          filename: item.media.originalName || item.media.filename,
          path: resolvedMediaPath,
        });
      }
    }

    await transporter.sendMail({
      from: `"Comentarios de HOLLOW DARKNESS" <${resolved.gmailUser}>`,
      to: resolved.adminEmail,
      subject: `[Comentarios de HOLLOW DARKNESS] Nuevo mensaje de ${item.name}`,
      text: lines.join('\n'),
      attachments,
    });

    return {
      status: 'sent',
      detail: `Correo enviado a ${resolved.adminEmail}`,
      attemptedAt,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'No se pudo enviar la notificación por Gmail.';
    console.error('[Gmail] Failed to send notification:', message);
    return {
      status: 'failed',
      detail: message,
      attemptedAt,
    };
  }
}

function formatTelegramError(status: number, description?: string): string {
  if (status === 404 || status === 401 || description === 'Not Found' || description === 'Unauthorized') {
    return 'Telegram rechazó el token del bot (Not Found). Verifica en @BotFather (/mybots → API Token) que el token de TELEGRAM_BOT_TOKEN esté completo, sin espacios, sin comillas y sin la palabra "bot" al inicio.';
  }
  return description || `Telegram respondió con HTTP ${status}`;
}

async function sendTelegramTextMessage(
  botToken: string,
  chatId: string,
  text: string,
): Promise<void> {
  const endpoint = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;
  const result = await runTelegramWithRetry(async () => {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 4096),
      }),
      signal: AbortSignal.timeout(TELEGRAM_TEXT_TIMEOUT_MS),
    });
    const payload = (await response.json().catch(() => ({}))) as TelegramApiResponse;
    return { httpStatus: response.status, payload };
  });

  if (result.httpStatus < 200 || result.httpStatus >= 300 || !result.payload.ok) {
    throw new Error(formatTelegramError(result.httpStatus, result.payload.description));
  }
}

async function sendTelegramMediaUpload(
  botToken: string,
  chatId: string,
  methodName: 'sendPhoto' | 'sendVideo' | 'sendDocument',
  fieldName: 'photo' | 'video' | 'document',
  buffer: Buffer,
  mimeType: string,
  filename: string,
  caption: string,
): Promise<{ ok: boolean; description?: string }> {
  const endpoint = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/${methodName}`;
  const result = await runTelegramWithRetry(async () => {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', caption.slice(0, 1024));
    const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
    form.append(fieldName, blob, filename);

    const response = await fetch(endpoint, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(TELEGRAM_MEDIA_TIMEOUT_MS),
    });
    const payload = (await response.json().catch(() => ({}))) as TelegramApiResponse;
    return { httpStatus: response.status, payload };
  });

  return {
    ok: result.httpStatus >= 200 && result.httpStatus < 300 && Boolean(result.payload.ok),
    description: result.payload.description,
  };
}

async function sendTelegramNotification(
  item: FeedbackItem,
  appUrl: string,
): Promise<ChannelDeliveryResult> {
  const attemptedAt = new Date().toISOString();
  const { resolved } = getEffectiveSettings();

  if (!resolved.telegramBotToken || !resolved.telegramChatId) {
    return {
      status: 'not_configured',
      detail: 'Las notificaciones de Telegram aún no están configuradas.',
      attemptedAt,
    };
  }

  const botToken = normalizeTelegramBotToken(resolved.telegramBotToken);
  const chatId = resolved.telegramChatId;
  if (!isValidTelegramBotTokenFormat(botToken)) {
    return {
      status: 'failed',
      detail:
        'El formato de TELEGRAM_BOT_TOKEN no es válido. Debe verse como 123456789:AAH... (obtenido de @BotFather, sin comillas ni prefijo "bot").',
      attemptedAt,
    };
  }
  const caption = `Comentarios de HOLLOW DARKNESS\nCorreo: ${item.name}\n\n${item.comment}`;

  try {
    if (item.media) {
      const resolvedMediaPath = path.resolve(UPLOADS_DIR, item.media.filename);
      const maxUploadBytes = item.media.kind === 'image' ? 10 * 1024 * 1024 : 25 * 1024 * 1024;
      if (
        resolvedMediaPath.startsWith(UPLOADS_DIR + path.sep) &&
        fs.existsSync(resolvedMediaPath) &&
        item.media.sizeBytes <= maxUploadBytes
      ) {
        const buffer = fs.readFileSync(resolvedMediaPath);
        const filename = item.media.originalName || item.media.filename;
        const primaryMethod = item.media.kind === 'image' ? 'sendPhoto' : 'sendVideo';
        const primaryField = item.media.kind === 'image' ? 'photo' : 'video';

        try {
          const primaryRes = await sendTelegramMediaUpload(
            botToken,
            chatId,
            primaryMethod,
            primaryField,
            buffer,
            item.media.mimeType,
            filename,
            caption,
          );

          if (primaryRes.ok) {
            if (caption.length > 1024) {
              await sendTelegramTextMessage(botToken, chatId, caption);
            }
            return {
              status: 'sent',
              detail: `Mensaje y archivo enviados por Telegram al chat ${chatId}`,
              attemptedAt,
            };
          }

          console.warn(
            `[Telegram] ${primaryMethod} rejected media (${primaryRes.description ?? 'unknown'}), retrying as sendDocument`,
          );
        } catch (primaryErr) {
          console.warn(
            `[Telegram] ${primaryMethod} threw error, retrying as sendDocument:`,
            primaryErr instanceof Error ? primaryErr.message : primaryErr,
          );
        }

        // Fallback 1: sendDocument accepts arbitrary image dimensions and MOV/WEBM video files
        try {
          const docRes = await sendTelegramMediaUpload(
            botToken,
            chatId,
            'sendDocument',
            'document',
            buffer,
            item.media.mimeType,
            filename,
            caption,
          );
          if (docRes.ok) {
            if (caption.length > 1024) {
              await sendTelegramTextMessage(botToken, chatId, caption);
            }
            return {
              status: 'sent',
              detail: `Mensaje y archivo adjunto enviados por Telegram al chat ${chatId}`,
              attemptedAt,
            };
          }
          console.warn(
            `[Telegram] sendDocument rejected media (${docRes.description ?? 'unknown'}), falling back to text message`,
          );
        } catch (docErr) {
          console.warn(
            '[Telegram] sendDocument threw error, falling back to text message:',
            docErr instanceof Error ? docErr.message : docErr,
          );
        }
      }

      // Fallback 2: always deliver the text comment even if the media upload fails
      const fullMediaUrl = appUrl ? `${appUrl.replace(/\/$/, '')}${item.media.url}` : item.media.url;
      await sendTelegramTextMessage(botToken, chatId, `${caption}\n\nArchivo adjunto: ${fullMediaUrl}`);
      return {
        status: 'sent',
        detail: `Mensaje enviado por Telegram al chat ${chatId}`,
        attemptedAt,
      };
    }

    await sendTelegramTextMessage(botToken, chatId, caption);
    return {
      status: 'sent',
      detail: `Mensaje enviado por Telegram al chat ${chatId}`,
      attemptedAt,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'No se pudo enviar la notificación por Telegram.';
    console.error('[Telegram] Failed to send notification:', message);
    return {
      status: 'failed',
      detail: message,
      attemptedAt,
    };
  }
}

export async function dispatchAdminNotifications(
  item: FeedbackItem,
  appUrl: string,
): Promise<NotificationDispatchResult> {
  const [gmail, telegram] = await Promise.all([
    sendGmailNotification(item, appUrl),
    sendTelegramNotification(item, appUrl),
  ]);
  return { gmail, telegram };
}

export async function detectTelegramChatId(botTokenInput?: string): Promise<{
  chatId: string;
  label: string;
}> {
  const { resolved } = getEffectiveSettings();
  const token = normalizeTelegramBotToken(botTokenInput || resolved.telegramBotToken || '');
  if (!token) {
    throw new Error('Ingresa o guarda primero el token del bot de Telegram.');
  }
  if (!isValidTelegramBotTokenFormat(token)) {
    throw new Error(
      'El formato del token no es válido. Debe verse como 123456789:AAH... (copiado de @BotFather, sin espacios, comillas ni "bot" al inicio).',
    );
  }

  interface TelegramChatInfo {
    id?: number;
    username?: string;
    first_name?: string;
    title?: string;
  }

  const endpoint = `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates?limit=20`;
  const response = await fetch(endpoint, {
    method: 'GET',
    signal: AbortSignal.timeout(TELEGRAM_TEXT_TIMEOUT_MS),
  });
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    description?: string;
    result?: Array<{
      message?: { chat?: TelegramChatInfo };
      channel_post?: { chat?: TelegramChatInfo };
    }>;
  };

  if (!response.ok || !data.ok) {
    throw new Error(formatTelegramError(response.status, data.description));
  }

  const updates = Array.isArray(data.result) ? [...data.result].reverse() : [];
  for (const update of updates) {
    const chat = update.message?.chat || update.channel_post?.chat;
    if (chat && typeof chat.id === 'number') {
      const label =
        chat.title ||
        chat.first_name ||
        (chat.username ? `@${chat.username}` : `Chat ${chat.id}`);
      return {
        chatId: String(chat.id),
        label,
      };
    }
  }

  throw new Error(
    'No se encontraron mensajes recientes. Abre tu bot en Telegram, pulsa Iniciar (/start) o envíale "hola" y vuelve a intentar.',
  );
}
