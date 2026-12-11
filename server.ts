import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import {
  MAX_VIDEO_BYTES,
  resolveEffectiveMimeType,
  validateFeedbackFields,
  validateMediaFile,
} from './src/utils/feedbackValidation.ts';
import {
  UPLOADS_DIR,
  addFeedback,
  claimAdminPasscode,
  deleteFeedbackById,
  getAuthStatus,
  getPublicSettings,
  listFeedback,
  updateSettings,
  verifyAdminPasscode,
} from './server/store.ts';
import { detectTelegramChatId, dispatchAdminNotifications } from './server/notifications.ts';
import { evaluateFeedbackDelivery } from './server/deliveryHelpers.ts';
import type { FeedbackItem, FeedbackMedia, NotificationSettingsUpdate } from './src/types/feedback.ts';

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SAFE_MEDIA_FILENAME_RE = /^[a-f0-9-]+\.(png|jpg|jpeg|webp|gif|mp4|webm|mov)$/i;

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

function signAdminToken(): string {
  const payload = Buffer.from(
    JSON.stringify({ role: 'admin', exp: Date.now() + 24 * 60 * 60 * 1000 }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Se requiere autenticación.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Sesión inválida o expirada.' });
    return;
  }
  next();
}

function resolveRequestBaseUrl(req: Request): string {
  const envAppUrl = process.env.APP_URL?.trim();
  if (envAppUrl && envAppUrl !== 'MY_APP_URL') {
    return envAppUrl;
  }
  const host = req.get('host');
  if (!host) return '';
  return `${req.protocol}://${host}`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_VIDEO_BYTES,
      files: 1,
    },
  });

  // Public feedback submission endpoint
  app.post(
    '/api/feedback',
    (req, res, next) => {
      upload.single('media')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(400).json({ error: 'El archivo adjunto supera el tamaño máximo de 25 MB.' });
            return;
          }
          res.status(400).json({ error: err.message });
          return;
        }
        if (err) {
          res.status(400).json({ error: 'Solicitud de carga no válida.' });
          return;
        }
        next();
      });
    },
    async (req: Request, res: Response) => {
      try {
        const fieldValidation = validateFeedbackFields({
          email: req.body?.email ?? req.body?.name,
          comment: req.body?.comment,
        });

        if (!fieldValidation.valid) {
          res.status(400).json({
            error:
              fieldValidation.errors.email ||
              fieldValidation.errors.comment ||
              'Campos de comentario no válidos.',
            errors: fieldValidation.errors,
          });
          return;
        }

        let savedMedia: FeedbackMedia | undefined;
        const uploadedFile = req.file;

        if (uploadedFile) {
          const parsedDuration = req.body?.mediaDurationSeconds
            ? Number(req.body.mediaDurationSeconds)
            : undefined;
          const effectiveMime = resolveEffectiveMimeType(
            uploadedFile.mimetype,
            uploadedFile.originalname,
          );
          const mediaValidation = validateMediaFile({
            mimeType: effectiveMime,
            fileName: uploadedFile.originalname,
            sizeBytes: uploadedFile.size,
            durationSeconds:
              typeof parsedDuration === 'number' && Number.isFinite(parsedDuration)
                ? parsedDuration
                : undefined,
          });

          if (!mediaValidation.valid || !mediaValidation.kind) {
            res.status(400).json({ error: mediaValidation.error ?? 'Archivo multimedia no válido.' });
            return;
          }

          const finalMime = mediaValidation.resolvedMimeType || effectiveMime;
          const ext = MIME_TO_EXT[finalMime];
          if (!ext) {
            res.status(400).json({ error: 'Formato multimedia no compatible.' });
            return;
          }

          const filename = `${crypto.randomUUID()}${ext}`;
          const targetPath = path.resolve(UPLOADS_DIR, filename);
          if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
            res.status(400).json({ error: 'Destino de archivo no válido.' });
            return;
          }

          fs.writeFileSync(targetPath, uploadedFile.buffer);

          savedMedia = {
            filename,
            originalName: path.basename(uploadedFile.originalname || filename).slice(0, 120),
            mimeType: finalMime,
            kind: mediaValidation.kind,
            sizeBytes: uploadedFile.size,
            durationSeconds:
              mediaValidation.kind === 'video' &&
              typeof parsedDuration === 'number' &&
              Number.isFinite(parsedDuration)
                ? Number(parsedDuration.toFixed(1))
                : undefined,
            url: `/api/media/${filename}`,
          };
        }

        const item: FeedbackItem = {
          id: crypto.randomUUID(),
          name: fieldValidation.trimmedEmail,
          comment: fieldValidation.trimmedComment,
          createdAt: new Date().toISOString(),
          media: savedMedia,
          notifications: {
            gmail: {
              status: 'not_configured',
              detail: 'Envío pendiente',
              attemptedAt: new Date().toISOString(),
            },
            telegram: {
              status: 'not_configured',
              detail: 'Envío pendiente',
              attemptedAt: new Date().toISOString(),
            },
          },
        };

        const dispatchResult = await dispatchAdminNotifications(item, resolveRequestBaseUrl(req));
        item.notifications = dispatchResult;

        const deliveryDecision = evaluateFeedbackDelivery(dispatchResult);
        if (!deliveryDecision.delivered) {
          console.error('[Feedback] Delivery unsuccessful:', {
            id: item.id,
            httpStatus: deliveryDecision.httpStatus,
            telegram: dispatchResult.telegram,
            gmail: dispatchResult.gmail,
          });
          if (deliveryDecision.httpStatus === 502) {
            addFeedback(item);
          }
          res.status(deliveryDecision.httpStatus).json({
            error: deliveryDecision.userErrorMessage,
            notifications: item.notifications,
          });
          return;
        }

        addFeedback(item);

        res.status(201).json({
          id: item.id,
          message: '¡Gracias por tus comentarios!',
          notifications: item.notifications,
        });
      } catch (err) {
        console.error('Error submitting feedback:', err);
        res.status(500).json({
          error: 'No se pudo guardar el comentario en este momento. Inténtalo de nuevo.',
        });
      }
    },
  );

  // Serve uploaded images/videos safely
  app.get('/api/media/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!SAFE_MEDIA_FILENAME_RE.test(filename)) {
      res.status(404).json({ error: 'Archivo no encontrado.' });
      return;
    }
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Archivo no encontrado.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(targetPath);
  });

  // Admin auth status & claim/login
  app.get('/api/admin/auth-status', (_req: Request, res: Response) => {
    res.json(getAuthStatus());
  });

  app.post('/api/admin/claim', (req: Request, res: Response) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 128) {
      res.status(400).json({ error: 'El código de acceso debe tener entre 4 y 128 caracteres.' });
      return;
    }
    const claimed = claimAdminPasscode(passcode);
    if (!claimed) {
      res.status(409).json({ error: 'El código de acceso de administrador ya está configurado.' });
      return;
    }
    res.status(201).json({ token: signAdminToken() });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!passcode) {
      res.status(400).json({ error: 'El código de acceso es obligatorio.' });
      return;
    }
    if (!verifyAdminPasscode(passcode)) {
      res.status(401).json({ error: 'Código de acceso incorrecto.' });
      return;
    }
    res.json({ token: signAdminToken() });
  });

  // Protected admin routes
  app.get('/api/admin/feedback', requireAdmin, (_req: Request, res: Response) => {
    res.json({ items: listFeedback() });
  });

  app.delete('/api/admin/feedback/:id', requireAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!/^[a-f0-9-]{8,64}$/i.test(id)) {
      res.status(400).json({ error: 'ID de comentario no válido.' });
      return;
    }
    const deleted = deleteFeedbackById(id);
    if (!deleted) {
      res.status(404).json({ error: 'Comentario no encontrado.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.get('/api/admin/settings', requireAdmin, (_req: Request, res: Response) => {
    res.json({ settings: getPublicSettings() });
  });

  app.put('/api/admin/settings', requireAdmin, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as NotificationSettingsUpdate;
    const settings = updateSettings(body);
    res.json({ settings });
  });

  app.post('/api/admin/telegram-detect-chat', requireAdmin, async (req: Request, res: Response) => {
    try {
      const botToken = typeof req.body?.botToken === 'string' ? req.body.botToken : undefined;
      const detected = await detectTelegramChatId(botToken);
      res.json(detected);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'No se pudo detectar el Chat ID de Telegram.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/admin/test-notification', requireAdmin, async (req: Request, res: Response) => {
    const sampleItem: FeedbackItem = {
      id: 'test-notification',
      name: 'jugador@ejemplo.com',
      comment: 'Esta es una notificación de prueba desde Comentarios de HOLLOW DARKNESS.',
      createdAt: new Date().toISOString(),
      notifications: {
        gmail: { status: 'not_configured', detail: '', attemptedAt: '' },
        telegram: { status: 'not_configured', detail: '', attemptedAt: '' },
      },
    };
    const result = await dispatchAdminNotifications(sampleItem, resolveRequestBaseUrl(req));
    res.json({ result });
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.resolve(distDir, 'index.html');
  const serveBuiltClient =
    process.env.NODE_ENV === 'production' ||
    (process.env.RENDER === 'true' && fs.existsSync(distIndex));

  if (!serveBuiltClient) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(distIndex);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
