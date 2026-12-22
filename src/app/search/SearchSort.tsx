'use client';

import { useRouter } from 'next/navigation';

export default function SearchSort({ path, sort }: { path: string; sort: string }) {
  const router = useRouter();
  return (
    <label className="search-sort">
      정렬
      <select value={sort} onChange={(event) => {
        const url = new URL(path, window.location.origin);
        if (event.target.value) url.searchParams.set('sort', event.target.value);
        else url.searchParams.delete('sort');
        router.push(`${url.pathname}${url.search}`);
      }}>
        <option value="">추천순</option>
        <option value="price-asc">낮은 가격순</option>
        <option value="price-desc">높은 가격순</option>
      </select>
    </label>
  );
}
