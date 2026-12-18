import { useEffect, useState } from 'react';

/**
 * Fetches data whenever `key` changes and ignores responses for keys that are no longer current.
 *
 * Without the key check, switching quickly between filters or tabs could let a slow, older
 * response overwrite a newer one. `key` must encode every input the fetcher depends on;
 * pass null to skip fetching.
 *
 * @param {() => Promise<any>} fetcher
 * @param {string|null} key
 */
export default function useApi(fetcher, key) {
  const [state, setState] = useState({ key: null, data: null, error: null });

  useEffect(() => {
    if (key == null) return undefined;
    let cancelled = false;
    fetcher()
      .then((data) => !cancelled && setState({ key, data, error: null }))
      .catch((error) => !cancelled && setState({ key, data: null, error }));
    return () => {
      cancelled = true;
    };
    // `key` captures all of the fetcher's inputs by contract, so the fetcher itself is not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const current = key != null && state.key === key;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: key != null && !current,
  };
}
