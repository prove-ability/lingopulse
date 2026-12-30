import { useEffect, useState } from 'react';

export function useCopySnippet(snippet: string) {
  const [result, setResult] = useState<{
    snippet: string;
    status: 'copied' | 'copyFailed';
  } | null>(null);

  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(null), 3000);
    return () => window.clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setResult({ snippet, status: 'copied' });
    } catch {
      setResult({ snippet, status: 'copyFailed' });
    }
  }

  return { copy, status: result?.snippet === snippet ? result.status : null };
}
