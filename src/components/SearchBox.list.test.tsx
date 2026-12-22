import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';

import { SearchBox } from '@/components/SearchBox';
import { searchAll } from '@/lib/search';
import { cleanup, render, type } from '@/testing/web';

const mockList = jest.fn();
// The web list ignores how taps are kept while the keyboard is up, so the props it is given are read here instead.
jest.mock('react-native-web/dist/exports/ScrollView', () => ({
  __esModule: true,
  default: (props: { children: React.ReactNode }) => {
    mockList(props);
    return props.children;
  },
}));
jest.mock('@/lib/search', () => ({ MIN_QUERY: 3, searchAll: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ configured: true }));

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

describe('SearchBox result list', () => {
  it('lets a tap on a result through while the phone keyboard is up', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate'] });
    (searchAll as jest.Mock).mockResolvedValue({ rows: [{ kind: 'place', id: 'place:edina|', label: 'Edina', detail: '', lng: -93.35, lat: 44.89, zoom: 12 }], partial: false });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = await render(<QueryClientProvider client={client}><SearchBox near={null} onChoose={jest.fn()} listHeight={240} /></QueryClientProvider>);
    await type(container.querySelector('input')!, 'edi');
    for (const ms of [300, 0, 0]) await act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
    expect(mockList).toHaveBeenLastCalledWith({
      id: 'search-results',
      role: 'listbox',
      'aria-label': 'Search results',
      keyboardShouldPersistTaps: 'handled',
      style: { maxHeight: 240, borderTopWidth: 1, borderColor: '#27304f' },
      contentContainerStyle: { paddingVertical: 4 },
      children: expect.anything(),
    });
  });
});
