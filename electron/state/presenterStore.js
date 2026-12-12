/**
 * Single source of truth for what is on the presentation display.
 * The main process owns this store and broadcasts every change to both
 * windows; renderers are dumb consumers.
 *
 * slide shapes:
 *   { type: "verse", translationId, translationName, bookCode, bookName,
 *     chapter, verse, text, reference }
 *   { type: "text",  title, lines: string[] }        // manual slides / lyrics
 *   null                                              // black screen
 */
export const DEFAULT_SETTINGS = {
  fontFamily: '"Noto Sans Tamil","Latha","Nirmala UI","Segoe UI",sans-serif',
  fontSize: "large", // small | medium | large | xlarge
  fontWeight: 600,
  textColor: "#ffffff",
  refColor: "#9ecbff",
  bgType: "color", // color | image
  bgColor: "#000000",
  bgImage: null, // data URL
  pageImage: null, // data URL — shown on every idle-book page instead of verses
  pageText: "", // custom text shown on every idle-book page (image wins if both set)
  animationSpeed: "normal", // slow | normal | fast — idle book flip + slide transitions
  animations: true, // idle book-flip + transition animations
  idleScreen: "background", // background | book — what shows before the first slide / after Clear
};

export class PresenterStore {
  constructor(settings) {
    this.state = {
      mode: "verses",
      slide: null,
      live: false,
      settings: { ...DEFAULT_SETTINGS, ...(settings || {}) },
      history: [], // verses shown this session, newest first (cleared on app close)
      browse: null, // { translationId, translationName, bookCode, bookName, chapter, verses }
    };
    this.listeners = new Set();
    this.slideSeq = 0;
  }

  getState() {
    return this.state;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setSlide(slide) {
    // __seq makes every explicit show unique so renderers can distinguish a
    // real slide change from unrelated state broadcasts (browse, settings)
    const stamped = slide ? { ...slide, __seq: ++this.slideSeq } : null;
    let history = this.state.history;
    if (stamped?.type === "verse") {
      // Move-to-front dedupe by reference; cap at 50 entries
      history = [
        { ...stamped, shownAt: Date.now() },
        ...history.filter((h) => h.reference !== stamped.reference),
      ].slice(0, 50);
    }
    this.state = { ...this.state, slide: stamped, live: stamped !== null, history };
    this.emit();
  }

  setMode(mode) {
    this.state = { ...this.state, mode };
    this.emit();
  }

  setSettings(patch) {
    this.state = { ...this.state, settings: { ...this.state.settings, ...patch } };
    this.emit();
  }

  setBrowse(ctx) {
    this.state = { ...this.state, browse: ctx };
    this.emit();
  }

  clear() {
    this.setSlide(null);
  }

  emit() {
    for (const fn of this.listeners) fn(this.state);
  }
}
