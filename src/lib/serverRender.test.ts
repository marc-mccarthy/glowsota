/**
 * @jest-environment @stryker-mutator/jest-runner/jest-env/node
 */
import { registerServiceWorker } from './pwa';
import { installErrorHandlers, reportError } from './telemetry';

describe('a static render on the server, with no window or location', () => {
  test('the page builds without them', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof location).toBe('undefined');
  });

  test('error reporting neither reads the page address nor adds listeners', () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => reportError(new Error('boom'))).not.toThrow();
    expect(() => installErrorHandlers()).not.toThrow();
  });

  test('the service worker is skipped rather than reading the page address', async () => {
    await expect(registerServiceWorker()).resolves.toBe(false);
  });
});
