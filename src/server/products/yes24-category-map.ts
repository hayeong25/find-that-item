const leafNames = new Set(['그림책', '소설책', '시집', '실용서', '학습서']);

export function parseYes24CategoryMap(raw?: string): Map<string, string> {
  if (!raw?.trim()) return new Map();

  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();

    const entries = Object.entries(value);
    for (const [classification, leaf] of entries) {
      // A source path must identify an actual leaf. A combined genre is not a leaf.
      const last = classification.split('-').at(-1)?.trim();
      if (!classification.startsWith('국내도서-') || classification !== classification.trim() ||
        /[\p{Cc}\p{Cf}]/u.test(classification) || !last || /[/·]/.test(last) || !leafNames.has(leaf)) {
        throw new Error();
      }
    }
    return new Map(entries);
  } catch {
    throw new Error('YES24_CATEGORY_MAP_JSON에 확인된 국내도서 소분류 전체 경로와 고정 소분류명을 설정하세요.');
  }
}
