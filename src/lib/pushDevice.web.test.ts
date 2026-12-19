import { onAlertTap, pushDevice, pushSupported } from '@/lib/pushDevice';

it('says the website cannot get alerts and never has a token', async () => {
  expect(pushSupported).toBe(false);
  expect(pushDevice.platform).toBe('web');
  await expect(pushDevice.token(true)).resolves.toBeNull();
});

it('opens nothing on alert taps and closes without error', () => {
  const open = jest.fn();
  const close = onAlertTap(open);
  expect(close).toEqual(expect.any(Function));
  expect(close()).toBeUndefined();
  expect(open).not.toHaveBeenCalled();
});
