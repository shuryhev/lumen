export function Logo({ size = 40 } = {}) {
  const w = size;
  const h = Math.round(size * 96 / 80);
  return `
    <svg class="logo-mark" width="${w}" height="${h}" viewBox="0 0 80 96" fill="none" aria-hidden="true">
      <path d="M40 90 L74 68 L40 56 L6 68 Z" fill="currentColor"/>
      <path d="M6 68 L40 56 L74 68 L40 6 Z" fill="currentColor" opacity="0.38"/>
    </svg>
  `;
}
