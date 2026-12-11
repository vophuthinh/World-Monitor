import { fetchTextWithTimeout, DEFAULT_BROWSER_UA } from '../../lib/http';

/** Microsoft's public, keyless MCP server for Azure Updates (the RSS feed answers 403 to automated requests). */
export const AZURE_UPDATES_MCP_URL = 'https://www.microsoft.com/releasecommunications/mcp';

/** Used when the MCP server refuses too: it sits behind the same CDN. */
export const AZURE_UPDATES_FALLBACK_URL =
  'https://news.google.com/rss/search?q=intitle:Azure+(%22generally+available%22+OR+%22public+preview%22+OR+retirement)+site:microsoft.com+-site:learn.microsoft.com+when:21d&hl=en-US&gl=US&ceid=US:en';

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Turn the MCP reply (one SSE event) into RSS so the normal feed parser handles it. Throws when empty. */
export function azureUpdatesToRss(reply: string): string {
  const event = reply.split('\n').find((line) => line.startsWith('data: '));
  const message = JSON.parse(event ? event.slice(6) : reply) as {
    result?: { content?: Array<{ text?: string }> };
    error?: { message?: string };
  };
  const rawText = message?.result?.content?.[0]?.text;
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error(
      `Azure Updates: malformed or empty MCP reply${message?.error?.message ? ` (${message.error.message})` : ''}`,
    );
  }
  const parsed = JSON.parse(rawText) as {
    items?: Array<{ id: string; title: string; created: string }>;
  };
  const items = Array.isArray(parsed?.items) ? parsed.items : [];
  if (!items.length) throw new Error('Azure Updates: no recent items');
  const xml = items
    .toSorted((a, b) => Date.parse(b.created) - Date.parse(a.created))
    .map(
      (i) =>
        `<item><title>${escapeXml(i.title)}</title><link>https://azure.microsoft.com/en-us/updates?id=${encodeURIComponent(i.id)}</link><pubDate>${new Date(i.created).toUTCString()}</pubDate></item>`,
    );
  return `<rss><channel>${xml.join('')}</channel></rss>`;
}

export async function fetchAzureUpdatesRss(now = Date.now()): Promise<string> {
  // The tool cannot sort and pages at 50, so ask for a window that normally fits in one page.
  // ponytail: in a burst week (Ignite) the newest items may fall on page 2; follow `hasMore` if that matters.
  const since = new Date(now - 10 * 86_400_000).toISOString().slice(0, 10);
  const { text } = await fetchTextWithTimeout(AZURE_UPDATES_MCP_URL, {
    method: 'POST',
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_recent_azure_updates', arguments: { filter: `created ge ${since}T00:00:00Z` } },
    }),
    timeoutMs: 15_000,
    retries: 0,
    userAgent: DEFAULT_BROWSER_UA,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
  });
  return azureUpdatesToRss(text);
}
