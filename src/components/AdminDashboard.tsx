import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Lock,
  Mail,
  MessageSquare,
  Send,
  Settings,
  Trash2,
} from 'lucide-react';
import type {
  ChannelDeliveryResult,
  FeedbackItem,
  NotificationSettingsPublic,
} from '../types/feedback';
import {
  buildMailtoUrl,
  buildTelegramShareUrl,
  formatFileSize,
} from '../utils/feedbackValidation';

interface AdminDashboardProps {
  onNavigateHome: () => void;
}

function DeliveryStatusText({
  label,
  result,
}: {
  label: string;
  result: ChannelDeliveryResult;
}) {
  const toneClass =
    result.status === 'sent'
      ? 'text-emerald-700'
      : result.status === 'failed'
        ? 'text-rose-700'
        : 'text-slate-500';
  const statusLabel =
    result.status === 'sent'
      ? 'Enviado'
      : result.status === 'failed'
        ? 'Falló'
        : 'Sin configurar';

  return (
    <span className={`text-xs ${toneClass}`} title={result.detail}>
      {label}: <strong className="font-semibold">{statusLabel}</strong>
      {result.status === 'failed' && result.detail ? (
        <span className="ml-1 font-normal text-rose-600">({result.detail})</span>
      ) : null}
    </span>
  );
}

export function AdminDashboard({ onNavigateHome }: AdminDashboardProps) {
  const [authStatus, setAuthStatus] = useState<{
    loading: boolean;
    configured: boolean;
    envManaged: boolean;
  }>({ loading: true, configured: false, envManaged: false });

  // Token held strictly in React memory (never persisted in localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const [activeTab, setActiveTab] = useState<'inbox' | 'settings'>('inbox');
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [isLoadingItems, setIsLoadingItems] = useState(false);
  const [settings, setSettings] = useState<NotificationSettingsPublic | null>(null);

  // Settings form state
  const [adminEmail, setAdminEmail] = useState('');
  const [gmailUser, setGmailUser] = useState('');
  const [gmailAppPassword, setGmailAppPassword] = useState('');
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');

  const [settingsMessage, setSettingsMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isDetectingChat, setIsDetectingChat] = useState(false);
  const [isTestingNotification, setIsTestingNotification] = useState(false);
  const [testResult, setTestResult] = useState<{
    gmail: ChannelDeliveryResult;
    telegram: ChannelDeliveryResult;
  } | null>(null);

  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/auth-status')
      .then((res) => res.json())
      .then((data: { configured?: boolean; envManaged?: boolean }) => {
        if (!active) return;
        setAuthStatus({
          loading: false,
          configured: Boolean(data.configured),
          envManaged: Boolean(data.envManaged),
        });
      })
      .catch(() => {
        if (!active) return;
        setAuthStatus({ loading: false, configured: true, envManaged: false });
      });
    return () => {
      active = false;
    };
  }, []);

  const loadAdminData = useCallback(async (authToken: string) => {
    setIsLoadingItems(true);
    try {
      const [feedbackRes, settingsRes] = await Promise.all([
        fetch('/api/admin/feedback', {
          headers: { Authorization: `Bearer ${authToken}` },
        }),
        fetch('/api/admin/settings', {
          headers: { Authorization: `Bearer ${authToken}` },
        }),
      ]);

      if (feedbackRes.status === 401 || settingsRes.status === 401) {
        setToken(null);
        return;
      }

      const feedbackData = (await feedbackRes.json()) as { items?: FeedbackItem[] };
      const settingsData = (await settingsRes.json()) as {
        settings?: NotificationSettingsPublic;
      };

      setItems(Array.isArray(feedbackData.items) ? feedbackData.items : []);
      if (settingsData.settings) {
        const s = settingsData.settings;
        setSettings(s);
        setAdminEmail(s.adminEmail);
        setGmailUser(s.gmailUser);
        setTelegramChatId(s.telegramChatId);
      }
    } finally {
      setIsLoadingItems(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      void loadAdminData(token);
    }
  }, [token, loadAdminData]);

  const handleAuthSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthError(null);

    if (!authStatus.configured) {
      if (passcode.trim().length < 4) {
        setAuthError('El código de acceso debe tener al menos 4 caracteres.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setAuthError('Los códigos de acceso no coinciden.');
        return;
      }
    } else if (!passcode) {
      setAuthError('Por favor, ingresa tu código de acceso de administrador.');
      return;
    }

    setIsAuthenticating(true);
    try {
      const endpoint = authStatus.configured ? '/api/admin/login' : '/api/admin/claim';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error ?? 'Error de autenticación.');
        return;
      }
      setPasscode('');
      setConfirmPasscode('');
      setAuthStatus((prev) => ({ ...prev, configured: true }));
      setToken(data.token);
    } catch {
      setAuthError('Error de red al iniciar sesión.');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleSaveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;

    setIsSavingSettings(true);
    setSettingsMessage(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          adminEmail,
          gmailUser,
          gmailAppPassword: gmailAppPassword || undefined,
          telegramBotToken: telegramBotToken || undefined,
          telegramChatId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        settings?: NotificationSettingsPublic;
        error?: string;
      };
      if (!res.ok || !data.settings) {
        setSettingsMessage({
          type: 'error',
          text: data.error ?? 'No se pudo guardar la configuración de notificaciones.',
        });
        return;
      }
      setSettings(data.settings);
      setGmailAppPassword('');
      setTelegramBotToken('');
      setSettingsMessage({
        type: 'success',
        text: 'Configuración de notificaciones guardada.',
      });
    } catch {
      setSettingsMessage({
        type: 'error',
        text: 'Error de red al guardar la configuración.',
      });
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleDetectChatId = async () => {
    if (!token) return;
    setIsDetectingChat(true);
    setSettingsMessage(null);
    try {
      const res = await fetch('/api/admin/telegram-detect-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          botToken: telegramBotToken || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        chatId?: string;
        label?: string;
        error?: string;
      };
      if (!res.ok || !data.chatId) {
        setSettingsMessage({
          type: 'error',
          text: data.error ?? 'No se pudo detectar el Chat ID.',
        });
        return;
      }
      setTelegramChatId(data.chatId);
      setSettingsMessage({
        type: 'success',
        text: `Chat ID detectado (${data.label}: ${data.chatId}). Haz clic en "Guardar configuración" para activarlo.`,
      });
    } catch {
      setSettingsMessage({
        type: 'error',
        text: 'Error de red al consultar Telegram.',
      });
    } finally {
      setIsDetectingChat(false);
    }
  };

  const handleTestNotification = async () => {
    if (!token) return;
    setIsTestingNotification(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/test-notification', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        result?: { gmail: ChannelDeliveryResult; telegram: ChannelDeliveryResult };
      };
      if (res.ok && data.result) {
        setTestResult(data.result);
      }
    } finally {
      setIsTestingNotification(false);
    }
  };

  const handleDeleteItem = async (id: string) => {
    if (!token) return;
    const res = await fetch(`/api/admin/feedback/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }
    setPendingDeleteId(null);
  };

  if (authStatus.loading) {
    return (
      <div className="mx-auto w-full max-w-4xl py-12 text-center text-sm text-slate-600">
        Cargando panel de administración...
      </div>
    );
  }

  if (!token) {
    return (
      <div className="mx-auto w-full max-w-md space-y-4">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Volver al formulario</span>
        </button>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="mb-6 space-y-2">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {authStatus.configured
                ? 'Acceso de administrador'
                : 'Configurar código de acceso'}
            </h1>
            <p className="text-sm text-slate-600">
              {authStatus.configured
                ? 'Ingresa tu código de acceso para revisar los comentarios recibidos y configurar las notificaciones de Gmail o Telegram.'
                : 'Crea un código de acceso de administrador para proteger tu bandeja de comentarios y la configuración de notificaciones.'}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-passcode" className="block text-sm font-semibold text-slate-900">
                {authStatus.configured ? 'Código de acceso' : 'Crear código de acceso'}
              </label>
              <input
                id="admin-passcode"
                type="password"
                value={passcode}
                onChange={(event) => setPasscode(event.target.value)}
                placeholder="Ingresa el código de acceso"
                className="block min-h-[44px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              />
            </div>

            {!authStatus.configured && (
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-passcode-confirm"
                  className="block text-sm font-semibold text-slate-900"
                >
                  Confirmar código de acceso
                </label>
                <input
                  id="admin-passcode-confirm"
                  type="password"
                  value={confirmPasscode}
                  onChange={(event) => setConfirmPasscode(event.target.value)}
                  placeholder="Vuelve a ingresar el código de acceso"
                  className="block min-h-[44px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
                />
              </div>
            )}

            {authError && (
              <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-rose-600">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{authError}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={isAuthenticating}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isAuthenticating
                ? 'Verificando...'
                : authStatus.configured
                  ? 'Desbloquear bandeja'
                  : 'Guardar código y continuar'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const isAnyChannelConfigured = Boolean(
    settings &&
      (settings.hasGmailAppPassword ||
        (settings.hasTelegramBotToken && settings.telegramChatId)),
  );

  const isTelegramEnvManaged = Boolean(
    settings &&
      settings.envManagedFields.includes('TELEGRAM_BOT_TOKEN') &&
      settings.envManagedFields.includes('TELEGRAM_CHAT_ID'),
  );

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Página pública de comentarios</span>
          </button>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Bandeja de comentarios y notificaciones
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('inbox')}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'inbox'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Comentarios ({items.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Configurar Gmail y Telegram</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setToken(null)}
            className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Bloquear
          </button>
        </div>
      </div>

      {activeTab === 'inbox' ? (
        <div className="space-y-4">
          {settings && !isAnyChannelConfigured && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm">
              <p className="text-slate-700">
                Las notificaciones automáticas aún no están configuradas. Conecta Telegram o Gmail para recibir alertas al instante cuando llegue un nuevo comentario.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="inline-flex min-h-[36px] items-center rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
              >
                Configurar notificaciones
              </button>
            </div>
          )}

          {settings && isAnyChannelConfigured && !isTelegramEnvManaged && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-3.5 text-sm text-amber-900">
              <p className="leading-relaxed">
                <strong>Aviso para enlaces compartidos:</strong> tu configuración actual de Telegram está guardada solo en este servidor temporal. Para que los comentarios de todo tu grupo lleguen siempre sin perderse al abrir copias nuevas del servidor, configura <code className="font-mono text-xs">TELEGRAM_BOT_TOKEN</code> y <code className="font-mono text-xs">TELEGRAM_CHAT_ID</code> en las variables de entorno / Secretos antes de publicar.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="inline-flex min-h-[36px] items-center rounded-lg border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                Ver detalles
              </button>
            </div>
          )}

          {isLoadingItems ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Cargando comentarios recibidos...
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
              <p className="text-base font-semibold text-slate-900">Aún no hay comentarios</p>
              <p className="text-sm text-slate-600">
                Comparte el enlace público con los jugadores. Los nuevos comentarios aparecerán aquí y activarán tus notificaciones configuradas.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              {items.map((item) => (
                <article key={item.id} className="p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <h2 className="text-base font-bold text-slate-900">{item.name}</h2>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <time
                          dateTime={item.createdAt}
                          className="font-mono text-xs tabular-nums text-slate-500"
                        >
                          {new Date(item.createdAt).toLocaleString('es-ES')}
                        </time>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <DeliveryStatusText label="Gmail" result={item.notifications.gmail} />
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <DeliveryStatusText label="Telegram" result={item.notifications.telegram} />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <a
                        href={buildMailtoUrl(settings?.adminEmail || 'baironcastellanis12@gmail.com', {
                          name: item.name,
                          comment: item.comment,
                        })}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Correo</span>
                      </a>
                      <a
                        href={buildTelegramShareUrl({
                          name: item.name,
                          comment: item.comment,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Telegram</span>
                      </a>

                      {pendingDeleteId === item.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="inline-flex min-h-[36px] items-center rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 whitespace-nowrap shrink-0"
                          >
                            Confirmar eliminación
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(null)}
                            className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(item.id)}
                          aria-label={`Eliminar comentario de ${item.name}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                    {item.comment}
                  </p>

                  {item.media && (
                    <div className="space-y-2">
                      <div className="text-xs text-slate-500">
                        <span>{item.media.originalName}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">
                          {formatFileSize(item.media.sizeBytes)}
                        </span>
                        {typeof item.media.durationSeconds === 'number' && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono tabular-nums">
                              {item.media.durationSeconds.toFixed(1)} s
                            </span>
                          </>
                        )}
                      </div>
                      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                        {item.media.kind === 'image' ? (
                          <img
                            src={item.media.url}
                            alt={`Archivo adjunto de ${item.name}`}
                            className="max-h-72 w-full object-contain bg-white"
                          />
                        ) : (
                          <video
                            src={item.media.url}
                            controls
                            className="max-h-72 w-full bg-slate-950"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
        <form
          onSubmit={handleSaveSettings}
          className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8"
        >
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900">Canales de notificación automática</h2>
            <p className="text-sm text-slate-600">
              Configura Telegram y/o Gmail abajo para recibir alertas al instante cada vez que un jugador envíe un comentario.
            </p>
          </div>

          {/* Sección de Telegram */}
          <section className="space-y-4 border-t border-slate-200 pt-5">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">Notificaciones por Telegram</h3>
              <p className="text-xs text-slate-500">
                1) Crea un bot hablando con <strong>@BotFather</strong> en Telegram (/newbot) y pega el token. 2) Envía un mensaje a tu bot y pulsa «Detectar Chat ID».
              </p>
            </div>

            {isTelegramEnvManaged ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 space-y-1">
                <p>
                  <strong>Variables de entorno activas:</strong>{' '}
                  <code className="font-mono">TELEGRAM_BOT_TOKEN</code> y{' '}
                  <code className="font-mono">TELEGRAM_CHAT_ID</code> están configuradas de forma permanente para todas las instancias del enlace compartido.
                </p>
                <p className="text-emerald-800">
                  Si necesitas corregir el token o el Chat ID, edítalos directamente en <strong>Configuración / Secretos</strong> (ícono de engranaje arriba a la derecha), ya que las variables de entorno tienen prioridad sobre este formulario.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-900 space-y-1.5">
                <p>
                  <strong>Importante para grupos y enlaces públicos:</strong> guardar los datos en este formulario solo los almacena en este contenedor temporal. Si muchas personas abren el enlace a la vez, la nube puede abrir instancias nuevas sin estos datos.
                </p>
                <p>
                  Para garantizar la entrega al 100%, añade estas variables de entorno / Secretos en la configuración de tu plataforma y vuelve a publicar:
                </p>
                <p className="font-mono text-[11px] text-amber-950">
                  TELEGRAM_BOT_TOKEN · TELEGRAM_CHAT_ID{telegramChatId ? `=${telegramChatId}` : ''} · ADMIN_PASSCODE
                </p>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="telegram-bot-token" className="block text-xs font-semibold text-slate-700">
                  Token del bot de Telegram{' '}
                  {settings?.hasTelegramBotToken ? '(Guardado — escribe uno nuevo para reemplazarlo)' : ''}
                </label>
                <input
                  id="telegram-bot-token"
                  type="password"
                  value={telegramBotToken}
                  onChange={(e) => setTelegramBotToken(e.target.value)}
                  placeholder={
                    settings?.hasTelegramBotToken
                      ? '••••••••••••••••'
                      : 'Ej. 123456789:ABCdefGHIjklMNO...'
                  }
                  className="block min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="telegram-chat-id" className="block text-xs font-semibold text-slate-700">
                  ID del chat de Telegram
                </label>
                <div className="flex gap-2">
                  <input
                    id="telegram-chat-id"
                    type="text"
                    value={telegramChatId}
                    onChange={(e) => setTelegramChatId(e.target.value)}
                    placeholder="Ej. 123456789"
                    className="block min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={handleDetectChatId}
                    disabled={isDetectingChat}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {isDetectingChat ? 'Buscando...' : 'Detectar Chat ID'}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Sección de Gmail */}
          <section className="space-y-4 border-t border-slate-200 pt-5">
            <h3 className="text-base font-semibold text-slate-900">Notificaciones por Gmail</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="admin-email" className="block text-xs font-semibold text-slate-700">
                  Correo del administrador destinatario
                </label>
                <input
                  id="admin-email"
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="tucorreo@gmail.com"
                  className="block min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="gmail-user" className="block text-xs font-semibold text-slate-700">
                  Correo remitente de Gmail
                </label>
                <input
                  id="gmail-user"
                  type="email"
                  value={gmailUser}
                  onChange={(e) => setGmailUser(e.target.value)}
                  placeholder="remitente@gmail.com"
                  className="block min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="gmail-app-password" className="block text-xs font-semibold text-slate-700">
                Contraseña de aplicación de Gmail{' '}
                {settings?.hasGmailAppPassword ? '(Guardada — escribe una nueva para reemplazarla)' : ''}
              </label>
              <input
                id="gmail-app-password"
                type="password"
                value={gmailAppPassword}
                onChange={(e) => setGmailAppPassword(e.target.value)}
                placeholder={
                  settings?.hasGmailAppPassword
                    ? '••••••••••••••••'
                    : 'Contraseña de aplicación de Google (16 caracteres)'
                }
                className="block min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <p className="text-xs text-slate-500">
                Genera una contraseña de aplicación en la configuración de seguridad de tu cuenta de Google (requiere verificación en 2 pasos).
              </p>
            </div>
          </section>

          {settingsMessage && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-sm ${
                settingsMessage.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {settingsMessage.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{settingsMessage.text}</span>
            </div>
          )}

          {testResult && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1 text-slate-700">
              <p>
                <strong>Telegram:</strong> {testResult.telegram.status} — {testResult.telegram.detail}
              </p>
              <p>
                <strong>Gmail:</strong> {testResult.gmail.status} — {testResult.gmail.detail}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={isSavingSettings}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isSavingSettings ? 'Guardando...' : 'Guardar configuración'}
            </button>
            <button
              type="button"
              onClick={handleTestNotification}
              disabled={isTestingNotification}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isTestingNotification ? 'Enviando prueba...' : 'Enviar notificación de prueba'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
