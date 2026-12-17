/** Word shown in the "Chủ đề nóng" cloud: Google Trends queries plus world-attention terms. */

export type CloudKind = 'news' | 'tech' | 'policy' | 'trend' | 'bluesky';

export interface CloudWord {
  term: string;
  /** Items that mention it (0 for a trend query that no item repeats). */
  docs: number;
  sources: number;
  /** 0 < weight <= 1, for sizing. */
  weight: number;
  kind: CloudKind;
  /** Co-occurring event/story facet when >= 60% of the topic's reports converge on one angle. */
  context?: string;
  /** True when multi-outlet coverage surged within the last 6 hours. */
  surging?: boolean;
  /** Newest representative headline for tooltip preview. */
  leadHeadline?: string;
  /** Short extra line for the tooltip, e.g. search volume of a trend. */
  note?: string;
  /** External page opened on click, for words that are not backed by items in the app. */
  href?: string;
}

/** A cloud word once checked against the lists a click opens; `target` is the tab that holds its items. */
export interface ResolvedCloudWord extends CloudWord {
  target: 'news' | 'tech' | 'policy';
}
