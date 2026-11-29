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
    window.WebSocket = class extends BrowserWebSocket {
      constructor(...args: ConstructorParameters<typeof BrowserWebSocket>) {
        super(...args);
        window.addEventListener("test:disconnect", () => this.close(1000), { once: true });
      }
    };
  });

  try {
    await join(alice, "Alice");
    await join(bob, "Bob");
    await expect(online(alice, "Bob")).toBeVisible();
    await expect(online(bob, "Alice")).toBeVisible();

    await visitor.goto("/");
    await visitor.getByLabel("Display name").fill("Bob");
    await visitor.getByRole("button", { name: "Join room" }).click();
    await expect(visitor.getByRole("alert")).toHaveText("Name taken");

    const suffix = testInfo.repeatEachIndex ? ` (run ${testInfo.repeatEachIndex + 1})` : "";
    const first = "Hello, Bob. The gateway is ready." + suffix;
    const second = "Hi, Alice. I can see us both online." + suffix;
    await send(alice, first);
    await expect(bob.getByText(first, { exact: true })).toBeVisible();
    await composer(bob).fill(second);
    await expect(alice.getByText("Bob is typing…", { exact: true })).toBeVisible();
    await bob.getByRole("button", { name: "Send", exact: true }).click();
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
