/** The list's search field: titles filter as you type, note text is searched on Drive. */
import { drive } from '../drive/appDrive';
import { searchNoteText } from '../drive/notes';

const SEARCH_DELAY_MS = 300;

interface SearchHost {
  categoryIds: () => string[];
  /** Ids of notes held in memory whose text matches. */
  matchInMemory: (query: string) => string[];
}

export function createNoteSearch(host: SearchHost) {
  let query = $state('');
  /** Notes whose text matches the query, from Drive's full-text search. */
  let textMatches = $state<string[]>([]);
  let searching = $state(false);
  let failed = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let searchSeq = 0;

  /**
   * Titles filter as you type; the note text is searched on Drive once typing
   * pauses. Notes kept in memory are matched here too, since Drive takes a
   * moment to index new text.
   */
  function search(q: string) {
    query = q;
    clearTimeout(timer);
    const seq = ++searchSeq;
    failed = false;
    if (!q.trim()) {
      textMatches = [];
      searching = false;
      return;
    }
    searching = true;
    timer = setTimeout(async () => {
      const local = host.matchInMemory(q);
      let found: string[] = [];
      try {
        found = await searchNoteText(drive, host.categoryIds(), q);
      } catch {
        if (seq === searchSeq) failed = true;
      }
      if (seq !== searchSeq) return;
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- only removes doubles
      textMatches = [...new Set([...found, ...local])];
      searching = false;
    }, SEARCH_DELAY_MS);
  }

  return {
    get query() {
      return query;
    },
    get textMatches() {
      return textMatches;
    },
    get searching() {
      return searching;
    },
    get failed() {
      return failed;
    },
    search,
    dispose: () => clearTimeout(timer),
  };
}
