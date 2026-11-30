/**
 * Vietnamese diacritic-insensitive text normalization and search helpers.
 */

export function normalizeVietnameseSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

export function matchesVietnameseSearch(haystack: string, query: string): boolean {
  const normalizedQuery = normalizeVietnameseSearch(query);
  if (!normalizedQuery) {
    return true;
  }

  const normalizedHaystack = normalizeVietnameseSearch(haystack);
  if (!normalizedHaystack) {
    return false;
  }

  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  return terms.every((term) => normalizedHaystack.includes(term));
}
