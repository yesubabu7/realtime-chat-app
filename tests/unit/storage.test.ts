import path from 'path';
import { publicUrl, signedUrl, storage, verifySignature } from '../../src/common/storage';

const parse = (url: string) => {
  const u = new URL(url, 'http://x');
  return {
    key: decodeURIComponent(u.pathname.replace(/^\/files\//, '')),
    expires: u.searchParams.get('expires')!,
    sig: u.searchParams.get('sig')!,
  };
};

describe('signed file URLs', () => {
  it('accepts a URL it signed', () => {
    const { key, expires, sig } = parse(signedUrl('attachments/c1/a.png'));
    expect(key).toBe('attachments/c1/a.png');
    expect(verifySignature(key, expires, sig)).toBe(true);
  });

  it('rejects a signature for another file', () => {
    const { expires, sig } = parse(signedUrl('attachments/c1/a.png'));
    expect(verifySignature('attachments/c2/secret.png', expires, sig)).toBe(false);
  });

  it('rejects a changed expiry (the expiry is part of what is signed)', () => {
    const { key, expires, sig } = parse(signedUrl('attachments/c1/a.png'));
    expect(verifySignature(key, String(Number(expires) + 3600), sig)).toBe(false);
  });

  it('rejects an expired link', () => {
    jest.useFakeTimers();
    const { key, expires, sig } = parse(signedUrl('attachments/c1/a.png', 60));
    jest.setSystemTime(Date.now() + 3 * 60 * 60 * 1000); // 3 hours later
    expect(verifySignature(key, expires, sig)).toBe(false);
    jest.useRealTimers();
  });

  it('rejects garbage without throwing', () => {
    expect(verifySignature('k', 'not-a-number', 'sig')).toBe(false);
    expect(verifySignature('k', '9999999999', '')).toBe(false);
  });

  it('rounds expiry up to the hour so the same URL can be cached', () => {
    expect(signedUrl('a/b.png')).toBe(signedUrl('a/b.png'));
  });

  it('builds unsigned public URLs for avatars', () => {
    expect(publicUrl('avatars/u1.webp')).toBe('/files/public/avatars/u1.webp');
  });
});

describe('storage keys', () => {
  it('resolves keys inside the upload folder', () => {
    expect(storage.absolutePath('attachments/c1/a.png')).toBe(
      path.resolve(process.env.UPLOAD_DIR!, 'attachments/c1/a.png'),
    );
  });

  it.each(['../secret.txt', 'attachments/../../etc/passwd', '/etc/passwd'])(
    'blocks path traversal: %s',
    (key) => {
      expect(() => storage.absolutePath(key)).toThrow('Invalid storage key');
    },
  );
});
