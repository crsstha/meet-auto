// Runs in Meet's own page (world: MAIN). When meet-auto is presenting, Meet's
// share request asks for a screen, so Brave goes straight to Hyprland's picker
// and accepts its answer (--auto-select-screen-capture-source); meet-auto's
// picker (share-picker) answers with the Timur window.
const md = navigator.mediaDevices;
const original = md?.getDisplayMedia?.bind(md);
if (original) {
  md.getDisplayMedia = (opts = {}) => {
    if (sessionStorage.getItem("meet-auto-present")) {
      const video = typeof opts.video === "object" ? opts.video : {};
      opts = {
        ...opts,
        video: { ...video, displaySurface: "monitor" },
        monitorTypeSurfaces: "include",
        preferCurrentTab: false,
        selfBrowserSurface: "exclude",
      };
    }
    return original(opts);
  };
}
