// Performance-floor notice. The 3D world emits "perf-floor" (at most once per session) when even its lightest tier at
// its minimum resolution stays under ~30 fps. This offers the 2D collection and the text version, politely:
// role="status" (announced, never interrupting), no focus steal, dismissible (button or Esc), and it never switches
// mode by itself. The #perf-notice box stays in the DOM, empty when inactive, so its content is announced when it fills.
import { $, h } from "./dom.js";
import { t, getLanguage, textVersionHref } from "../core/i18n.js";

export function createPerfNotice({ onTwoD }) {
  const root = $("#perf-notice");
  let used = false;   // once per session, whatever the emitter does
  let open = false;

  function render() {
    root.replaceChildren(
      h("p", { class: "perf-notice-title", text: t("perf.title") }),
      h("p", { class: "perf-notice-text", text: t("perf.text") }),
      h("div", { class: "perf-notice-actions" },
        h("button", { type: "button", class: "btn btn-small btn-primary", text: t("menu.directory"), onclick: () => { dismiss(); onTwoD(); } }),
        h("a", { class: "btn btn-small", href: textVersionHref(), hreflang: getLanguage(), "data-text-version": "", text: t("menu.textVersion") }),
        h("button", { type: "button", class: "btn btn-small btn-ghost", text: t("perf.stay"), onclick: () => dismiss({ restoreFocus: true }) })
      )
    );
  }

  // focus only moves if it was inside the notice (it would otherwise fall back to <body>)
  function dismiss({ restoreFocus = false } = {}) {
    if (!open) return;
    const hadFocus = root.contains(document.activeElement);
    open = false;
    root.replaceChildren();
    if (hadFocus && restoreFocus) {
      const menuButton = $("#menu-button");
      if (menuButton && !menuButton.hidden) menuButton.focus({ preventScroll: true });
    }
  }

  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && open) { event.stopPropagation(); event.preventDefault(); dismiss({ restoreFocus: true }); }
  });

  return {
    show() { if (used) return false; used = open = true; render(); return true; },
    dismiss,
    refresh() { if (open) render(); },
    isOpen: () => open
  };
}
