import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: (() => void)[] = [];

/** Renders into the test page as the web app would and waits for effects and resolved promises. */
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

/** Unmounts everything `render` put on the page; call it in `afterEach`. */
export function cleanup() {
  for (const unmount of mounted.splice(0)) unmount();
}

export const press = (el: Element) => act(async () => (el as HTMLElement).click());

/** Types into a text box the way React sees a person typing. */
export function type(el: Element, text: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  return act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Presses Enter in a text box, which fires `onSubmitEditing`. */
export const submit = (el: Element) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));

/** Lets pending promises and the effects they cause finish. */
export const settle = () => act(async () => {});
