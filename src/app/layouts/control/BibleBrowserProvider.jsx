import { useCallback, useEffect, useState } from "react";
import { BibleBrowserContext } from "./bibleBrowser";
import { TRANSLATIONS, getAllTranslations, loadCustomTranslations, listBooks, getChapter } from "../../../services/bible";

export default function BibleBrowserProvider({ children }) {
  const [customLoaded, setCustomLoaded] = useState(false);
  const [ipcVersions, setIpcVersions] = useState([]);
  const [translationId, setTranslationIdState] = useState(TRANSLATIONS[0].id);
  const [book, setBook] = useState(null);
  const [chapter, setChapter] = useState(1);

  // Keyed async results: state only changes inside promise callbacks.
  const [booksResult, setBooksResult] = useState({ key: null, list: null, error: null });
  const [chapterResult, setChapterResult] = useState({ key: null, bookName: "", verses: [], error: null });

  // Load user-added translations from versions.json and imported versions
  const reloadCustomVersions = useCallback(() => {
    window.bibleApi?.customVersions?.()
      .then((list) => setIpcVersions(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadCustomTranslations().then(() => setCustomLoaded(true));
    reloadCustomVersions();
  }, [reloadCustomVersions]);

  const translations = [...getAllTranslations(), ...ipcVersions];
  const translation = translations.find((t) => t.id === translationId) || translations[0];

  // Load book list when translation changes
  useEffect(() => {
    let live = true;
    listBooks(translation)
      .then((list) => {
        if (!live) return;
        setBooksResult({ key: translationId, list, error: null });
        setBook((current) =>
          current && list.some((b) => b.code === current) ? current : list[0]?.code ?? null
        );
        setChapter(1);
      })
      .catch((e) => live && setBooksResult({ key: translationId, list: null, error: e.message }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [translationId]);

  // Load chapter when book/chapter changes
  useEffect(() => {
    if (!book) return;
    const key = `${translationId}/${book}/${chapter}`;
    let live = true;
    getChapter(translation, book, chapter)
      .then((result) => {
        if (!live) return;
        setChapterResult({ key, bookName: result.bookName, verses: result.verses, error: null });
        // Let the display's idle book-flip animation page through this chapter
        window.presenter?.setBrowse({
          translationId,
          translationName: translation.name,
          bookCode: book,
          bookName: result.bookName,
          chapter,
          verses: result.verses,
        });
      })
      .catch((e) => live && setChapterResult({ key, bookName: "", verses: [], error: e.message }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [translationId, book, chapter]);

  const books = booksResult.key === translationId ? booksResult.list || [] : [];
  const bookName = chapterResult.key === `${translationId}/${book}/${chapter}` ? chapterResult.bookName : "";
  const verses = chapterResult.key === `${translationId}/${book}/${chapter}` ? chapterResult.verses : [];
  const chapterError = chapterResult.key === `${translationId}/${book}/${chapter}` ? chapterResult.error : null;
  const booksLoading = booksResult.key !== translationId || booksResult.list === null;
  const chapterLoading = book !== null && chapterResult.key !== `${translationId}/${book}/${chapter}`;
  const error = booksResult.key === translationId && booksResult.error
    ? booksResult.error
    : chapterError;

  const selectBook = useCallback((code) => {
    setBook(code);
    setChapter(1);
  }, []);

  const setTranslationId = useCallback((id) => {
    setTranslationIdState(id);
    setBook(null);
  }, []);

  const showVerse = useCallback(
    (v) => {
      window.presenter?.showVerse({
        type: "verse",
        translationId,
        translationName: translation.name,
        bookCode: book,
        bookName,
        chapter,
        verse: v.verse,
        text: v.text,
        reference: `${bookName} ${chapter}:${v.verse}`,
      });
    },
    [translationId, translation, book, bookName, chapter]
  );

  const value = {
    translations,
    customLoaded,
    reloadCustomVersions,
    translationId,
    setTranslationId,
    translation,
    books,
    booksLoading,
    book,
    selectBook,
    chapter,
    setChapter,
    verses,
    chapterLoading,
    bookName,
    error,
    showVerse,
  };

  return <BibleBrowserContext.Provider value={value}>{children}</BibleBrowserContext.Provider>;
}
