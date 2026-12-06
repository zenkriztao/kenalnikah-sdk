// Type declarations for kenalnikah-sdk.
// API reference: https://kenalnikah.id/openapi.json

export declare const VERSION: string;
export declare const DEFAULT_BASE_URL: 'https://kenalnikah.id/api/v1';
export declare const SANDBOX_BASE_URL: 'https://kenalnikah.id/api/sandbox/v1';

export type TrackId = 'taaruf' | 'kristen' | 'chindo';
export type MembershipId = 'gratis' | 'plus' | 'premium' | 'prioritas';
export type PricePeriod = 'weekly' | 'month1' | 'month3' | 'month6';
export type GuideCategory = 'panduan' | 'bantuan' | 'perjalanan' | 'alat' | 'jalur';
export type SearchKind = 'page' | 'developer';
export type ReadinessStage = 'belum-mulai' | 'profil-siap' | 'sedang-kenalan' | 'menuju-lamaran';
export type ReadinessFocus = 'ilmu' | 'keuangan' | 'keluarga' | 'kesehatan' | 'dokumen' | 'acara';
export type ReadinessStatus = 'queued' | 'completed';

export interface Page<T> {
  data: T[];
  next_cursor: string | null;
  has_more: boolean;
  total: number;
}

export interface PageParams {
  /** Opaque cursor from a previous page's `next_cursor`. */
  cursor?: string;
  /** Items per page, 1 to 50. Default 20. */
  limit?: number;
}

export interface ApiIndex {
  name: string;
  version: string;
  sandbox: boolean;
  authentication: 'none';
  documentation: string;
  openapi: string;
  endpoints: unknown[];
}

export interface Track {
  id: TrackId;
  slug: string;
  name: string;
  short_name: string;
  summary: string;
  page_url: string;
  url: string;
  how_it_works: Array<{ title: string; body: string }>;
}

export interface MembershipPrice {
  period: PricePeriod;
  label: string;
  days: number;
  price_idr: number;
  normal_price_idr: number;
  intro: boolean;
}

export interface MembershipCopy {
  tagline: string;
  features: string[];
}

export interface Membership {
  id: MembershipId;
  name: string;
  sellable: boolean;
  price_from_idr: number;
  prices: MembershipPrice[];
  copy: { taaruf: MembershipCopy; swipe: MembershipCopy };
  page_url: string;
  buy_url: string;
  url: string;
}

export interface InvitationPackage {
  id: string;
  name: string;
  days: number;
  price_idr: number;
  send_when: string;
  detail: string;
  order_url: string;
  url: string;
}

export interface Guide {
  path: string;
  title: string;
  summary: string;
  category: GuideCategory;
  url: string;
  markdown_url: string;
}

export interface FaqEntry {
  id: string;
  question: string;
  answer: string;
  url: string;
}

export interface City {
  slug: string;
  name: string;
  label: string;
  pages: { taaruf: string; kristen: string; chindo: string };
}

export interface SearchHit {
  title: string;
  url: string;
  path: string;
  kind: SearchKind;
  snippet: string;
  score: number;
  markdown_url: string;
}

export interface MarkdownPage {
  path: string;
  url: string;
  title: string;
  description: string;
  kind: string;
  markdown: string;
}

export interface ReadinessPlanInput {
  track: TrackId;
  /** YYYY-MM-DD, 30 to 730 days ahead. */
  target_date: string;
  stage: ReadinessStage;
  focus?: ReadinessFocus[];
}

export type ReadinessPlanChanges = Partial<Omit<ReadinessPlanInput, 'track'>>;

export interface ReadinessPlanAccepted {
  id: string;
  status: ReadinessStatus;
  status_url: string;
  sandbox: boolean;
  message: string;
}

export interface ReadinessPlan {
  id: string;
  status: ReadinessStatus;
  revision: number;
  created_at: string;
  updated_at: string;
  expires_at: string;
  input: ReadinessPlanInput;
  /** The generated plan. Null until the status is `completed`. */
  plan: Record<string, unknown> | null;
  status_url: string;
}

export interface ClientOptions {
  /** Override the API base URL. */
  baseUrl?: string;
  /** Use https://kenalnikah.id/api/sandbox/v1 (ignored when baseUrl is set). */
  sandbox?: boolean;
  /** Custom fetch implementation. Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** User-Agent header. Sent by default outside browsers (no CORS preflight in browsers); null omits it. */
  userAgent?: string | null;
  /** Per-request timeout in milliseconds, 0 disables it. Default 30000. */
  timeoutMs?: number;
}

export interface RequestOptions {
  query?: Record<string, unknown>;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface WaitOptions {
  /** Poll interval in milliseconds. Default 1000. */
  pollIntervalMs?: number;
  /** Stop waiting after this many milliseconds. Default 60000. */
  maxWaitMs?: number;
}

export interface CreatePlanOptions extends WaitOptions {
  /** Idempotency-Key header. A random UUID is used by default. */
  idempotencyKey?: string;
  /** Poll until the plan is completed and resolve with the full plan. */
  wait?: boolean;
}

type PageOf<F> = F extends (...args: any[]) => Promise<Page<infer T>> ? T : never;

export declare class KenalNikah {
  constructor(options?: ClientOptions);
  readonly baseUrl: string;

  request<T = unknown>(method: string, path: string, options?: RequestOptions): Promise<T>;

  getIndex(): Promise<ApiIndex>;
  listTracks(params?: PageParams): Promise<Page<Track>>;
  getTrack(id: TrackId | string): Promise<Track>;
  listMemberships(params?: PageParams): Promise<Page<Membership>>;
  getMembership(id: MembershipId | string): Promise<Membership>;
  listInvitationPackages(params?: PageParams): Promise<Page<InvitationPackage>>;
  listGuides(params?: PageParams & { category?: GuideCategory; q?: string }): Promise<Page<Guide>>;
  listFaq(params?: PageParams & { q?: string }): Promise<Page<FaqEntry>>;
  listCities(params?: PageParams): Promise<Page<City>>;
  search(query: string, params?: PageParams & { kind?: SearchKind }): Promise<Page<SearchHit>>;
  search(params: PageParams & { q: string; kind?: SearchKind }): Promise<Page<SearchHit>>;
  readPage(path: string): Promise<MarkdownPage>;

  createReadinessPlan(
    input: ReadinessPlanInput,
    options: CreatePlanOptions & { wait: true },
  ): Promise<ReadinessPlan>;
  createReadinessPlan(input: ReadinessPlanInput, options?: CreatePlanOptions): Promise<ReadinessPlanAccepted>;
  getReadinessPlan(id: string): Promise<ReadinessPlan>;
  updateReadinessPlan(
    id: string,
    changes: ReadinessPlanChanges,
    options?: { idempotencyKey?: string },
  ): Promise<ReadinessPlan>;
  waitForReadinessPlan(id: string, options?: WaitOptions): Promise<ReadinessPlan>;

  paginate<K extends ListMethod>(
    list: K,
    params?: Parameters<KenalNikah[K]>[0],
  ): AsyncGenerator<PageOf<KenalNikah[K]>, void, undefined>;
  paginate<T>(
    list: (params: Record<string, unknown>) => Promise<Page<T>>,
    params?: Record<string, unknown>,
  ): AsyncGenerator<T, void, undefined>;
}

export type ListMethod =
  | 'listTracks'
  | 'listMemberships'
  | 'listInvitationPackages'
  | 'listGuides'
  | 'listFaq'
  | 'listCities';

export interface ProblemDocument {
  type?: string;
  title?: string;
  status?: number;
  code?: string;
  detail?: string;
  instance?: string;
  [key: string]: unknown;
}

export declare class KenalNikahError extends Error {
  constructor(
    message: string,
    info?: {
      status?: number;
      code?: string | null;
      title?: string | null;
      detail?: string | null;
      type?: string | null;
      instance?: string | null;
      retryAfter?: number | null;
      problem?: ProblemDocument | null;
      cause?: unknown;
    },
  );
  readonly name: 'KenalNikahError';
  /** HTTP status, or 0 when no response was received. */
  status: number;
  /** Problem code such as `not_found`, `rate_limited`, `network_error`. */
  code: string | null;
  title: string | null;
  detail: string | null;
  type: string | null;
  instance: string | null;
  /** Seconds to wait before retrying, from the Retry-After header. */
  retryAfter: number | null;
  problem: ProblemDocument | null;
}

export declare function parseRetryAfter(value: string | null | undefined, now?: number): number | null;
export declare function newIdempotencyKey(): string;
