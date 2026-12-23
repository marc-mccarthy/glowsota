import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: (() => void)[] = [];

export async function render(ui: ReactElement) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  await act(async () => root.render(ui));
  const unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
  mounted.push(unmount);
  return {
    container,
    rerender: (next: ReactElement) => act(async () => root.render(next)),
    unmount: () => {
      mounted.splice(mounted.indexOf(unmount), 1);
      unmount();
    },
  };
}

export function cleanup() {
  for (const unmount of mounted.splice(0)) unmount();
}

export const press = (el: Element) => act(async () => (el as HTMLElement).click());

export function type(el: Element, text: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  return act(async () => {
    // React ignores a value set on the element itself, so typing goes through the browser's own setter.
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

export const submit = (el: Element) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));

export const settle = () => act(async () => {});
