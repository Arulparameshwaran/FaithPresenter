import { useEffect, useMemo, useState } from "react";
import { songSearchBlob, findMatch, norm, toRoman } from "../../../shared/tamil";
import styles from "./SongsPanel.module.css";

const api = () => window.songsApi;

const WEB_ENGINES = [
  { id: "google", label: "Google", url: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}` },
  { id: "musixmatch", label: "Musixmatch", url: (q) => `https://www.musixmatch.com/search/${encodeURIComponent(q)}` },
  { id: "genius", label: "Genius", url: (q) => `https://genius.com/search?q=${encodeURIComponent(q)}` },
];

// A stanza becomes a section when its first line is a known label
// ("Verse 2", "Chorus:", "Pre-Chorus", "பாடல்"…) or a short "Label:" line.
const LABEL_RE = /^(verse|chorus|refrain|bridge|pre-?chorus|post-?chorus|intro|outro|interlude|tag|hook|instrumental|பாடல்)/i;

function parseSections(lyrics) {
  const stanzas = String(lyrics || "")
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n+/)
    .map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length > 0);
  return stanzas.map((lines, i) => {
    let label = `Section ${i + 1}`;
    const first = lines[0];
    const looksLabel =
      (first.length <= 40 && LABEL_RE.test(first)) ||
      (first.length <= 30 && first.endsWith(":"));
    if (looksLabel) {
      label = first.replace(/:$/, "").trim();
      lines.shift();
    }
    return { label, lines };
  }).filter((s) => s.lines.length > 0);
}

export default function SongsPanel({ onSendToStage }) {
  const [songs, setSongs] = useState([]);
  const [query, setQuery] = useState("");
  const [view, setView] = useState("list"); // list | detail | new
  const [sel, setSel] = useState(null);
  const [engine, setEngine] = useState("google");
  const [form, setForm] = useState({ title: "", artist: "", lyrics: "" });
  const [titleTouched, setTitleTouched] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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

  // Full-lyric search: blob covers title + artist + every label + every line,
  // in native Tamil AND romanized Tanglish — mid-song fragments hit too.
  const results = useMemo(() => {
    const q = query.trim();
    if (!q) return songs;
    // Probe both the typed text and its romanization, so Tamil and
    // Tanglish queries both hit the dual-script search blob.
    const probes = [norm(q), norm(toRoman(q))].filter(Boolean);
    return songs.filter((s) => {
      const blob = songSearchBlob(s);
      return probes.some((p) => blob.includes(p));
    });
  }, [songs, query]);

  const openSong = (song) => {
    setSel(song);
    setView("detail");
    setError("");
  };

  // First real lyric line (skipping a leading section label) — used as the
  // song title until the user types one themselves.
  const firstLyricLine = (lyrics) => {
    const lines = String(lyrics || "").split("\n").map((l) => l.trim()).filter(Boolean);
    const first =
      lines.find((l) => !(l.length <= 40 && LABEL_RE.test(l)) && !(l.length <= 30 && l.endsWith(":"))) ||
      lines[0] ||
      "";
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
      if (text) setForm((f) => ({ ...f, lyrics: f.lyrics ? `${f.lyrics}\n\n${text}` : text }));
    } catch {
      setError("Clipboard is not available — paste manually.");
    }
  };

  const webSearch = () => {
    const q = query.trim() || sel?.title || form.title;
    if (!q) return;
    const eng = WEB_ENGINES.find((e) => e.id === engine) || WEB_ENGINES[0];
    window.appApi?.openExternal(eng.url(q));
  };

  const sendSection = (song, section) => onSendToStage?.(song, section);

  return (
    <div className={styles.panel}>
      {view === "list" && (
        <>
          <div className={styles.searchRow}>
            <input
              className={styles.search}
              placeholder="Search title or lyrics… (Tanglish ok)"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button className={styles.iconBtn} onClick={() => setQuery("")} title="Clear">×</button>
            )}
          </div>
          <div className={styles.webRow}>
            <select className={styles.engine} value={engine} onChange={(e) => setEngine(e.target.value)} title="Lyrics search engine">
              {WEB_ENGINES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
            <button className={styles.webBtn} onClick={webSearch} disabled={!query.trim() && !form.title.trim()} title="Opens the engine in your browser — copy the lyrics, then add a new song and paste them">
              Search web
            </button>
          </div>
          <div className={styles.list}>
            {results.length === 0 && (
              <div className={styles.empty}>
                {songs.length === 0 ? "No songs yet — add one below." : "No matches."}
              </div>
            )}
            {results.map((s) => {
              const m = query.trim() ? findMatch(s, query) : null;
              return (
                <button key={s.id} className={styles.songRow} onClick={() => openSong(s)}>
                  <span className={styles.songTitle}>{s.title}</span>
                  {s.artist && <span className={styles.songArtist}>{s.artist}</span>}
                  {m && (
                    <span className={styles.songMatch}>
                      {m.section}: {m.line}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <button className={styles.newBtn} onClick={() => { setView("new"); setSel(null); setForm({ title: "", artist: "", lyrics: "" }); setTitleTouched(false); setError(""); }}>
            + New song
          </button>
        </>
      )}

      {view === "detail" && sel && (
        <div className={styles.detail}>
          <div className={styles.detailHead}>
            <button className={styles.backBtn} onClick={() => setView("list")} title="Back to list">‹</button>
            <div className={styles.detailTitleWrap}>
              <div className={styles.detailTitle}>{sel.title}</div>
              {sel.artist && <div className={styles.songArtist}>{sel.artist}</div>}
            </div>
          </div>
          <div className={styles.detailActions}>
            <button className={styles.sendAll} onClick={() => sendSection(sel, null)} title="Add every section to Preview as text shots">
              Add all sections
            </button>
            <button className={styles.iconBtn} onClick={() => { setSel(sel); setForm({ title: sel.title, artist: sel.artist || "", lyrics: sel.sections.map((s) => [s.label, ...s.lines].join("\n")).join("\n\n") }); setTitleTouched(!!sel.title); setView("new"); setError(""); }} title="Edit song">✎</button>
            <button className={styles.iconBtn} onClick={removeSong} title="Delete song">🗑</button>
          </div>
          <div className={styles.sections}>
            {sel.sections.map((s, i) => (
              <div key={i} className={styles.section}>
                <div className={styles.sectionHead}>
                  <span className={styles.sectionLabel}>{s.label}</span>
                  <button
                    className={styles.sendBtn}
                    onClick={() => sendSection(sel, s)}
                    title={`Add "${s.label}" to Preview as a text shot`}
                  >
                    + Shot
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
            <button className={styles.backBtn} onClick={() => setView(sel ? "detail" : "list")} title="Back">‹</button>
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
    </div>
  );
}
