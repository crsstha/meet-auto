// Joins the Meet tab that sent "meet-auto:start" and presents the Timur tab.
// Clicks go through chrome.debugger because Meet's "Share screen" needs a real
// (trusted) click; Brave shows a "started debugging" bar while it's attached.

const MARKER = "SHARE-ME"; // must match --auto-select-tab-capture-source-by-title in ~/.config/brave-flags.conf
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
    await leaveOtherMeets(meetTab.id);
    if (present) {
      const app = await timurTab(appUrl);
      await markForSharing(app.id);
    }
    await drive(meetTab.id, present);
    notify(present ? "Joined and presenting" : "Joined",
      present ? "Timur daily standup is on screen." : "Camera and mic are on.");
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

// Reuse the open Timur tab (in a window of its own), or open one.
async function timurTab(appUrl) {
  let app = (await chrome.tabs.query({})).find((t) => t.url?.startsWith(appUrl));
  if (app) {
    const siblings = await chrome.tabs.query({ windowId: app.windowId });
    if (siblings.length > 1) await chrome.windows.create({ tabId: app.id, focused: false });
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

// Keep the tab title at MARKER (the app may rename it) so Brave's tab picker
// auto-selects this tab.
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

async function drive(tabId, present) {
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
  const presenting = async () => (await send("Runtime.evaluate", {
    expression: `/You('|’)re presenting|You are presenting|Stop presenting/i.test(document.body.innerText)`,
    returnByValue: true,
  })).result.value;

  try {
    if (!(await find("^Leave call"))) {
      const hit = await waitFor("^(Join now|Ask to join|Join here too|Sign in)$", 60_000, "the Join button");
      if (/sign in/i.test(hit.label)) throw new Error("not signed in to Google in Brave");
      await clickIf("^Turn on microphone");
      await clickIf("^Turn on camera");
      await click(await find("^(Join now|Ask to join|Join here too)$"));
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
      await sleep(1500);
      await clickIf("^A tab"); // older Meet asks what to present first
      for (const end = Date.now() + 20_000; !(await presenting()); await sleep(500)) {
        if (Date.now() > end) throw new Error("presenting didn't start");
      }
    }
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}
