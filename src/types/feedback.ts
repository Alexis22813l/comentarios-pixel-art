export type NotificationChannelStatus = 'sent' | 'not_configured' | 'failed';

export interface ChannelDeliveryResult {
  status: NotificationChannelStatus;
  detail: string;
  attemptedAt: string;
}

export interface FeedbackMedia {
  filename: string;
  originalName: string;
  mimeType: string;
  kind: 'image' | 'video';
  sizeBytes: number;
  durationSeconds?: number;
  url: string;
}

export interface FeedbackItem {
  id: string;
  name: string;
  comment: string;
  createdAt: string;
  media?: FeedbackMedia;
  notifications: {
    gmail: ChannelDeliveryResult;
    telegram: ChannelDeliveryResult;
  };
}

export interface NotificationSettingsPublic {
  adminEmail: string;
  gmailUser: string;
  hasGmailAppPassword: boolean;
  hasTelegramBotToken: boolean;
  telegramChatId: string;
  envManagedFields: string[];
}

export interface NotificationSettingsUpdate {
  adminEmail?: string;
  gmailUser?: string;
  gmailAppPassword?: string;
  clearGmailAppPassword?: boolean;
  telegramBotToken?: string;
  clearTelegramBotToken?: boolean;
  telegramChatId?: string;
}
