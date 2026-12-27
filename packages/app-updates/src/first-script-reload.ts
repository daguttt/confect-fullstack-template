/// <reference lib="dom" />
/* oxlint-disable effecttsgo/global-fetch, effect-standards/no-try-catch, effect-standards/prefer-predicate-nullability -- This runs inline in `index.html`, where no Effect code is loaded. */

/**
 * Reloads the page once when its first script, or a file that script imports,
 * fails to load, as when a deploy lands between the two; after that it shows a
 * message with a Reload button. `recordKey` is where the tab records the
 * reload. While the server doesn't answer it does nothing.
 *
 * The `firstScriptReload` Vite plugin prints this function's source into
 * `index.html`, so it uses nothing from outside itself. No app code or
 * stylesheet is there to help it.
 */
export function reloadOnceWithoutFirstScript(recordKey: string) {
  // A failed `<script>` fires an `error` that doesn't bubble, so this captures.
  window.addEventListener(
    'error',
    ({ target }) => {
      const isFirstScript =
        target instanceof HTMLScriptElement &&
        target.type === 'module' &&
        target.src.startsWith(`${window.location.origin}/`);
      if (!isFirstScript) return;
      fetch('/version.json', { cache: 'no-store' }).then(
        () => {
          const mayReload = (() => {
            try {
              if (sessionStorage.getItem(recordKey) !== null) return false;
              sessionStorage.setItem(recordKey, '1');
              return true;
            } catch {
              return false;
            }
          })();
          if (mayReload) return window.location.reload();

          const screen = document.createElement('main');
          screen.setAttribute('role', 'alert');
          screen.style.cssText =
            'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;text-align:center;font:16px/1.5 system-ui,sans-serif;background:Canvas;color:CanvasText';
          const title = document.createElement('h1');
          title.style.cssText = 'margin:0;font-size:20px;font-weight:600';
          title.textContent = "This page didn't load";
          const message = document.createElement('p');
          message.style.cssText = 'margin:0;max-width:320px';
          message.textContent =
            'A new version may still be on its way. Wait a minute, then reload.';
          const button = document.createElement('button');
          button.type = 'button';
          button.style.cssText =
            'min-height:48px;padding:0 24px;border:0;border-radius:8px;font:inherit;font-weight:600;background:CanvasText;color:Canvas;cursor:pointer';
          button.textContent = 'Reload';
          button.onclick = () => window.location.reload();
          screen.append(title, message, button);
          document.body.append(screen);
        },
        () => undefined
      );
    },
    true
  );
}
