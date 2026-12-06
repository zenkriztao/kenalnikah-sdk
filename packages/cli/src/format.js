// Human readable text output. Every formatter returns a string without a trailing newline.

/**
 * Formats an IDR amount as Rp29.000.
 * @param {unknown} amount
 * @returns {string}
 */
export function rupiah(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '-';
  const digits = Math.round(Math.abs(amount))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${amount < 0 ? '-' : ''}Rp${digits}`;
}

/**
 * Formats a list page with a per-item formatter and a pagination hint.
 * @param {{data?: unknown[], has_more?: boolean, next_cursor?: string|null, total?: number}} page
 * @param {(item: any) => string} formatItem
 */
export function formatPage(page, formatItem) {
  const items = Array.isArray(page?.data) ? page.data : [];
  if (items.length === 0) return 'No results.';
  const body = items.map(formatItem).join('\n\n');
  if (!page.has_more || !page.next_cursor) return body;
  const total = typeof page.total === 'number' ? ` of ${page.total}` : '';
  return `${body}\n\nShowing ${items.length}${total}. Next page: --cursor ${page.next_cursor}`;
}

export function trackSummary(t) {
  return lines(`${t.id}  ${t.name}`, indent(t.summary), indent(t.page_url ?? t.url));
}

export function trackDetail(t) {
  const steps = (t.how_it_works ?? []).map((step, i) => lines(`  ${i + 1}. ${step.title}`, indent(step.body, 5)));
  return lines(
    `${t.name} (${t.id})`,
    t.summary,
    t.page_url && `Page: ${t.page_url}`,
    steps.length > 0 && `\nHow it works:\n${steps.join('\n')}`,
  );
}

function priceLine(p) {
  const normal = p.normal_price_idr && p.normal_price_idr !== p.price_idr ? `, normal ${rupiah(p.normal_price_idr)}` : '';
  const intro = p.intro ? ', intro price' : '';
  return `  ${p.label ?? p.period} (${p.days} days): ${rupiah(p.price_idr)}${normal}${intro}`;
}

export function membershipSummary(m) {
  const from = m.price_from_idr > 0 ? `from ${rupiah(m.price_from_idr)}` : 'free';
  return lines(`${m.id}  ${m.name}  ${from}`, ...(m.prices ?? []).map(priceLine));
}

function copyBlock(name, copy) {
  if (!copy) return null;
  const features = (copy.features ?? []).map((f) => `  - ${f}`);
  return lines(`${name}: ${copy.tagline ?? ''}`.trimEnd(), ...features);
}

export function membershipDetail(m) {
  return lines(
    membershipSummary(m),
    m.sellable === false && 'Not sold online.',
    copyBlock('\nTaaruf', m.copy?.taaruf),
    copyBlock('\nSwipe', m.copy?.swipe),
    m.page_url && `\nPage: ${m.page_url}`,
    m.buy_url && `Buy: ${m.buy_url}`,
  );
}

export function invitationSummary(p) {
  return lines(
    `${p.id}  ${p.name}  ${rupiah(p.price_idr)}  (${p.days} days)`,
    indent(p.detail),
    p.send_when && indent(`Sent: ${p.send_when}`),
    indent(p.order_url ?? p.url),
  );
}

export function guideSummary(g) {
  return lines(`${g.title} [${g.category}]`, indent(g.summary), indent(g.url));
}

export function faqSummary(f) {
  return lines(`Q: ${f.question}`, `A: ${f.answer}`, indent(f.url));
}

export function citySummary(c) {
  const pages = Object.entries(c.pages ?? {}).map(([track, url]) => indent(`${track}: ${url}`));
  return lines(`${c.slug}  ${c.label ?? c.name}`, ...pages);
}

export function searchHit(h) {
  return lines(`${h.title} (${h.kind})`, indent(h.url), indent(truncate(h.snippet, 160)));
}

export function markdownPage(p) {
  if (p.markdown) return p.markdown.trimEnd();
  return lines(p.title, p.description, p.url);
}

export function planAccepted(p) {
  return lines(
    `Readiness plan ${p.id} is ${p.status}.`,
    p.message,
    `Check it with: kenalnikah plan get ${p.id}`,
  );
}

export function planDetail(p) {
  if (p.status !== 'completed') return planAccepted(p);
  const input = p.input ?? {};
  const focus = Array.isArray(input.focus) && input.focus.length > 0 ? `, focus ${input.focus.join(', ')}` : '';
  return lines(
    `Readiness plan ${p.id} (${p.status}, revision ${p.revision})`,
    `Track ${input.track}, target ${input.target_date}, stage ${input.stage}${focus}`,
    p.expires_at && `Expires ${p.expires_at}`,
    p.plan && `\n${renderValue(p.plan).trimEnd()}`,
  );
}

export function apiIndex(i) {
  return lines(`${i.name} ${i.version}${i.sandbox ? ' (sandbox)' : ''}`, `Docs: ${i.documentation}`, `OpenAPI: ${i.openapi}`);
}

/**
 * Renders any JSON value as indented, YAML-like text.
 * @param {unknown} value
 * @param {string} [pad]
 * @returns {string}
 */
export function renderValue(value, pad = '') {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return `${pad}${value}`;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item === null || typeof item !== 'object') return `${pad}- ${item}`;
        return `${pad}- ${renderValue(item, `${pad}  `).trimStart()}`;
      })
      .join('\n');
  }
  return Object.entries(value)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([key, v]) => {
      const label = key.replace(/_/g, ' ');
      if (typeof v !== 'object') return `${pad}${label}: ${v}`;
      return `${pad}${label}:\n${renderValue(v, `${pad}  `)}`;
    })
    .join('\n');
}

function lines(...parts) {
  return parts.filter((part) => typeof part === 'string' && part !== '').join('\n');
}

function indent(text, size = 2) {
  if (typeof text !== 'string' || text === '') return null;
  const pad = ' '.repeat(size);
  return text
    .split('\n')
    .map((line) => pad + line)
    .join('\n');
}

function truncate(text, max) {
  if (typeof text !== 'string') return null;
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 3)}...` : flat;
}
