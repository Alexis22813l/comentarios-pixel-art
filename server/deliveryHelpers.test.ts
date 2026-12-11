import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateFeedbackDelivery,
  isValidTelegramBotTokenFormat,
  normalizeTelegramBotToken,
  runTelegramWithRetry,
  type TelegramApiResponse,
} from './deliveryHelpers.ts';

test('normalizeTelegramBotToken strips quotes, key prefix, and leading bot prefix', () => {
  assert.equal(
    normalizeTelegramBotToken('  "123456789:AAH_testTokenValue1234567890"  '),
    '123456789:AAH_testTokenValue1234567890',
  );
  assert.equal(
    normalizeTelegramBotToken('TELEGRAM_BOT_TOKEN=bot123456789:AAH_testTokenValue1234567890'),
    '123456789:AAH_testTokenValue1234567890',
  );
  assert.equal(
    isValidTelegramBotTokenFormat('123456789:AAH_testTokenValue1234567890'),
    true,
  );
  assert.equal(isValidTelegramBotTokenFormat('@MiBot'), false);
  assert.equal(isValidTelegramBotTokenFormat('123456789'), false);
});

test('evaluateFeedbackDelivery returns 201 when Telegram or Gmail succeeds', () => {
  const tgOk = evaluateFeedbackDelivery({
    telegram: { status: 'sent', detail: 'ok', attemptedAt: '2026-01-01T00:00:00Z' },
    gmail: { status: 'not_configured', detail: 'no', attemptedAt: '2026-01-01T00:00:00Z' },
  });
  assert.equal(tgOk.delivered, true);
  assert.equal(tgOk.httpStatus, 201);

  const gmailOk = evaluateFeedbackDelivery({
    telegram: { status: 'failed', detail: 'err', attemptedAt: '2026-01-01T00:00:00Z' },
    gmail: { status: 'sent', detail: 'ok', attemptedAt: '2026-01-01T00:00:00Z' },
  });
  assert.equal(gmailOk.delivered, true);
  assert.equal(gmailOk.httpStatus, 201);
});

test('evaluateFeedbackDelivery returns 503 when neither channel is configured', () => {
  const unconfigured = evaluateFeedbackDelivery({
    telegram: { status: 'not_configured', detail: 'no', attemptedAt: '2026-01-01T00:00:00Z' },
    gmail: { status: 'not_configured', detail: 'no', attemptedAt: '2026-01-01T00:00:00Z' },
  });
  assert.equal(unconfigured.delivered, false);
  assert.equal(unconfigured.httpStatus, 503);
  assert.ok(unconfigured.userErrorMessage);
});

test('evaluateFeedbackDelivery returns 502 when configured channels fail', () => {
  const failed = evaluateFeedbackDelivery({
    telegram: { status: 'failed', detail: 'Forbidden', attemptedAt: '2026-01-01T00:00:00Z' },
    gmail: { status: 'not_configured', detail: 'no', attemptedAt: '2026-01-01T00:00:00Z' },
  });
  assert.equal(failed.delivered, false);
  assert.equal(failed.httpStatus, 502);
  assert.ok(failed.userErrorMessage);
});

test('runTelegramWithRetry retries on 429 and transient network errors before succeeding', async () => {
  let calls = 0;
  const sleepCalls: number[] = [];

  const result = await runTelegramWithRetry<TelegramApiResponse>(
    async () => {
      calls += 1;
      if (calls === 1) {
        return {
          httpStatus: 429,
          payload: { ok: false, description: 'Too Many Requests', parameters: { retry_after: 1 } },
        };
      }
      if (calls === 2) {
        throw new Error('ECONNRESET');
      }
      return {
        httpStatus: 200,
        payload: { ok: true },
      };
    },
    {
      maxAttempts: 3,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    },
  );

  assert.equal(calls, 3);
  assert.equal(result.payload.ok, true);
  assert.deepEqual(sleepCalls, [1000, 800]);
});

test('runTelegramWithRetry does not retry non-retryable 400 Bad Request', async () => {
  let calls = 0;
  const result = await runTelegramWithRetry(
    async () => {
      calls += 1;
      return {
        httpStatus: 400,
        payload: { ok: false, description: 'Bad Request: chat not found' },
      };
    },
    {
      maxAttempts: 3,
      sleepFn: async () => {},
    },
  );

  assert.equal(calls, 1);
  assert.equal(result.httpStatus, 400);
});
