import { PhotoViewer } from '@/components/PhotoViewer';
import { cleanup, render } from '@/testing/web';

const mockModal = jest.fn();
// The web Modal treats every unknown animation as none, so the props it is given are read here instead.
jest.mock('react-native-web/dist/exports/Modal', () => ({
  __esModule: true,
  default: (props: { children: React.ReactNode }) => {
    mockModal(props);
    return props.children;
  },
}));
jest.mock('@/lib/supabase', () => ({ photoUrl: (p: string | null) => (p ? `https://cdn.test/${p}` : undefined) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

afterEach(cleanup);

describe('PhotoViewer modal', () => {
  it('opens at once, see-through and without an animation', async () => {
    await render(<PhotoViewer photos={[{ id: 'a', full: 'a.jpg', thumb: 'a-t.jpg' }]} title="Candy Lane" index={0} onIndex={jest.fn()} />);
    expect(mockModal).toHaveBeenLastCalledWith({
      visible: true,
      transparent: true,
      animationType: 'none',
      onRequestClose: expect.any(Function),
      'aria-label': 'Photos of Candy Lane',
      children: expect.anything(),
    });
  });
});
