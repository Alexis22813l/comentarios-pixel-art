import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  FeedbackItem,
  NotificationSettingsPublic,
  NotificationSettingsUpdate,
} from '../src/types/feedback.ts';
import { normalizeTelegramBotToken } from './deliveryHelpers.ts';

export interface StoredNotificationSettings {
  adminEmail: string;
  gmailUser: string;
  gmailAppPassword: string;
  telegramBotToken: string;
  telegramChatId: string;
}

interface StoreData {
  adminPasscodeHash: string | null;
  settings: StoredNotificationSettings;
  feedback: FeedbackItem[];
}

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

const DEFAULT_SETTINGS: StoredNotificationSettings = {
  adminEmail: 'baironcastellanis12@gmail.com',
  gmailUser: '',
  gmailAppPassword: '',
  telegramBotToken: '',
  telegramChatId: '',
};

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function normalizeFeedbackItem(raw: FeedbackItem): FeedbackItem {
  const notifications = raw.notifications as unknown as {
    gmail?: FeedbackItem['notifications']['gmail'];
    telegram?: FeedbackItem['notifications']['telegram'];
  };
  return {
    ...raw,
    notifications: {
      gmail: notifications?.gmail ?? {
        status: 'not_configured',
        detail: 'Sin configurar',
        attemptedAt: raw.createdAt,
      },
      telegram: notifications?.telegram ?? {
        status: 'not_configured',
        detail: 'Sin configurar',
        attemptedAt: raw.createdAt,
      },
    },
  };
}

function readStore(): StoreData {
  ensureDirs();
  if (!fs.existsSync(STORE_PATH)) {
    return {
      adminPasscodeHash: null,
      settings: { ...DEFAULT_SETTINGS },
      feedback: [],
    };
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const rawSettings = (parsed.settings ?? {}) as Partial<StoredNotificationSettings>;
    return {
      adminPasscodeHash: typeof parsed.adminPasscodeHash === 'string' ? parsed.adminPasscodeHash : null,
      settings: {
        adminEmail:
          typeof rawSettings.adminEmail === 'string'
            ? rawSettings.adminEmail
            : DEFAULT_SETTINGS.adminEmail,
        gmailUser: typeof rawSettings.gmailUser === 'string' ? rawSettings.gmailUser : '',
        gmailAppPassword:
          typeof rawSettings.gmailAppPassword === 'string' ? rawSettings.gmailAppPassword : '',
        telegramBotToken:
          typeof rawSettings.telegramBotToken === 'string' ? rawSettings.telegramBotToken : '',
        telegramChatId:
          typeof rawSettings.telegramChatId === 'string' ? rawSettings.telegramChatId : '',
      },
      feedback: Array.isArray(parsed.feedback)
        ? parsed.feedback.map((item) => normalizeFeedbackItem(item))
        : [],
    };
  } catch {
    return {
      adminPasscodeHash: null,
      settings: { ...DEFAULT_SETTINGS },
      feedback: [],
    };
  }
}

function writeStore(data: StoreData): void {
  ensureDirs();
  const tempPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempPath, STORE_PATH);
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expected = Buffer.from(hexHash, 'hex');
  const actual = crypto.scryptSync(passcode, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function getAuthStatus(): { configured: boolean; envManaged: boolean } {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    return { configured: true, envManaged: true };
  }
  const store = readStore();
  return { configured: Boolean(store.adminPasscodeHash), envManaged: false };
}

export function claimAdminPasscode(passcode: string): boolean {
  if (process.env.ADMIN_PASSCODE?.trim()) {
    return false;
  }
  const store = readStore();
  if (store.adminPasscodeHash) {
    return false;
  }
  store.adminPasscodeHash = hashPasscode(passcode);
  writeStore(store);
  return true;
}

export function verifyAdminPasscode(passcode: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    const expected = crypto.createHash('sha256').update(envPass).digest();
    const actual = crypto.createHash('sha256').update(passcode).digest();
    return crypto.timingSafeEqual(expected, actual);
  }
  const store = readStore();
  if (!store.adminPasscodeHash) {
    return false;
  }
  return verifyPasscodeHash(passcode, store.adminPasscodeHash);
}

export function getEffectiveSettings(): {
  resolved: StoredNotificationSettings;
  envManagedFields: string[];
} {
  const store = readStore();
  const envManagedFields: string[] = [];

  const pick = (envKey: string, storedVal: string): string => {
    const envVal = process.env[envKey]?.trim();
    if (envVal) {
      envManagedFields.push(envKey);
      return envVal;
    }
    return storedVal;
  };

  return {
    resolved: {
      adminEmail: pick('ADMIN_EMAIL', store.settings.adminEmail),
      gmailUser: pick('GMAIL_USER', store.settings.gmailUser),
      gmailAppPassword: pick('GMAIL_APP_PASSWORD', store.settings.gmailAppPassword),
      telegramBotToken: normalizeTelegramBotToken(
        pick('TELEGRAM_BOT_TOKEN', store.settings.telegramBotToken),
      ),
      telegramChatId: pick('TELEGRAM_CHAT_ID', store.settings.telegramChatId).replace(/^["']|["']$/g, '').trim(),
    },
    envManagedFields,
  };
}

export function getPublicSettings(): NotificationSettingsPublic {
  const { resolved, envManagedFields } = getEffectiveSettings();
  return {
    adminEmail: resolved.adminEmail,
    gmailUser: resolved.gmailUser,
    hasGmailAppPassword: Boolean(resolved.gmailAppPassword),
    hasTelegramBotToken: Boolean(resolved.telegramBotToken),
    telegramChatId: resolved.telegramChatId,
    envManagedFields,
  };
}

export function updateSettings(patch: NotificationSettingsUpdate): NotificationSettingsPublic {
  const store = readStore();
  const next = { ...store.settings };

  if (typeof patch.adminEmail === 'string') {
    next.adminEmail = patch.adminEmail.trim().slice(0, 160);
  }
  if (typeof patch.gmailUser === 'string') {
    next.gmailUser = patch.gmailUser.trim().slice(0, 160);
  }
  if (patch.clearGmailAppPassword) {
    next.gmailAppPassword = '';
  } else if (typeof patch.gmailAppPassword === 'string' && patch.gmailAppPassword.trim()) {
    next.gmailAppPassword = patch.gmailAppPassword.trim().slice(0, 200);
  }

  if (patch.clearTelegramBotToken) {
    next.telegramBotToken = '';
  } else if (typeof patch.telegramBotToken === 'string' && patch.telegramBotToken.trim()) {
    next.telegramBotToken = normalizeTelegramBotToken(patch.telegramBotToken).slice(0, 200);
  }

  if (typeof patch.telegramChatId === 'string') {
    next.telegramChatId = patch.telegramChatId.trim().slice(0, 64);
  }

  store.settings = next;
  writeStore(store);
  return getPublicSettings();
}

export function listFeedback(): FeedbackItem[] {
  const store = readStore();
  return [...store.feedback].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export function addFeedback(item: FeedbackItem): FeedbackItem {
  const store = readStore();
  store.feedback.unshift(item);
  writeStore(store);
  return item;
}

export function deleteFeedbackById(id: string): boolean {
  const store = readStore();
  const target = store.feedback.find((item) => item.id === id);
  if (!target) return false;

  if (target.media?.filename) {
    const resolvedPath = path.resolve(UPLOADS_DIR, target.media.filename);
    if (resolvedPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
      fs.unlinkSync(resolvedPath);
    }
  }

  store.feedback = store.feedback.filter((item) => item.id !== id);
  writeStore(store);
  return true;
}
