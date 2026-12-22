'use client';

import { useState } from 'react';
import Icon from '../app/Icon';

export default function ProductImage({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="product-image">
      {src && !failed ? (
        // 상품 공급자가 제공한 원본 대표 이미지 주소를 사용한다.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : <span className="image-placeholder"><Icon name="noImage" />이미지 없음</span>}
    </div>
  );
}
