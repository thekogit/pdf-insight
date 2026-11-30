import { describe, expect, it } from 'vitest';
import { validateLocalBaseUrl } from '../../api/localModel';

describe('validateLocalBaseUrl SSRF guard', () => {
  it('allows http://127.0.0.1 and http://localhost URLs cleanly', () => {
    expect(validateLocalBaseUrl('http://127.0.0.1:1234/')).toBe('http://127.0.0.1:1234');
    expect(validateLocalBaseUrl('http://localhost:11434')).toBe('http://localhost:11434');
  });

  it('blocks non-loopback hosts, https/file schemes, credentials, and query strings', () => {
    expect(() => validateLocalBaseUrl('http://169.254.169.254/latest')).toThrow();
    expect(() => validateLocalBaseUrl('http://evil.example:1234')).toThrow();
    expect(() => validateLocalBaseUrl('https://127.0.0.1:1234')).toThrow();
    expect(() => validateLocalBaseUrl('http://user:pass@127.0.0.1:1234')).toThrow();
    expect(() => validateLocalBaseUrl('http://127.0.0.1:1234/?leak=1')).toThrow();
  });
});
