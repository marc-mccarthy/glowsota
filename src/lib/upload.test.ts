import { ImageManipulator } from 'expo-image-manipulator';

import { supabase } from './supabase';
import { uploadClaimPhoto, uploadPhoto } from './upload';

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: { manipulate: jest.fn() },
}));

const resizes: object[] = [];
const upload = jest.fn();
const remove = jest.fn();
const rpc = jest.fn();
const bodies: Record<string, ArrayBuffer> = { 'blob:full': new ArrayBuffer(8), 'blob:thumb': new ArrayBuffer(2) };

beforeEach(() => {
  resizes.length = 0;
  let n = 0;
  jest.mocked(ImageManipulator.manipulate).mockImplementation(() => {
    const ctx = {
      resize: (size: object) => resizes.push(size),
      renderAsync: async () => ({
        saveAsync: async (opts: object) => {
          expect(opts).toEqual({ format: 'jpeg', compress: 0.8 });
          n += 1;
          return n === 1 ? { uri: 'blob:full', width: 2048, height: 1536 } : { uri: 'blob:thumb', width: 480, height: 360 };
        },
      }),
    };
    return ctx as never;
  });
  globalThis.fetch = jest.fn(async (uri: string) => ({ arrayBuffer: async () => bodies[uri] })) as never;
  upload.mockReset().mockResolvedValue({ error: null });
  remove.mockReset().mockResolvedValue({ error: null });
  rpc.mockReset().mockImplementation(async (fn: string) => (fn === 'photo_folder' ? { data: 'f1', error: null } : { error: null }));
  jest.spyOn(supabase.storage, 'from').mockReturnValue({ upload, remove } as never);
  jest.spyOn(supabase, 'rpc').mockImplementation(rpc);
});

afterEach(() => jest.restoreAllMocks());

const wide = { uri: 'file:pick.jpg', width: 4000, height: 3000 };

test('uploads a full and a thumb size under the display and a folder that never names the uploader, then registers the photo', async () => {
  await uploadPhoto('d1', wide);

  expect(resizes).toEqual([{ width: 2048 }, { width: 480 }]);
  expect(jest.mocked(supabase.storage.from).mock.calls).toEqual([['photos'], ['photos']]);
  const [[fullPath, fullBody, fullOpts], [thumbPath, thumbBody, thumbOpts]] = upload.mock.calls;
  expect(rpc).toHaveBeenCalledWith('photo_folder', { p_display: 'd1' });
  expect(fullPath).toMatch(/^d1\/f1\/\d+-[a-z0-9]+\.jpg$/);
  expect(thumbPath).toBe(fullPath.replace(/\.jpg$/, '_t.jpg'));
  expect(fullBody).toBe(bodies['blob:full']);
  expect(thumbBody).toBe(bodies['blob:thumb']);
  // A deleted photo must stop being served within an hour, so caches keep it no longer.
  expect(fullOpts).toEqual({ contentType: 'image/jpeg', cacheControl: '3600' });
  expect(thumbOpts).toEqual(fullOpts);
  expect(rpc).toHaveBeenCalledWith('add_photo', {
    p_display: 'd1', p_path_full: fullPath, p_path_thumb: thumbPath, p_width: 2048, p_height: 1536,
  });
});

test('resizes a tall photo by height and leaves a small one alone', async () => {
  await uploadPhoto('d1', { uri: 'file:tall.jpg', width: 3000, height: 4000 });
  expect(resizes).toEqual([{ height: 2048 }, { height: 480 }]);

  resizes.length = 0;
  await uploadPhoto('d1', { uri: 'file:small.jpg', width: 400, height: 300 });
  expect(resizes).toEqual([]);
});

test('resizes only a photo longer than the size it is made for, and a square one by width', async () => {
  await uploadPhoto('d1', { uri: 'file:edge.jpg', width: 2048, height: 400 });
  expect(resizes).toEqual([{ width: 480 }]);

  resizes.length = 0;
  await uploadPhoto('d1', { uri: 'file:square.jpg', width: 3000, height: 3000 });
  expect(resizes).toEqual([{ width: 2048 }, { width: 480 }]);
});

test('stops and throws when a storage upload fails', async () => {
  const failure = new Error('quota');
  upload.mockResolvedValueOnce({ error: failure });
  await expect(uploadPhoto('d1', wide)).rejects.toBe(failure);
  expect(upload).toHaveBeenCalledTimes(1);
  expect(rpc).not.toHaveBeenCalledWith('add_photo', expect.anything());
});

test('keeps the files when the reply to registering is lost, as the photo may be saved', async () => {
  const failure = { message: 'TypeError: Failed to fetch', code: '' };
  rpc.mockImplementation(async (fn: string) => (fn === 'photo_folder' ? { data: 'f1', error: null } : { error: failure }));
  await expect(uploadPhoto('d1', wide)).rejects.toBe(failure);
  expect(remove).not.toHaveBeenCalled();
});

test('throws when registering the photo fails', async () => {
  const failure = Object.assign(new Error('rate limited'), { code: 'P0001' });
  rpc.mockImplementation(async (fn: string) => (fn === 'photo_folder' ? { data: 'f1', error: null } : { error: failure }));
  await expect(uploadPhoto('d1', wide)).rejects.toBe(failure);
  const paths = upload.mock.calls.map((c) => c[0]);
  expect(remove).toHaveBeenCalledWith(paths);
});

test('removes the full size when the thumb upload fails', async () => {
  const failure = new Error('quota');
  upload.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: failure });
  await expect(uploadPhoto('d1', wide)).rejects.toBe(failure);
  expect(remove).toHaveBeenCalledWith([upload.mock.calls[0][0]]);
  expect(jest.mocked(supabase.storage.from).mock.calls).toEqual([['photos'], ['photos'], ['photos']]);
});

test('logs files it could not remove and still throws the first error', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const failure = new Error('quota');
  upload.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: failure });
  remove.mockResolvedValue({ error: { message: 'offline' } });
  await expect(uploadPhoto('d1', wide)).rejects.toBe(failure);
  expect(warn).toHaveBeenCalledWith('Could not remove unregistered photo files', 'offline');
});

test('keeps the files when the photo is registered', async () => {
  await uploadPhoto('d1', wide);
  expect(remove).not.toHaveBeenCalled();
});

test('uploads nothing when the photo folder cannot be fetched', async () => {
  const failure = new Error('offline');
  rpc.mockResolvedValueOnce({ data: null, error: failure });
  await expect(uploadPhoto('d1', wide)).rejects.toBe(failure);
  expect(upload).not.toHaveBeenCalled();
});

test('a claim photo goes, in one size, to the private claims bucket and is not added to the display', async () => {
  const path = await uploadClaimPhoto('d1', 'u1', wide);
  expect(resizes).toEqual([{ width: 1600 }]);
  expect(supabase.storage.from).toHaveBeenCalledWith('claims');
  expect(supabase.storage.from).not.toHaveBeenCalledWith('photos');
  expect(path).toMatch(/^u1\/d1\/\d+-[a-z0-9]+\.jpg$/);
  expect(upload.mock.calls.map((c) => c[0])).toEqual([path]);
  expect(rpc).not.toHaveBeenCalled();
});
