/**
 * Tangogo 课内单词本地缓存与静默预取（P44）
 * - 挂到 window.TangogoLessonCache
 * - localStorage 键：tangogo_lesson_words_<version>:<book>:<grade>:<lesson>
 * - TTL：30 分钟；最多保留最近 30 条；所有存储异常静默降级
 */
(function (global) {
  const KEY_PREFIX = 'tangogo_lesson_words_';
  const DEFAULT_VERSION = 'v4';
  const TTL_MS = 30 * 60 * 1000;
  const MAX_ENTRIES = 30;
  const UNIFIED_SELECT = 'id,book_id,grade_id,lesson_id,kanji,kana,pitch,pos,meaning';

  const inflightMap = new Map();

  function makeKey(book, grade, lesson, version) {
    const ver = version || DEFAULT_VERSION;
    return `${KEY_PREFIX}${ver}:${book}:${grade}:${lesson}`;
  }

  function getCached(book, grade, lesson, version) {
    try {
      if (!book || !grade || !lesson || !global.localStorage) return null;
      const raw = global.localStorage.getItem(makeKey(book, grade, lesson, version));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.words) || parsed.words.length === 0) {
        return null;
      }
      const ts = Number(parsed.t || 0);
      if (!ts || Date.now() - ts > TTL_MS) {
        return null;
      }
      return parsed.words;
    } catch (e) {
      return null;
    }
  }

  function evictOldestIfNeeded(keepKey) {
    try {
      if (!global.localStorage) return;
      const entries = [];
      for (let i = 0; i < global.localStorage.length; i++) {
        const k = global.localStorage.key(i);
        if (!k || !k.startsWith(KEY_PREFIX) || k === keepKey) continue;
        let t = 0;
        try {
          const parsed = JSON.parse(global.localStorage.getItem(k) || '{}');
          t = Number(parsed.t || 0);
        } catch (e) {}
        entries.push({ key: k, t });
      }
      if (entries.length >= MAX_ENTRIES) {
        entries.sort((a, b) => a.t - b.t);
        const toRemove = entries.length - MAX_ENTRIES + 1;
        for (let i = 0; i < toRemove; i++) {
          global.localStorage.removeItem(entries[i].key);
        }
      }
    } catch (e) {}
  }

  function setCached(book, grade, lesson, words, version) {
    try {
      if (!book || !grade || !lesson || !Array.isArray(words) || words.length === 0 || !global.localStorage) {
        return false;
      }
      const key = makeKey(book, grade, lesson, version);
      evictOldestIfNeeded(key);
      global.localStorage.setItem(key, JSON.stringify({
        t: Date.now(),
        words
      }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function removeCached(book, grade, lesson, version) {
    try {
      if (!book || !grade || !lesson || !global.localStorage) return;
      global.localStorage.removeItem(makeKey(book, grade, lesson, version));
    } catch (e) {}
  }

  async function fetchLessonWords(sbClient, book, grade, lesson, opts = {}) {
    if (!sbClient || !book || !grade || !lesson) {
      return { data: null, error: new Error('missing client or lesson params') };
    }
    const version = opts.version || DEFAULT_VERSION;
    const inflightKey = `${version}:${book}:${grade}:${lesson}`;
    if (inflightMap.has(inflightKey)) {
      return inflightMap.get(inflightKey);
    }

    const p = (async () => {
      try {
        const { data, error } = await sbClient
          .from('words')
          .select(UNIFIED_SELECT)
          .eq('book_id', book)
          .eq('grade_id', grade)
          .eq('lesson_id', lesson)
          .order('sort_order', { ascending: true })
          .order('id', { ascending: true });

        if (!error && Array.isArray(data)) {
          if (data.length > 0) {
            setCached(book, grade, lesson, data, version);
          } else if (opts.clearIfEmpty) {
            removeCached(book, grade, lesson, version);
          }
        }
        return { data, error };
      } catch (e) {
        return { data: null, error: e };
      } finally {
        inflightMap.delete(inflightKey);
      }
    })();

    inflightMap.set(inflightKey, p);
    return p;
  }

  function prefetch(sbClient, book, grade, lesson, version) {
    try {
      if (!sbClient || !book || !grade || !lesson) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const conn = typeof navigator !== 'undefined' && navigator.connection;
      if (conn && conn.saveData) return;
      if (getCached(book, grade, lesson, version)) return;
      fetchLessonWords(sbClient, book, grade, lesson, { version }).catch(() => {});
    } catch (e) {}
  }

  global.TangogoLessonCache = {
    TTL_MS,
    MAX_ENTRIES,
    UNIFIED_SELECT,
    getCached,
    setCached,
    removeCached,
    fetchLessonWords,
    prefetch
  };
})(window);
