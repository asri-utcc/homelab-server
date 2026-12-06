import React from 'react';
import { Img, staticFile, useVideoConfig } from 'remotion';
import { THAI_FONT_FAMILY } from './ThaiFontLoader';

export type BrandKey = 'yaolok' | 'jaisangob' | 'none';

export interface CornerWatermarkProps {
  brand?: BrandKey;
}

/**
 * Standard Corner Watermark (โลโก้ลอยตลอดทั้งคลิป)
 * - 9:16 Safe Zone: top: 130, right: 48
 * - 16:9 Safe Zone: top: 48, right: 48
 * - yaolok ("ย่อโลกมายำ"): 64px logo + 24px bold label
 * - jaisangob ("ใจที่สงบเมื่อรำลึก"): 48px golden orb + 24px bold label
 */
export const CornerWatermark: React.FC<CornerWatermarkProps> = ({ brand = 'yaolok' }) => {
  const { width, height } = useVideoConfig();

  if (brand === 'none') {
    return null;
  }

  const isLandscape = width > height;
  const isYaolok = brand !== 'jaisangob';
  const label = isYaolok ? 'ย่อโลกมายำ' : 'ใจที่สงบเมื่อรำลึก';

  return (
    <div
      style={{
        position: 'absolute',
        top: isLandscape ? 48 : 130,
        right: 48,
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '10px 22px 10px 14px',
        borderRadius: 999,
        background: 'rgba(10, 20, 38, 0.52)',
        border: '1.5px solid rgba(255, 255, 255, 0.22)',
        backdropFilter: 'blur(8px)',
        opacity: 0.85,
        zIndex: 90,
        pointerEvents: 'none',
      }}
    >
      {isYaolok ? (
        <Img
          src={staticFile('logos/yaolokmayam.png')}
          style={{ width: 64, height: 64, objectFit: 'contain' }}
        />
      ) : (
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: '50%',
            background: 'radial-gradient(circle, #FFD166 0%, #D4A373 100%)',
            boxShadow: '0 0 14px rgba(255, 209, 102, 0.7)',
            flexShrink: 0,
          }}
        />
      )}
      <span
        style={{
          color: '#FFFFFF',
          fontSize: 24,
          fontWeight: 700,
          fontFamily: THAI_FONT_FAMILY,
          letterSpacing: 0.3,
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
    </div>
  );
};
