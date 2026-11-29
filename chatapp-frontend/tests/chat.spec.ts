import { expect, test, type Page } from "@playwright/test";

const historyUrl = "http://127.0.0.1:8081/history";
const members = (page: Page) => page.getByRole("complementary", { name: "Room members" });
const online = (page: Page, name: string) => members(page).getByText(name, { exact: true });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Join room" }).click();
  await expect(online(page, name)).toBeVisible();
}

async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

test("two sessions exchange messages, reconnect, and load saved history", async ({ browser, request }, testInfo) => {
  const alice = await browser.newPage({ colorScheme: "light" });
  const bob = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: "dark" });
  const visitor = await browser.newPage();
  const reconnect = Promise.withResolvers<void>();
  let opened = false;

  await bob.routeWebSocket("**/ws", async (socket) => {
    const isReconnect = opened;
    if (isReconnect) await reconnect.promise;
    opened = true;
    const upstream = socket.connectToServer();
    if (isReconnect) {
      upstream.onMessage((message) => {
        // Simulate a fresh gateway with no replay buffer to exercise saved history.
        if (JSON.parse(message.toString()).type !== "HISTORY") socket.send(message);
      });
    }
  });

  await bob.addInitScript(() => {
    const BrowserWebSocket = window.WebSocket;
    let suppressClientClose = false;
    window.addEventListener("test:suppress-client-close", () => { suppressClientClose = true; }, { once: true });
    window.WebSocket = class extends BrowserWebSocket {
      constructor(...args: ConstructorParameters<typeof BrowserWebSocket>) {
        super(...args);
        window.addEventListener("test:disconnect", () => this.close(1000), { once: true });
      }

      override close(...args: Parameters<WebSocket["close"]>) {
        if (!suppressClientClose) super.close(...args);
      }
    };
  });

  try {
    await join(alice, "Alice");
    await join(bob, "Bob");
    await expect(online(alice, "Bob")).toBeVisible();
    await expect(online(bob, "Alice")).toBeVisible();

    await visitor.goto("/");
    await visitor.keyboard.press("Tab");
    const skip = visitor.getByRole("link", { name: "Skip to messages" });
    await expect(skip).toBeFocused();
    await skip.press("Enter");
    await expect(visitor.getByRole("log", { name: "Messages" })).toBeFocused();
    await visitor.getByLabel("Display name").fill("Bob");
    await visitor.getByRole("button", { name: "Join room" }).click();
    await expect(visitor.getByRole("alert")).toHaveText("Name taken");

    const suffix = testInfo.repeatEachIndex ? ` (run ${testInfo.repeatEachIndex + 1})` : "";
    const first = "Hello, Bob. The gateway is ready." + suffix;
    const replyLine = "I can see us both online." + suffix;
    const second = "Hi, Alice.\n" + replyLine;
    await send(alice, first);
    await expect(bob.getByText(first, { exact: true })).toBeVisible();
    await composer(bob).fill("Hi, Alice.");
    await expect(alice.getByText("Bob is typing…", { exact: true })).toBeVisible();
    await composer(bob).press("Shift+Enter");
    await composer(bob).pressSequentially(replyLine);
    await expect(composer(bob)).toHaveValue(second);
    await expect(alice.getByText(second, { exact: true })).toHaveCount(0);
    await composer(bob).press("Enter");
    await expect(alice.getByText(second, { exact: true })).toBeVisible();
    await expect(alice.getByText("Bob is typing…", { exact: true })).toBeHidden();

    if (process.env.CHAT_SCREENSHOT_DIR) {
      await alice.screenshot({ path: `${process.env.CHAT_SCREENSHOT_DIR}/chatapp-demo.png` });
      await bob.screenshot({ path: `${process.env.CHAT_SCREENSHOT_DIR}/chatapp-mobile.png`, fullPage: true });
    }

    await bob.evaluate(() => window.dispatchEvent(new Event("test:disconnect")));
    await expect(composer(bob)).toBeDisabled();
    await expect(online(alice, "Bob")).toBeHidden();

    const missed = "Alice sent this while Bob was offline." + suffix;
    await send(alice, missed);
    await expect.poll(async () => {
      const response = await request.get(historyUrl);
      const messages: { text: string }[] = await response.json();
      return messages.some(({ text }) => text === missed);
    }).toBe(true);
    await expect(bob.getByText(missed, { exact: true })).toHaveCount(0);
    reconnect.resolve();
    await expect(online(alice, "Bob")).toBeVisible();
    const transcript = bob.getByRole("log", { name: "Messages" });
    await expect(transcript.getByText(missed, { exact: true })).toHaveCount(1);
    await expect(transcript.getByText(first, { exact: true })).toHaveCount(1);
    await expect(transcript.getByText(second, { exact: true })).toHaveCount(1);

    const third = "Back online after reconnect." + suffix;
    await send(bob, third);
    await expect(alice.getByText(third, { exact: true })).toBeVisible();

    await bob.evaluate(() => window.dispatchEvent(new Event("test:suppress-client-close")));
    await bob.getByRole("button", { name: "Leave room" }).click();
    await expect(online(alice, "Bob")).toBeHidden();
    await expect(composer(bob)).toBeDisabled();

    await expect.poll(async () => {
      const response = await request.get(historyUrl);
      const messages: { text: string }[] = await response.json();
      return messages.map(({ text }) => text).filter((text) => [first, second, missed, third].includes(text));
    }).toEqual([first, second, missed, third]);
    await visitor.reload();
    await expect(visitor.getByText(third, { exact: true })).toBeVisible();

    expect(await bob.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  } finally {
    reconnect.resolve();
    await visitor.close();
    await bob.close();
    await alice.close();
  }
});

test("keeps older messages in view until the reader jumps to the latest message", async ({ page, browser }, testInfo) => {
  const earlier = Date.now() - 30 * 60_000;
  const history = Array.from({ length: 26 }, (_, index) => ({
    id: `older-message-${index}`,
    user: index % 2 === 0 ? "Morgan" : "Casey",
    text: `Earlier message ${index + 1}`,
    timestamp: new Date(earlier + index * 60_000).toISOString(),
  }));
  await page.route(historyUrl, (route) => route.fulfill({ json: history }));
  await page.routeWebSocket("**/ws", (socket) => {
    const upstream = socket.connectToServer();
    upstream.onMessage((message) => {
      if (JSON.parse(message.toString()).type !== "HISTORY") socket.send(message);
    });
  });

  const writer = await browser.newPage();
  try {
    await join(page, "Reader");
    await join(writer, "Writer");
    const transcript = page.getByRole("log", { name: "Messages" });
    await expect(transcript.getByText("Earlier message 26", { exact: true })).toBeInViewport();
    await transcript.evaluate((element) => { element.scrollTop = 0; });

    const jump = page.getByRole("button", { name: "Jump to latest" });
    await expect(jump).toBeVisible();
    const latest = `A new message while the reader reviews history (run ${testInfo.repeatEachIndex + 1}).`;
    await send(writer, latest);
    await expect(transcript.getByText(latest, { exact: true })).toBeAttached();
    await expect(transcript.getByText("Earlier message 1", { exact: true })).toBeInViewport();

    await jump.click();
    await expect(transcript.getByText(latest, { exact: true })).toBeInViewport();
    await expect(transcript).toBeFocused();
    await expect(jump).toBeHidden();
  } finally {
    await writer.close();
  }
});
