/* ==========================================================================
   art.js — original inline SVG illustrations. They use CSS variables, so
   they follow the colour theme and light/dark mode automatically, weigh a
   few KB, and need no image files.
   ========================================================================== */
(function (global) {
  'use strict';
  const HRP = (global.HRP = global.HRP || {});

  const sparkle = (x, y, s, fill) => '<path d="M' + x + ' ' + (y - s) + 'C' + (x + s * 0.18) + ' ' + (y - s * 0.18) + ' ' + (x + s * 0.18) + ' ' + (y - s * 0.18) + ' ' + (x + s) + ' ' + y + 'C' + (x + s * 0.18) + ' ' + (y + s * 0.18) + ' ' + (x + s * 0.18) + ' ' + (y + s * 0.18) + ' ' + x + ' ' + (y + s) + 'C' + (x - s * 0.18) + ' ' + (y + s * 0.18) + ' ' + (x - s * 0.18) + ' ' + (y + s * 0.18) + ' ' + (x - s) + ' ' + y + 'C' + (x - s * 0.18) + ' ' + (y - s * 0.18) + ' ' + (x - s * 0.18) + ' ' + (y - s * 0.18) + ' ' + x + ' ' + (y - s) + 'Z" fill="' + fill + '"/>';

  /** Empty-state spot: soft blob, floating tile with the icon, sparkles. */
  function spot(iconSvg) {
    return '<div class="art-spot" aria-hidden="true">' +
      '<svg viewBox="0 0 140 110" width="140" height="110">' +
        '<ellipse cx="70" cy="98" rx="38" ry="6" fill="var(--bg-2)"/>' +
        '<path d="M30 56c0-24 18-42 42-42s40 14 40 38-18 40-42 40S30 80 30 56Z" fill="var(--sage-soft)"/>' +
        '<circle cx="114" cy="30" r="5" fill="var(--beige)"/><circle cx="24" cy="74" r="3.5" fill="var(--sage)" opacity=".55"/>' +
        sparkle(26, 30, 7, 'var(--sage)') + sparkle(118, 72, 5, 'var(--warning)') +
        '<rect x="48" y="30" width="44" height="44" rx="13" fill="var(--card)" stroke="var(--border)"/>' +
      '</svg><span class="art-spot-icon">' + iconSvg + '</span></div>';
  }

  /** Onboarding: a calm little home with a plant and a sun. */
  function home() {
    return '<svg class="art-home" viewBox="0 0 320 230" aria-hidden="true">' +
      '<circle cx="250" cy="58" r="26" fill="#F2D79B" opacity=".9"/>' +
      sparkle(60, 46, 9, 'rgba(255,255,255,.55)') + sparkle(292, 120, 6, 'rgba(255,255,255,.4)') +
      '<ellipse cx="164" cy="204" rx="150" ry="20" fill="rgba(255,255,255,.07)"/><ellipse cx="164" cy="202" rx="100" ry="10" fill="rgba(255,255,255,.06)"/>' +
      '<path d="M98 112 160 64l62 48v86H98Z" fill="#F7F7F2"/>' +
      '<path d="M86 116 160 58l74 58" fill="none" stroke="#E7D3B5" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<rect x="146" y="148" width="28" height="50" rx="6" fill="#C9D6C5"/>' +
      '<circle cx="168" cy="174" r="2.2" fill="#6F8A6C"/>' +
      '<rect x="112" y="126" width="24" height="22" rx="4" fill="#DCE7F0"/><rect x="184" y="126" width="24" height="22" rx="4" fill="#DCE7F0"/>' +
      '<path d="M124 126v22M112 137h24M196 126v22M184 137h24" stroke="#F7F7F2" stroke-width="2"/>' +
      '<rect x="238" y="172" width="26" height="26" rx="5" fill="#C9A27A"/>' +
      '<path d="M251 172c-2-16-14-20-20-30 10 2 18 8 20 18 2-12 10-22 22-24-6 10-14 20-22 36Z" fill="#A9C3A5"/>' +
      '<path d="M54 198c0-14 6-28 14-34 0 10 2 18 6 24 2-12 8-20 16-24-2 12-2 24-6 34Z" fill="#A9C3A5" opacity=".9"/>' +
      '<rect x="40" y="196" width="246" height="4" rx="2" fill="rgba(255,255,255,.25)"/>' +
    '</svg>';
  }

  /** Dashboard hero: a window whose sky follows the time of day. */
  function windowScene(period) {
    const skies = {
      morning: ['#F7D9B5', '#F3B98E'],
      afternoon: ['#BFDCEB', '#E6F1F5'],
      evening: ['#2E3A5C', '#4B4E78'],
    };
    const sk = skies[period] || skies.afternoon;
    const sun = period === 'evening'
      ? '<circle cx="118" cy="46" r="14" fill="#F4EBD0"/><circle cx="124" cy="41" r="12" fill="' + sk[0] + '"/>' +
        '<circle cx="54" cy="36" r="1.6" fill="#fff"/><circle cx="84" cy="62" r="1.2" fill="#fff"/><circle cx="140" cy="76" r="1.4" fill="#fff"/><circle cx="66" cy="78" r="1" fill="#fff"/>'
      : period === 'morning'
        ? '<circle cx="76" cy="98" r="22" fill="#FBE6B0"/><circle cx="76" cy="98" r="30" fill="#FBE6B0" opacity=".35"/>'
        : '<circle cx="124" cy="44" r="15" fill="#FFF3C8"/><circle cx="124" cy="44" r="23" fill="#FFF3C8" opacity=".35"/>' +
          '<path d="M44 70c0-6 6-10 12-8 2-6 12-8 16-2 6-1 10 3 10 8Z" fill="#fff" opacity=".9"/>';
    const hills = period === 'evening' ? '#2A4436' : '#9DB79A';
    return '<svg class="art-window" viewBox="0 0 200 180" aria-hidden="true">' +
      '<defs><linearGradient id="skyg-' + period + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + sk[0] + '"/><stop offset="1" stop-color="' + sk[1] + '"/></linearGradient>' +
      '<clipPath id="winclip-' + period + '"><rect x="30" y="18" width="140" height="120" rx="14"/></clipPath></defs>' +
      '<rect x="22" y="10" width="156" height="136" rx="20" fill="rgba(255,255,255,.12)"/>' +
      '<g clip-path="url(#winclip-' + period + ')"><rect x="30" y="18" width="140" height="120" fill="url(#skyg-' + period + ')"/>' + sun +
        '<path d="M30 118c26-16 52-18 78-8s46 8 62-4v32H30Z" fill="' + hills + '"/><path d="M30 128c30-8 70-10 140 0v10H30Z" fill="' + hills + '" opacity=".7"/></g>' +
      '<path d="M100 18v120M30 78h140" stroke="rgba(255,255,255,.55)" stroke-width="4"/>' +
      '<rect x="14" y="140" width="172" height="10" rx="5" fill="rgba(255,255,255,.22)"/>' +
      '<path d="M146 140h22l-3 26h-16Z" fill="#C9A27A"/>' +
      '<path d="M157 140c-1-14-10-20-14-28 8 2 13 8 14 16 2-10 8-18 18-20-5 9-11 18-18 32Z" fill="#A9C3A5"/>' +
      '<rect x="38" y="128" width="30" height="12" rx="3" fill="#E7D3B5"/><rect x="42" y="120" width="22" height="8" rx="2" fill="#F7F7F2" opacity=".85"/>' +
    '</svg>';
  }

  /** "All done" — a checkmark with confetti, for completed states. */
  function done() {
    return '<div class="art-spot" aria-hidden="true"><svg viewBox="0 0 140 110" width="140" height="110">' +
      '<ellipse cx="70" cy="98" rx="36" ry="6" fill="var(--bg-2)"/>' +
      '<circle cx="70" cy="54" r="36" fill="var(--success-soft)"/><circle cx="70" cy="54" r="24" fill="var(--success)"/>' +
      '<path d="m59 54 8 8 15-16" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<rect x="20" y="26" width="8" height="4" rx="2" fill="var(--warning)" transform="rotate(-30 24 28)"/><rect x="112" y="22" width="8" height="4" rx="2" fill="var(--sage)" transform="rotate(25 116 24)"/>' +
      '<circle cx="118" cy="66" r="3.5" fill="var(--beige)"/><circle cx="22" cy="70" r="3" fill="var(--sage)"/>' + sparkle(104, 90, 5, 'var(--warning)') + sparkle(34, 48, 6, 'var(--sage)') +
    '</svg></div>';
  }

  const currentPeriod = () => { const h = new Date().getHours(); return h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 18 ? 'afternoon' : 'evening'; };

  HRP.art = { spot, home, windowScene, done, currentPeriod };
})(window);
