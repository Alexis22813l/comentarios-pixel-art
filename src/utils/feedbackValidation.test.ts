import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_COMMENT_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  buildMailtoUrl,
  buildTelegramShareUrl,
  formatFileSize,
  resolveEffectiveMimeType,
  validateFeedbackFields,
  validateMediaFile,
} from './feedbackValidation';

test('validateFeedbackFields rejects empty, invalid, or whitespace-only email and comment', () => {
  const emptyRes = validateFeedbackFields({ email: '   ', comment: '' });
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.errors.email);
  assert.ok(emptyRes.errors.comment);

  const invalidEmailRes = validateFeedbackFields({
    email: 'no-es-un-correo',
    comment: 'Error en nivel 1',
  });
  assert.equal(invalidEmailRes.valid, false);
  assert.ok(invalidEmailRes.errors.email);
  assert.equal(invalidEmailRes.errors.comment, undefined);
});

test('validateFeedbackFields rejects overly long inputs', () => {
  const res = validateFeedbackFields({
    email: `${'a'.repeat(MAX_EMAIL_LENGTH)}@example.com`,
    comment: 'b'.repeat(MAX_COMMENT_LENGTH + 1),
  });
  assert.equal(res.valid, false);
  assert.ok(res.errors.email);
  assert.ok(res.errors.comment);
});

test('validateFeedbackFields accepts valid trimmed email and comment', () => {
  const res = validateFeedbackFields({
    email: '  alex@ejemplo.com  ',
    comment: '  La animación de salto falla cerca de las escaleras.  ',
  });
  assert.equal(res.valid, true);
  assert.equal(res.trimmedEmail, 'alex@ejemplo.com');
  assert.equal(res.trimmedComment, 'La animación de salto falla cerca de las escaleras.');
  assert.deepEqual(res.errors, {});
});

test('validateMediaFile accepts valid image and <= 10s video', () => {
  const img = validateMediaFile({ mimeType: 'image/png', sizeBytes: 1024 * 500 });
  assert.equal(img.valid, true);
  assert.equal(img.kind, 'image');

  const vid = validateMediaFile({
    mimeType: 'video/mp4',
    sizeBytes: 1024 * 1024 * 4,
    durationSeconds: 9.8,
  });
  assert.equal(vid.valid, true);
  assert.equal(vid.kind, 'video');
});

test('validateMediaFile infers MIME type from filename when browser leaves mimeType empty or generic', () => {
  assert.equal(resolveEffectiveMimeType('', 'captura.JPG'), 'image/jpeg');
  assert.equal(resolveEffectiveMimeType('application/octet-stream', 'clip.mov'), 'video/quicktime');

  const mobileVideo = validateMediaFile({
    mimeType: '',
    fileName: 'grabacion.mp4',
    sizeBytes: 1024 * 1024,
    durationSeconds: 6.2,
  });
  assert.equal(mobileVideo.valid, true);
  assert.equal(mobileVideo.kind, 'video');
  assert.equal(mobileVideo.resolvedMimeType, 'video/mp4');
});

test('validateMediaFile rejects > 10s video, oversized files, and unsupported MIME types', () => {
  const tooLong = validateMediaFile({
    mimeType: 'video/webm',
    sizeBytes: 1024 * 1024,
    durationSeconds: 12.4,
  });
  assert.equal(tooLong.valid, false);
  assert.match(tooLong.error ?? '', /10 segundos/);

  const tooBigImage = validateMediaFile({
    mimeType: 'image/jpeg',
    sizeBytes: MAX_IMAGE_BYTES + 1,
  });
  assert.equal(tooBigImage.valid, false);

  const tooBigVideo = validateMediaFile({
    mimeType: 'video/mp4',
    sizeBytes: MAX_VIDEO_BYTES + 1,
    durationSeconds: 5,
  });
  assert.equal(tooBigVideo.valid, false);

  const badMime = validateMediaFile({
    mimeType: 'application/pdf',
    sizeBytes: 2048,
  });
  assert.equal(badMime.valid, false);
});

test('formatFileSize and notification URL helpers format cleanly', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(3 * 1024 * 1024), '3.0 MB');

  const tgUrl = buildTelegramShareUrl({
    name: 'Sam',
    comment: 'Error de sprite',
    mediaUrl: 'https://example.com/clip.mp4',
  });
  assert.ok(tgUrl.startsWith('https://t.me/share/url?url='));

  const mailUrl = buildMailtoUrl('admin@example.com', {
    name: 'Sam',
    comment: 'Error de sprite',
  });
  assert.ok(mailUrl.startsWith('mailto:admin%40example.com?subject='));
});
