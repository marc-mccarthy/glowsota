type Entry = { name: string; isDirectory(): boolean };
const { readdirSync, readFileSync } = jest.requireActual('node:fs');
const { dirname, join } = jest.requireActual('node:path');

const SRC: string = join(dirname(expect.getState().testPath), '..');

function sources(dir: string): string[] {
  return (readdirSync(dir, { withFileTypes: true }) as Entry[]).flatMap((e) => {
    const path: string = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx$/.test(e.name) && !/\.test\./.test(e.name) ? [path] : [];
  });
}

/** Each `<ScrollView ...>` opening tag in a file, up to its closing `>`. */
function scrollTags(text: string): string[] {
  // `=>` is tried first, or the `>` of an arrow function inside a prop would end the tag early.
  return [...text.matchAll(/<ScrollView\b(=>|[^>])*>/g)].map((m) => m[0]);
}

// In the apps a vertical scroll view without this swallows the first tap on a button while the keyboard is open:
// Post, Save name or Save tour only closed the keyboard and sent nothing (seen on the Android emulator).
describe('scroll views pass taps through an open keyboard', () => {
  const tags = sources(SRC).flatMap((file) => scrollTags(readFileSync(file, 'utf8') as string).map((tag) => ({ file, tag })));

  it('reads a whole tag, past an arrow function inside a prop', () => {
    const tag = '<ScrollView onScroll={(e) => go(e)} keyboardShouldPersistTaps="handled">';
    expect(scrollTags(`${tag}<Text />`)).toEqual([tag]);
  });

  it('finds the scroll views', () => {
    expect(tags.length).toBeGreaterThan(5);
  });

  it.each(tags.filter((t) => !/\bhorizontal\b/.test(t.tag)).map((t) => [t.file.slice(SRC.length + 1), t.tag]))(
    '%s keeps taps while typing',
    (_file, tag) => {
      expect(tag).toContain('keyboardShouldPersistTaps="handled"');
    },
  );
});
