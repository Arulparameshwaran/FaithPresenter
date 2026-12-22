import { useEffect, useMemo, useState } from "react";
import { searchSongs } from "../../../shared/tamil";
import styles from "./SongsPanel.module.css";

const api = () => window.songsApi;

const WEB_ENGINES = [
  { id: "google", label: "Google", url: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}` },
  { id: "musixmatch", label: "Musixmatch", url: (q) => `https://www.musixmatch.com/search/${encodeURIComponent(q)}` },
  { id: "genius", label: "Genius", url: (q) => `https://genius.com/search?q=${encodeURIComponent(q)}` },
];

function Icon({ d, size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICON_X = "M18 6 6 18M6 6l12 12";
const ICON_BACK = "M12 19l-7-7 7-7M19 12H5";
const ICON_EDIT =
  "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.706l-1.321 4.066a.5.5 0 0 0 .616.617l4.066-1.321a2 2 0 0 0 .706-.5zM7.5 12.5l4 4M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z";
const ICON_TRASH =
  "M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6";
const ICON_PLUS = "M5 12h14M12 5v14";

// A stanza becomes a section when its first line is a known label
// ("Verse 2", "Chorus:", "Pre-Chorus", "பாடல்"…), a short "Label:" line,
// or an auto-generated "Section N" label.
const LABEL_RE = /^(verse|chorus|refrain|bridge|pre-?chorus|post-?chorus|intro|outro|interlude|tag|hook|instrumental|பாடல்)/i;
const DEFAULT_SECTION_RE = /^section\s+\d+\s*:?$/i;

function isLabelLine(line) {
  const t = String(line || "").trim();
  if (!t) return false;
  return (
    (t.length <= 40 && LABEL_RE.test(t)) ||
    (t.length <= 30 && t.endsWith(":")) ||
    DEFAULT_SECTION_RE.test(t)
  );
}

// Serialize a saved section back into the lyrics textarea. Auto-generated
// "Section N" labels are omitted so editing/saving never turns them into
// lyric lines (explicit labels like "Verse 1" / "Chorus:" are kept).
function sectionToText(section) {
  const label = String(section?.label || "").trim();
  let lines = [...(section?.lines || [])];
  const autoLabel = DEFAULT_SECTION_RE.test(label);
  if (autoLabel && lines.length && String(lines[0]).trim().toLowerCase() === label.toLowerCase()) {
    // Clean up a previously duplicated auto label line.
    lines = lines.slice(1);
  }
  const includeLabel = label && !autoLabel;
  return [...(includeLabel ? [label] : []), ...lines].join("\n");
}

function parseSections(lyrics) {
  const stanzas = String(lyrics || "")
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n+/)
    .map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length > 0);
  return stanzas.map((lines, i) => {
    let label = `Section ${i + 1}`;
    const first = lines[0];
    if (isLabelLine(first)) {
      label = first.replace(/:$/, "").trim();
      lines.shift();
    }
    return { label, lines };
  }).filter((s) => s.lines.length > 0);
}

export default function SongsPanel({ onSendToStage, layers = [] }) {
  const [songs, setSongs] = useState([]);
  const [query, setQuery] = useState("");
  const [view, setView] = useState("list"); // list | detail | new
  const [sel, setSel] = useState(null);
  const [engine, setEngine] = useState("google");
  const [form, setForm] = useState({ title: "", artist: "", lyrics: "" });
  const [titleTouched, setTitleTouched] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Guided "Add song" flow: every send asks which Preview layer, a new
  // layer asks its stack position, and an existing layer asks append vs
  // overwrite (the overwrite/append choice can be remembered per session).
  const [sendReq, setSendReq] = useState(null); // { song, section }
  const [dlgStep, setDlgStep] = useState("layer"); // layer | position | mode | lines
  const [dlgLayer, setDlgLayer] = useState(null);
  const [pendingDest, setPendingDest] = useState(null);
  const [linesBackStep, setLinesBackStep] = useState("layer");
  const [linesPerShot, setLinesPerShot] = useState(2);
  const [lyricLayout, setLyricLayout] = useState("full"); // full | bottom
  const [dontAsk, setDontAsk] = useState(false);
  const [rememberMode, setRememberMode] = useState(null); // append | replaceText

  const reload = async () => {
    try {
      setSongs((await api()?.list()) || []);
    } catch {
      setSongs([]);
    }
  };

  useEffect(() => {
    let cancelled = false;
    api()?.list()
      .then((list) => { if (!cancelled) setSongs(list || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Lyrics sent from the in-app search popup's "Send lyrics" button —
  // open the new-song form prefilled (title auto-fills from first line).
  useEffect(() => {
    const off = window.songsApi?.onImportLyrics?.((text) => {
      if (!text) return;
      setView("new");
      setSel(null);
      setForm({ title: "", artist: "", lyrics: text });
      setTitleTouched(false);
      setError("");
    });
    return () => off?.();
  }, []);

  // Ranked phonetic search: title/artist + every section label and line,
  // matched in Tamil or Tanglish, with spelling variants and small typos.
  const results = useMemo(() => searchSongs(songs, query), [songs, query]);

  const openSong = (song) => {
    setSel(song);
    setView("detail");
    setError("");
  };

  // First real lyric line (skipping a leading section label) — used as the
  // song title until the user types one themselves.
  const firstLyricLine = (lyrics) => {
    const lines = String(lyrics || "").split("\n").map((l) => l.trim()).filter(Boolean);
    const first = lines.find((l) => !isLabelLine(l)) || lines[0] || "";
    return first.slice(0, 80);
  };

  const onLyricsChange = (lyrics) => {
    setForm((f) => ({
      ...f,
      lyrics,
      title: f.title || (!titleTouched ? firstLyricLine(lyrics) : f.title),
    }));
  };

  const saveSong = async () => {
    const sections = parseSections(form.lyrics);
    const title = form.title.trim() || firstLyricLine(form.lyrics);
    if (!title || sections.length === 0) {
      setError("Add a title and at least one lyric line.");
      return;
    }
    const a = api();
    if (!a?.save) {
      setError("Song library unavailable — restart the app to load it.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const saved = await a.save({
        id: sel?.id,
        title,
        artist: form.artist.trim(),
        sections,
      });
      await reload();
      setSel(saved);
      setView("detail");
      setForm({ title: "", artist: "", lyrics: "" });
    } catch (e) {
      setError(e?.message || "Could not save song.");
    } finally {
      setBusy(false);
    }
  };

  const removeSong = async () => {
    if (!sel) return;
    if (!window.confirm(`Delete "${sel.title}" from the library?`)) return;
    const a = api();
    if (!a?.delete) return;
    await a.delete(sel.id);
    setSel(null);
    setView("list");
    reload();
  };

  const pasteLyrics = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) onLyricsChange(form.lyrics ? `${form.lyrics}\n\n${text}` : text);
    } catch {
      setError("Clipboard is not available — paste manually.");
    }
  };

  const webSearch = (engineId = engine, text) => {
    const q = (text ?? (query.trim() || sel?.title || form.title || "")).trim();
    if (!q) return;
    const eng = WEB_ENGINES.find((e) => e.id === engineId) || WEB_ENGINES[0];
    window.appApi?.openSongSearch?.(eng.url(q)) ??
      window.appApi?.openExternal?.(eng.url(q));
  };

  const openWebSearch = (engineId) => webSearch(engineId, query);

  // Copy the exact search text and start a new song from it. If the user has
  // already copied lyrics from their browser, prefill them into the form.
  const copyAndNewSong = async () => {
    const q = query.trim();
    if (!q) return;
    let clip = "";
    try {
      clip = (await navigator.clipboard.readText())?.trim() || "";
    } catch {
      // Clipboard read not available — still copy the search text below.
    }
    try {
      await navigator.clipboard.writeText(q);
    } catch {
      // Copy failed silently; the title is still prefilled.
    }
    const lyrics = clip && clip !== q ? clip : "";
    setView("new");
    setSel(null);
    // Title comes from the first lyric line (or from lyrics pasted later),
    // never from the search text. The search text stays on the clipboard.
    setForm({
      title: lyrics ? firstLyricLine(lyrics) : "",
      artist: "",
      lyrics,
    });
    setTitleTouched(false);
    setError("");
  };

  // Position choices for a new layer, listed deck order (top first).
  // `layers` is the preview stack ordered bottom -> top; addEmptyLayer's
  // index counts from the bottom (0 = bottom, layers.length = top). Gap k
  // sits below layers[k], so it is labelled "Below <that layer>".
  const positionOptions = useMemo(() => {
    const L = layers || [];
    const opts = [];
    if (L.length > 0) {
      opts.push({ index: L.length, label: `Above "${L[L.length - 1].name || "Untitled"}"` });
    }
    for (let k = L.length - 1; k >= 1; k--) {
      opts.push({ index: k, label: `Below "${L[k].name || "Untitled"}"` });
    }
    opts.push({ index: 0, label: "Bottom" });
    return opts;
  }, [layers]);

  const layerName = (l) => l?.name?.trim() || "Untitled";

  const openSend = (song, section) => {
    setSendReq({ song, section });
    setDlgStep("layer");
    setDlgLayer(null);
    setPendingDest(null);
    setDontAsk(false);
  };

  const closeSend = () => setSendReq(null);

  const askLinesPerShot = (dest, backStep = "layer") => {
    setPendingDest(dest);
    setLinesBackStep(backStep);
    setDlgStep("lines");
  };

  const finishSend = (dest, perShot, layout) => {
    const req = sendReq;
    closeSend();
    if (req) onSendToStage?.(req.song, req.section, dest, perShot, layout);
  };

  const pickLayer = (layer) => {
    if (rememberMode) {
      askLinesPerShot({ kind: "layer", layerId: layer.id, mode: rememberMode }, "layer");
      return;
    }
    setDlgLayer(layer);
    setDlgStep("mode");
  };

  const pickMode = (mode) => {
    if (dontAsk) setRememberMode(mode);
    askLinesPerShot({ kind: "layer", layerId: dlgLayer.id, mode }, "mode");
  };

  const commitLinesPerShot = (wholeSection = false) => {
    const n = wholeSection ? 0 : Math.max(1, Math.floor(Number(linesPerShot) || 1));
    finishSend(pendingDest, n, lyricLayout);
  };

  // Escape closes the dialog without changes.
  useEffect(() => {
    if (!sendReq) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") closeSend();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sendReq]);

  return (
    <div className={styles.panel}>
      {view === "list" && (
        <>
          <div className={styles.searchRow}>
            <input
              className={styles.search}
              placeholder="Search title or lyrics — Tamil or Tanglish…"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button className={styles.iconBtn} onClick={() => setQuery("")} title="Clear search">
                <Icon d={ICON_X} />
              </button>
            )}
          </div>
          <div className={styles.webRow}>
            <select className={styles.engine} value={engine} onChange={(e) => setEngine(e.target.value)} title="Lyrics search engine">
              {WEB_ENGINES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
            <button className={styles.webBtn} onClick={() => webSearch()} disabled={!query.trim() && !form.title.trim()} title="Opens the built-in search window with the exact search text — select lyrics there and click “Send lyrics”, or copy them and paste below">
              Search web
            </button>
          </div>
          <div className={styles.list}>
            {results.length === 0 && (
              <div className={styles.empty}>
                {songs.length === 0
                  ? "No songs yet — add one below."
                  : query.trim()
                    ? `No song found for “${query.trim()}”.`
                    : "No matches."}
                {query.trim() && (
                  <div className={styles.emptyActions}>
                    <button className={styles.webBtn} onClick={() => openWebSearch("google")} title="Search the exact text above in the built-in window">
                      Search Google
                    </button>
                    <button className={styles.newBtn} onClick={copyAndNewSong} title="Copy the search text, open a new song with it as the title, and prefill lyrics copied from your browser">
                      Copy &amp; new song
                    </button>
                  </div>
                )}
              </div>
            )}
            {results.map(({ song: s, match: m }) => (
              <button key={s.id} className={styles.songRow} onClick={() => openSong(s)}>
                <span className={styles.songTitle}>{s.title}</span>
                <span className={styles.songMeta}>
                  {s.artist ? (
                    <>
                      <span className={styles.songArtist}>{s.artist}</span>
                      <span className={styles.songDivider} aria-hidden="true">·</span>
                    </>
                  ) : null}
                  <span className={styles.songCount}>
                    {s.sections?.length || 0} section{s.sections?.length === 1 ? "" : "s"}
                  </span>
                </span>
                {m && (
                  <span className={styles.songMatch}>
                    {m.section}: {m.line}
                  </span>
                )}
              </button>
            ))}
          </div>
          <button className={styles.newBtn} onClick={() => { setView("new"); setSel(null); setForm({ title: "", artist: "", lyrics: "" }); setTitleTouched(false); setError(""); }}>
            <Icon d={ICON_PLUS} size={12} />
            New song
          </button>
        </>
      )}

      {view === "detail" && sel && (
        <div className={styles.detail}>
          <div className={styles.detailHead}>
            <button className={styles.backBtn} onClick={() => setView("list")} title="Back to list">
              <Icon d={ICON_BACK} />
            </button>
            <div className={styles.detailTitleWrap}>
              <div className={styles.detailTitle}>{sel.title}</div>
              {sel.artist && <div className={styles.songArtist}>{sel.artist}</div>}
            </div>
          </div>
          <div className={styles.detailActions}>
            <button className={styles.sendAll} onClick={() => openSend(sel, null)} title="Add every section to Preview as text shots">
              Add all sections
            </button>
            <button className={styles.iconBtn} onClick={() => { setSel(sel); setForm({ title: sel.title, artist: sel.artist || "", lyrics: sel.sections.map(sectionToText).join("\n\n") }); setTitleTouched(!!sel.title); setView("new"); setError(""); }} title="Edit song">
              <Icon d={ICON_EDIT} />
            </button>
            <button className={styles.iconBtn} onClick={removeSong} title="Delete song">
              <Icon d={ICON_TRASH} />
            </button>
          </div>
          <div className={styles.sections}>
            {sel.sections.map((s, i) => (
              <div key={i} className={styles.section}>
                <div className={styles.sectionHead}>
                  <span className={styles.sectionLabel}>{s.label}</span>
                  <button
                    className={styles.sendBtn}
                    onClick={() => openSend(sel, s)}
                    title={`Add "${s.label}" to Preview as text shots`}
                  >
                    <Icon d={ICON_PLUS} size={10} />
                    Shot
                  </button>
                </div>
                <div className={styles.sectionLines}>
                  {s.lines.map((l, j) => <div key={j}>{l}</div>)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {view === "new" && (
        <div className={styles.form}>
          <div className={styles.detailHead}>
            <button className={styles.backBtn} onClick={() => setView(sel ? "detail" : "list")} title="Back">
              <Icon d={ICON_BACK} />
            </button>
            <div className={styles.detailTitle}>{sel ? "Edit song" : "New song"}</div>
          </div>
          <input
            className={styles.input}
            placeholder="Song title — first lyric line is used if empty"
            value={form.title}
            onChange={(e) => { setTitleTouched(true); setForm({ ...form, title: e.target.value }); }}
          />
          <input
            className={styles.input}
            placeholder="Artist (optional)"
            value={form.artist}
            onChange={(e) => setForm({ ...form, artist: e.target.value })}
          />
          <div className={styles.formRow}>
            <span className={styles.formHint}>Separate sections with a blank line — “Verse 1”, “Chorus:” lines become section labels.</span>
            <button className={styles.pasteBtn} onClick={pasteLyrics}>Paste</button>
          </div>
          <textarea
            className={styles.textarea}
            placeholder={"Verse 1\nLine one\nLine two\n\nChorus\nLine one\nLine two"}
            value={form.lyrics}
            onChange={(e) => onLyricsChange(e.target.value)}
          />
          {error && <div className={styles.error}>{error}</div>}
          <button className={styles.saveBtn} disabled={busy} onClick={saveSong}>
            {busy ? "Saving…" : sel ? "Save changes" : "Save song"}
          </button>
        </div>
      )}

      {sendReq && (
        <div
          className={styles.overlay}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeSend();
          }}
        >
          <div className={styles.dialog} role="dialog" aria-modal="true" aria-label="Add song to Preview">
            {dlgStep === "layer" && (
              <>
                <div className={styles.dialogTitle}>Which layer?</div>
                <div className={styles.dialogSub}>{sendReq.song.title}</div>
                <div className={styles.optList}>
                  <button className={styles.optBtn} onClick={() => { setDlgLayer(null); setDlgStep("position"); }}>
                    <span className={styles.optName}>New layer</span>
                    <span className={styles.optMeta}>create a track for these lyrics</span>
                  </button>
                  {[...(layers || [])].reverse().map((l) => (
                    <button key={l.id} className={styles.optBtn} onClick={() => pickLayer(l)}>
                      <span className={styles.optName}>{layerName(l)}</span>
                      <span className={styles.optMeta}>
                        {(l.shots?.length || 0)} shot{(l.shots?.length || 0) === 1 ? "" : "s"}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {dlgStep === "position" && (
              <>
                <div className={styles.dialogTitle}>New layer position</div>
                <div className={styles.dialogSub}>{sendReq.song.title}</div>
                <div className={styles.optList}>
                  {positionOptions.map((o) => (
                    <button
                      key={o.index}
                      className={styles.optBtn}
                      onClick={() => askLinesPerShot({ kind: "new", index: o.index, name: sendReq.song.title }, "position")}
                    >
                      <span className={styles.optName}>{o.label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {dlgStep === "mode" && dlgLayer && (
              <>
                <div className={styles.dialogTitle}>Into “{layerName(dlgLayer)}”</div>
                <div className={styles.dialogSub}>What happens to existing text shots?</div>
                <div className={styles.optList}>
                  <button className={styles.optBtn} onClick={() => pickMode("replaceText")}>
                    <span className={styles.optName}>Overwrite text shots</span>
                    <span className={styles.optMeta}>remove this layer's text shots, then add lyrics</span>
                  </button>
                  <button className={styles.optBtn} onClick={() => pickMode("append")}>
                    <span className={styles.optName}>Add as new shots</span>
                    <span className={styles.optMeta}>keep the shots already there</span>
                  </button>
                </div>
                <label className={styles.checkRow}>
                  <input type="checkbox" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} />
                  Don't ask again
                </label>
              </>
            )}

            {dlgStep === "lines" && sendReq && (
              <>
                <div className={styles.dialogTitle}>Lines per shot</div>
                <div className={styles.dialogSub}>{sendReq.song.title}</div>
                <div className={styles.linesBody}>
                  <label className={styles.linesField}>
                    <span>Lyric lines in each shot</span>
                    <input
                      className={styles.linesInput}
                      type="number"
                      min="1"
                      max="99"
                      value={linesPerShot}
                      onChange={(e) => setLinesPerShot(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitLinesPerShot(false);
                      }}
                    />
                  </label>
                  <div className={styles.linesHint}>
                    Each section is split on its own — leftover lines stay in their own shot and never borrow from the next section.
                  </div>
                  <div className={styles.linesField}>
                    <span>Display</span>
                    <div className={styles.layoutGroup}>
                      <button
                        type="button"
                        className={`${styles.layoutBtn} ${lyricLayout === "full" ? styles.layoutBtnActive : ""}`}
                        onClick={() => setLyricLayout("full")}
                      >
                        Full screen
                      </button>
                      <button
                        type="button"
                        className={`${styles.layoutBtn} ${lyricLayout === "bottom" ? styles.layoutBtnActive : ""}`}
                        onClick={() => setLyricLayout("bottom")}
                      >
                        Bottom bar
                      </button>
                    </div>
                  </div>
                  {lyricLayout === "bottom" && (
                    <div className={styles.linesHint}>
                      News-style lower third at the bottom of the screen with a dark bar. Best with 2 lines per shot.
                    </div>
                  )}
                  <button className={styles.optBtn} onClick={() => commitLinesPerShot(true)}>
                    <span className={styles.optName}>Whole section</span>
                    <span className={styles.optMeta}>one shot per section (no splitting)</span>
                  </button>
                </div>
              </>
            )}

            <div className={styles.dialogActions}>
              {dlgStep === "lines" ? (
                <button className={styles.dialogBtn} onClick={() => setDlgStep(linesBackStep)}>Back</button>
              ) : dlgStep !== "layer" && (
                <button className={styles.dialogBtn} onClick={() => setDlgStep("layer")}>Back</button>
              )}
              <button className={styles.dialogBtn} onClick={closeSend}>Cancel</button>
              {dlgStep === "lines" && (
                <button className={styles.dialogPrimary} onClick={() => commitLinesPerShot(false)}>
                  Add shots
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
