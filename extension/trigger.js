// Only Meet links opened by meet-auto carry the marker; ordinary Meet visits
// are left alone.
//   #meet-auto=<page url>  join + present that page (the Timur page)
//   #meet-auto-join        join only
const hash = location.hash;
let msg = null;
if (hash.startsWith("#meet-auto=")) {
  msg = { present: true, appUrl: decodeURIComponent(hash.slice("#meet-auto=".length)) };
} else if (hash === "#meet-auto-join") {
  msg = { present: false };
}
// share-pref.js (in Meet's own page) reads this to share a window, not a tab.
if (msg?.present) sessionStorage.setItem("meet-auto-present", "1");
else if (msg) sessionStorage.removeItem("meet-auto-present");
if (msg) {
  history.replaceState(null, "", location.pathname + location.search);
  chrome.runtime.sendMessage({ type: "meet-auto:start", ...msg });
}
