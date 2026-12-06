import { t } from "./appLanguage";
import type { ComponentOptions } from "vue";
import type { ExampleContent } from "./lessons";
type Messages = ExampleContent["messages"];

/** Isolated Vue 3 compat island: the main app continues using standard Vue 3. */
export async function mountBubbleChat(
  host: HTMLElement,
  messages: Messages,
  language: string,
  play: (index: number) => void,
) {
  const [compat, { default: plugin }] = await Promise.all([
    import("@vue/compat/dist/vue.runtime.esm-bundler.js"),
    import("vue-bubble-chat"),
  ]);
  let original: ComponentOptions | undefined;
  plugin.install({
    component(_name, options) {
      original = options;
    },
  });
  if (!original) throw new Error("Chat component unavailable");
  compat.configureCompat({ MODE: 3 });
  const readonlyChat = {
    ...original,
    compatConfig: { MODE: 2 as const },
    // Vendor CSS injects global body rules and a fixed chat launcher. Use the
    // app's scoped semantic styling instead, with the vendor's actual renderer.
    beforeCreate() {},
    data: () => ({
      windowMode: true,
      messageUpdating: false,
      newMessageText: "",
      fullMesagesList: [],
      checkedMessages: 0,
    }),
    watch: {},
    methods: { openChat() {}, sendMessage() {}, scrollDownChat() {} },
  };
  const app = compat.createApp(readonlyChat, {
    messages: messages.map(message => ({ ...message, isMine: message.speaker === "B" })),
    textField: "text",
    senderNameField: "speaker",
    position: "left",
  });
  app.mount(host);
  const list = host.querySelector<HTMLElement>(".scroll");
  if (!list || list.children.length !== messages.length) {
    app.unmount();
    throw new Error("Chat renderer unavailable");
  }
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", t(messages.some(message => message.speaker) ? "Dialogue between characters A and B" : "Examples"));
  for (const [i, row] of Array.from(list?.children || []).entries()) {
    const message = messages[i];
    if (!message) continue;
    row.setAttribute("role", "listitem");
    row.setAttribute("data-speaker", message.speaker);
    row.querySelector(".no_image")?.setAttribute("aria-hidden", "true");
    const badge = row.querySelector<HTMLElement>(".name");
    const bubble = row.firstElementChild;
    if (badge && bubble) {
      badge.classList.add("character-badge");
      row.insertBefore(badge, bubble);
      if (!message.speaker) badge.remove();
    }
    if (bubble instanceof HTMLElement && message.text.trim()) {
      bubble.classList.add("playable-bubble");
      bubble.tabIndex = 0;
      bubble.setAttribute("role", "button");
      bubble.setAttribute("aria-description", t("Listen to this example"));
      bubble.addEventListener("click", () => play(i));
      bubble.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          play(i);
        }
      });
    }
    const vendorText = row.querySelector(".msg");
    if (vendorText) {
      const text = document.createElement("div");
      text.className = "msg";
      vendorText.replaceWith(text);
      const original = document.createElement("p");
      original.className = "bubble-original";
      original.lang = language;
      original.textContent = message.text;
      text.append(original);
      if (message.reading) {
        const reading = document.createElement("p");
        reading.className = "bubble-reading reading";
        reading.textContent = message.reading;
        text.append(reading);
      }
      if (message.translation) {
        const meaning = document.createElement("p");
        meaning.className = "bubble-translation";
        meaning.lang = "ko";
        meaning.textContent = message.translation;
        text.append(meaning);
      }
    }
  }
  const input = host.querySelector("textarea");
  if (input) {
    input.disabled = true;
    input.tabIndex = -1;
  }
  return () => app.unmount();
}
