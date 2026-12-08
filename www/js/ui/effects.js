/**
 * Lightweight Hardware-Accelerated 3D Perspective Micro-Tilt for Interactive Glass Cards.
 * Automatically disabled on touch devices and when prefers-reduced-motion is active.
 */
export function attachCard3DTilt(root, selector = '.glass-3d-card') {
  if (!root || typeof window === 'undefined') return;
  const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!finePointer || reducedMotion) return;

  const cards = root.querySelectorAll(selector);
  for (const card of cards) {
    if (card.dataset.tiltBound === '1') continue;
    card.dataset.tiltBound = '1';
    let rafId = 0;

    card.addEventListener('mousemove', (e) => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = (e.clientX - rect.left) / rect.width - 0.5;
        const py = (e.clientY - rect.top) / rect.height - 0.5;
        const rotX = (-py * 4.5).toFixed(2);
        const rotY = (px * 4.5).toFixed(2);
        card.style.transform = `translateY(-4px) rotateX(${rotX}deg) rotateY(${rotY}deg)`;
      });
    });

    card.addEventListener('mouseleave', () => {
      if (rafId) cancelAnimationFrame(rafId);
      card.style.transform = '';
    });
  }
}
