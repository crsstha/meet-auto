// Joins the Meet tab that sent "meet-auto:start" and presents the Timur window.
// Clicks go through chrome.debugger because Meet's "Share screen" needs a real
// (trusted) click; Brave shows a "started debugging" bar while it's attached.

const MARKER = "SHARE-ME"; // window title that meet-auto's share-picker looks for
const MEET_CODE = /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const running = new Set();

chrome.runtime.onMessage.addListener((msg, sender) => {
  const tab = sender.tab;
  if (msg?.type !== "meet-auto:start" || !tab || running.has(tab.id)) return;
  running.add(tab.id);
  run(tab, msg).finally(() => running.delete(tab.id));
});

function notify(title, message) {
  chrome.notifications.create({ type: "basic", iconUrl: "icon.png", title, message });
}

async function run(meetTab, { present, appUrl }) {
  try {
    // Brave asks for the mic and camera on every visit unless Meet is allowed;
    // its prompt can't be clicked from here, so allow them for Meet up front.
    for (const kind of ["microphone", "camera"]) {
      await chrome.contentSettings[kind].set({ primaryPattern: "https://meet.google.com/*", setting: "allow" });
    }
    await leaveOtherMeets(meetTab.id);
    // Timur first: open it, click Present, and only then join and share its window.
    let warning = null;
    if (present) {
      const app = await timurTab(appUrl);
      await markForSharing(app.id);
      warning = await presentPage(app.id);
      await chrome.windows.update(meetTab.windowId, { focused: true }).catch(() => {});
    }
    await drive(meetTab.id, present);
    notify(present ? "Joined and presenting" : "Joined",
      warning || (present ? "Timur daily standup is on screen." : "Camera and mic are on."));
  } catch (err) {
    console.error(err);
    notify("Meet automation stopped", `${err.message} — finish by hand.`);
  }
}

// Leave any other call (Timur, when All Hands starts) and close its tab.
async function leaveOtherMeets(keepId) {
  for (const t of await chrome.tabs.query({ url: "https://meet.google.com/*" })) {
    if (t.id === keepId || !MEET_CODE.test(new URL(t.url).pathname)) continue;
    await chrome.scripting.executeScript({
      target: { tabId: t.id },
      func: () => {
        const b = [...document.querySelectorAll("button")].find((b) =>
          /^Leave call/i.test(b.getAttribute("aria-label") || ""));
        b?.click();
      },
    }).catch(() => {});
    await sleep(800);
    await chrome.tabs.remove(t.id).catch(() => {});
  }
}

// Reuse the open Timur tab (in a window of its own), or open one. run() then
// makes that window full screen.
async function timurTab(appUrl) {
  let app = (await chrome.tabs.query({})).find((t) => t.url?.startsWith(appUrl));
  if (app) {
    const siblings = await chrome.tabs.query({ windowId: app.windowId });
    if (siblings.length > 1) {
      await chrome.windows.create({ tabId: app.id, focused: false });
      app = await chrome.tabs.get(app.id); // now in the new window
    }
  } else {
    const win = await chrome.windows.create({ url: appUrl, focused: false });
    app = win.tabs[0];
    for (let i = 0; i < 60; i++) {
      app = await chrome.tabs.get(app.id);
      if (app.status === "complete") break;
      await sleep(500);
    }
    await sleep(1500); // let the app redirect to /login if the session expired
    app = await chrome.tabs.get(app.id);
  }
  if (!app.url.startsWith(appUrl)) {
    throw new Error(`Timur page redirected to ${app.url}; are you logged in?`);
  }
  return app;
}

// Keep the tab title at MARKER (the app may rename it): the window takes the
// tab's title, and share-picker picks the window by it.
async function markForSharing(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    args: [MARKER],
    func: (marker) => {
      const set = () => { if (document.title !== marker) document.title = marker; };
      set();
      if (!window.__shareMarker) {
        window.__shareMarker = new MutationObserver(set);
        window.__shareMarker.observe(document.head, { subtree: true, childList: true, characterData: true });
      }
    },
  });
}

// Runs in the page: the centre of the first visible control whose aria-label
// or text matches `src`.
function findControl(src) {
  const re = new RegExp(src, "i");
  for (const el of document.querySelectorAll("button, [role=button], [role=menuitem], a")) {
    const labels = [el.getAttribute("aria-label") || "", (el.innerText || "").trim()];
    if (!labels.some((l) => re.test(l))) continue;
    if (!el.getBoundingClientRect().width) continue;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: labels.find((l) => re.test(l)) };
  }
  return null;
}

// Attach the debugger to a tab and return helpers that find and really click
// its controls. Call detach() when done.
async function controls(tabId) {
  const target = { tabId };
  await chrome.debugger.attach(target, "1.3");
  const send = (method, params) => chrome.debugger.sendCommand(target, method, params);
  const find = async (src) => (await send("Runtime.evaluate", {
    expression: `(${findControl})(${JSON.stringify(src)})`,
    returnByValue: true,
  })).result.value;
  const click = async ({ x, y }) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  };
  const waitFor = async (src, ms, what) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) {
      const hit = await find(src);
      if (hit) return hit;
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  const clickIf = async (src) => { const hit = await find(src); if (hit) { await click(hit); await sleep(400); } return hit; };
  const detach = () => chrome.debugger.detach(target).catch(() => {});
  return { send, find, click, waitFor, clickIf, detach };
}

// Make the Timur window full screen and click the page's own "Present" button.
// The button is hidden (display: none) while the page is 900px wide or less, e.g.
// while the new window is still tiled, so it's clicked in the page with a user
// gesture (requestFullscreen needs one) instead of with the mouse.
// Returns a warning when the page didn't end up full screen (it's shared anyway).
async function presentPage(tabId) {
  await sleep(2000); // let meet-auto move the window to its own workspace first
  // Hyprland only lets the focused window go full screen: unfocused, Present
  // drops straight back out. Once presenting, focusing Meet doesn't undo it.
  const tab = await chrome.tabs.get(tabId);
  await chrome.windows.update(tab.windowId, { focused: true, state: "fullscreen" }).catch(() => {});
  await sleep(700);
  const { send, detach } = await controls(tabId);
  const evaluate = async (expression) => (await send("Runtime.evaluate", {
    expression, returnByValue: true, userGesture: true,
  })).result.value;
  const inPresentMode = () => evaluate("!!document.fullscreenElement");
  const clickPresent = () => evaluate(`(() => {
    const b = [...document.querySelectorAll("button")].find((el) =>
      el.title === "Enter full screen" || el.innerText.trim() === "Present");
    if (b) b.click();
    return !!b;
  })()`);
  try {
    if (await inPresentMode()) return null;
    await sleep(500); // let the page re-lay out at full screen size
    for (const end = Date.now() + 20_000; !(await clickPresent()); await sleep(500)) {
      if (Date.now() > end) throw new Error("timed out waiting for the Present button");
    }
    await sleep(3500); // check it stayed full screen, not just that it started
    if (await inPresentMode()) return null;
    return "Clicked Present on the Timur page but it didn't stay full screen.";
  } catch (err) {
    console.warn(err);
    return `Timur page shared without Present: ${err.message}.`;
  } finally {
    await detach();
  }
}

// Join the call; when present, share the Timur window (already in Present mode).
async function drive(tabId, present) {
  const { send, find, click, waitFor, clickIf, detach } = await controls(tabId);
  const presenting = async () => (await send("Runtime.evaluate", {
    expression: `/You('|’)re presenting|You are presenting|Stop presenting/i.test(document.body.innerText)`,
    returnByValue: true,
  })).result.value;

  try {
    if (!(await find("^Leave call"))) {
      // "Join anyway without camera" (or similar) shows when no camera is found.
      const JOIN = "^(Join now|Ask to join|Join here too|Join anyway|Ask to join anyway)";
      const hit = await waitFor(`${JOIN}|^Sign in$`, 60_000, "the Join button");
      if (/^sign in$/i.test(hit.label)) throw new Error("not signed in to Google in Brave");
      await clickIf("^Turn on microphone");
      await clickIf("^Turn on camera");
      await click(await find(JOIN));
      await waitFor("^Leave call", 5 * 60_000, "someone to admit you");
    }
    await sleep(1500);
    await clickIf("^(Got it|Dismiss)$");

    // Make sure camera and mic are on in the call too (the pre-join toggles
    // aren't always found or don't always stick).
    for (let i = 0; i < 3; i++) {
      const cam = await clickIf("^Turn on camera");
      const mic = await clickIf("^Turn on microphone");
      if (!cam && !mic) break;
      await sleep(1000);
    }

    if (present && !(await presenting())) {
      await click(await waitFor("^(Share screen|Present now)", 15_000, "the Share screen button"));
      for (const end = Date.now() + 20_000; !(await presenting()); await sleep(500)) {
        if (Date.now() > end) throw new Error("presenting didn't start");
      }
    }
  } finally {
    await detach();
  }
}
