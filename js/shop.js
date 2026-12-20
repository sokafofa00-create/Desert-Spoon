/* Desert Spoon — shop: icons, tool/bag catalog, audio system (layered dig sounds + master volume), shop UI logic, mute. */
'use strict';

/* ---------------- Icons: inline SVG pictograms (no emojis anywhere) ---------------- */
const ICONS = {
  spoon: '<svg viewBox="0 0 48 48"><path d="M22 22 L20.4 44 a2.4 2.4 0 0 0 4.8 0 L24.4 22 Z" fill="#8fa0b3"/><ellipse cx="23" cy="12" rx="9.6" ry="12" fill="#aeb9c6"/><ellipse cx="23" cy="11.6" rx="7.6" ry="9.8" fill="#40586e"/><ellipse cx="23" cy="10.8" rx="5.4" ry="7" fill="#e8b977"/><path d="M16.8 8.4 a7.6 9.8 0 0 1 3.4-3.6" stroke="#dbe4ee" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>',
  trowel: '<svg viewBox="0 0 48 48"><path d="M13 41 L24 30" stroke="#16a34a" stroke-width="7" stroke-linecap="round"/><path d="M11.6 43.4 L16 39" stroke="#14532d" stroke-width="7" stroke-linecap="round"/><path d="M24 30 L28 27" stroke="#94a3b8" stroke-width="4.4" stroke-linecap="round"/><path d="M26 28 L45 5 L40 26 L29 31 Z" fill="#cbd5e1"/><path d="M29 31 L40 26 M26 28 L45 5" stroke="#7d8aa0" stroke-width="2.2"/><path d="M30 27 L42 11" stroke="#eef2f7" stroke-width="2.6"/><ellipse cx="34.5" cy="20" rx="4.4" ry="2.8" fill="#e8b977" transform="rotate(-42 34.5 20)"/></svg>',
  shovel: '<svg viewBox="0 0 48 48"><path d="M24 36 V21" stroke="#8a5f36" stroke-width="4.6" stroke-linecap="round"/><path d="M19 45 v-5 a5 4.4 0 0 1 10 0 v5 Z" fill="none" stroke="#4d7c0f" stroke-width="4"/><path d="M20.5 23 h7 l-1 6 h-5 Z" fill="#3f6212"/><path d="M13 3 h22 c0 9-2.6 15-6.4 19.4 a5.6 5.6 0 0 1-9.2 0 C15.6 18 13 12 13 3 Z" fill="#a39a8a"/><path d="M17 4.4 h5 c-.2 7-1.4 12-3.6 15.8 L16 18 C15 13.6 16.4 8.6 17 4.4 Z" fill="#d8d0bd" opacity=".65"/><path d="M13 3 h22" stroke="#6b6252" stroke-width="3"/><ellipse cx="24" cy="12" rx="6.4" ry="5" fill="#e8b977"/></svg>',
  rake: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4 h16 M6 4 v5 M10 4 v5 M14 4 v5 M18 4 v5 M12 9 v12"/></svg>',
  spade: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 2 L17 9 L12 15 L7 9 Z" fill="currentColor" stroke="none"/><path d="M12 15 v7"/></svg>',
  scoop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 8 h13 l-2 8 H6 Z" fill="currentColor" stroke="none"/><path d="M16 10 l5-4"/></svg>',
  gold: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><ellipse cx="12" cy="5.5" rx="4.4" ry="5" fill="currentColor" stroke="none"/><path d="M12 10.5 L12 22 M8 18 h8"/></svg>',
  excavator: '<svg viewBox="0 0 48 48"><path d="M15 45 L25 24" stroke="#f7b500" stroke-width="7" stroke-linecap="round"/><path d="M19 38 L27 25" stroke="#23272e" stroke-width="4.6" stroke-linecap="round"/><path d="M24 30 L29 21" stroke="#d7dee8" stroke-width="2.8" stroke-linecap="round"/><circle cx="19" cy="38" r="2.6" fill="#475569"/><circle cx="29" cy="21" r="2.6" fill="#475569"/><path d="M24 8 h20 l-3 16 a10 8 0 0 1-17-6 Z" fill="#f7b500"/><path d="M24 8 h20 l-1 6 H25.4 Z" fill="#ffd34d"/><path d="M27 24 l-1.6 6 M33 25.6 l-.8 6 M39 24.6 l.4 6" stroke="#475569" stroke-width="3.2" stroke-linecap="round"/><ellipse cx="34" cy="14" rx="7" ry="4.2" fill="#e8b977"/></svg>',
  sack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9 3 h6 l1 4 c3 2 4 5 4 8 a8 6 0 0 1-16 0 c0-3 1-6 4-8 Z" fill="currentColor" stroke="none"/></svg>',
  pack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="6" y="5" width="12" height="16" rx="3" fill="currentColor" stroke="none"/><path d="M9 5 V3 h6 v2 M9 12 h6"/></svg>',
  cart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 5 h3 l2 11 h11 l2-8 H7"/><circle cx="9" cy="20" r="1.8" fill="currentColor"/><circle cx="17" cy="20" r="1.8" fill="currentColor"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 8 h14 l-1.5 12 h-11 Z" fill="currentColor" stroke="none"/><path d="M9 8 V6 a3 3 0 0 1 6 0 v2"/></svg>',
  vacuum: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19 h10 l2-7 h-10 Z" fill="currentColor" stroke="none"/><path d="M9 12 L13 4 h6"/><path d="M18 4 v3"/><circle cx="9.5" cy="15.5" r="1.6" fill="#0f172a" stroke="none"/></svg>'
};


/* B8: shop tool art — shaded, multi-colour illustrations of the actual
   3D models (same shapes/colours as buildToolModel in world.js), not
   flat silhouettes. One per catalog tool; bags keep the ICONS set. */
const TOOL_ART = {
  spoon: '<svg viewBox="0 0 48 48"><defs><radialGradient id="ta-sp" cx="38%" cy="28%"><stop offset="0%" stop-color="#ffffff"/><stop offset="55%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#64748b"/></radialGradient><linearGradient id="ta-sp-w" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#9a6234"/><stop offset="100%" stop-color="#4b2c14"/></linearGradient><linearGradient id="ta-sp-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fde68a"/><stop offset="100%" stop-color="#d97706"/></linearGradient></defs><path d="M21 29 L19.4 44.5 a3.2 2.4 0 0 0 6.4 0 L24.6 29 Z" fill="url(#ta-sp-w)"/><ellipse cx="22.6" cy="40.5" rx="3.2" ry="1.2" fill="#d9a441"/><circle cx="22.6" cy="45.2" r="1.8" fill="#f0c060"/><rect x="20.4" y="25.5" width="4.4" height="4.2" rx="1.2" fill="#d9a441"/><path d="M21.4 20 L21.2 26 h2.8 L23.8 20 Z" fill="#94a3b8"/><ellipse cx="22.6" cy="12.5" rx="9.2" ry="11.2" fill="url(#ta-sp)" stroke="#475569" stroke-width=".8"/><ellipse cx="22.6" cy="12" rx="7" ry="9" fill="#94a3b8"/><ellipse cx="22.6" cy="11.2" rx="5.6" ry="7" fill="url(#ta-sp-s)"/><path d="M17.2 8.2 a7 9 0 0 1 4.2-3.8" stroke="#ffffff" stroke-width="1.8" fill="none" stroke-linecap="round"/><circle cx="20.8" cy="9.2" r=".9" fill="#fffbeb" opacity=".85"/></svg>',
  trowel: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-tr-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f8fafc"/><stop offset="55%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#64748b"/></linearGradient><linearGradient id="ta-tr-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#34d399"/><stop offset="55%" stop-color="#059669"/><stop offset="100%" stop-color="#064e3b"/></linearGradient></defs><path d="M8.5 41.5 a3 3 0 0 1 4-4" fill="none" stroke="#854d0e" stroke-width="2.2" stroke-linecap="round"/><path d="M11.5 40.5 L23.5 28.5" stroke="url(#ta-tr-g)" stroke-width="7.2" stroke-linecap="round"/><path d="M13 39 L17.5 34.5" stroke="#064e3b" stroke-width="7.2" stroke-linecap="round"/><path d="M23.5 28.5 L27.5 24.5" stroke="#94a3b8" stroke-width="4.8" stroke-linecap="round"/><path d="M22.5 29.5 L25.2 26.8" stroke="#e2e8f0" stroke-width="5.2" stroke-linecap="round"/><path d="M26 26 L44.5 5 L38.5 24.5 L29 29.5 Z" fill="url(#ta-tr-b)" stroke="#64748b" stroke-width=".9" stroke-linejoin="round"/><path d="M26.8 25.4 L43.6 6.4 L33.5 20.5 Z" fill="#ffffff" opacity=".72"/><path d="M29.5 25 L39 13" stroke="#475569" stroke-width="1.3" stroke-linecap="round"/><path d="M31.5 19.5 L33.5 21.5 M34 16.8 L36 18.8 M36.5 14.1 L38.5 16.1" stroke="#475569" stroke-width="1" stroke-linecap="round"/><ellipse cx="34.2" cy="18.6" rx="4.6" ry="2.8" fill="#e8b977" transform="rotate(-40 34.2 18.6)"/><circle cx="33" cy="17.8" r=".9" fill="#fef3c7"/></svg>',
  shovel: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-sh-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e2e8f0"/><stop offset="55%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#475569"/></linearGradient><linearGradient id="ta-sh-w" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#a16207"/><stop offset="100%" stop-color="#5c3a1a"/></linearGradient></defs><path d="M18 44.5 v-4.5 a6 5 0 0 1 12 0 v4.5 Z" fill="none" stroke="#64748b" stroke-width="3.6" stroke-linejoin="round"/><path d="M20 44.5 h8" stroke="url(#ta-sh-w)" stroke-width="4.2" stroke-linecap="round"/><path d="M24 35.5 V20" stroke="url(#ta-sh-w)" stroke-width="4.8" stroke-linecap="round"/><rect x="21.5" y="29" width="5" height="2.4" rx="1" fill="#d9a441"/><path d="M21 20 h6 l-1 6 h-4 Z" fill="#64748b"/><circle cx="24" cy="22.8" r="1.3" fill="#facc15"/><path d="M13.5 4 h21 l-2.2 14.5 a8.4 6 0 0 1-16.6 0 Z" fill="url(#ta-sh-b)" stroke="#475569" stroke-width=".9"/><path d="M16 5.4 h6 l-1.5 13 h-4 Z" fill="#ffffff" opacity=".45"/><path d="M13.5 4 h8 M26.5 4 h8" stroke="#334155" stroke-width="2.8" stroke-linecap="round"/><path d="M15.4 18.2 a9 6 0 0 0 17.2 0" fill="none" stroke="#f8fafc" stroke-width="1.8" stroke-linecap="round"/><ellipse cx="24" cy="11.2" rx="6.8" ry="4.8" fill="#e8b977"/><ellipse cx="23" cy="10.2" rx="3.2" ry="1.8" fill="#fde68a" opacity=".7"/></svg>',
  wideScoop: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-ws" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fdba74"/><stop offset="50%" stop-color="#f97316"/><stop offset="100%" stop-color="#9a3412"/></linearGradient><linearGradient id="ta-ws-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fde68a"/><stop offset="100%" stop-color="#d97706"/></linearGradient></defs><path d="M24 44.5 V32" stroke="#1f2937" stroke-width="5.2" stroke-linecap="round"/><path d="M24 44.5 V36" stroke="#374151" stroke-width="7.2" stroke-linecap="round"/><path d="M20.5 39 h7 M20.5 41.8 h7" stroke="#111827" stroke-width="1.5" stroke-linecap="round"/><circle cx="24" cy="45" r="2.2" fill="#e2e8f0"/><rect x="20.2" y="30" width="7.6" height="3.2" rx="1.2" fill="#94a3b8"/><path d="M5.5 11 h37 l-3.8 18.5 a6 5 0 0 1-6 4.5 H15.3 a6 5 0 0 1-6-4.5 Z" fill="url(#ta-ws)" stroke="#7c2d12" stroke-width=".9"/><path d="M8.5 12 h31 l-2.2 7 H10.7 Z" fill="#9a3412"/><path d="M13 13 v16 M24 13 v17 M35 13 v16" stroke="#cbd5e1" stroke-width="1.4" opacity=".7" stroke-linecap="round"/><ellipse cx="24" cy="17.5" rx="12" ry="4.4" fill="url(#ta-ws-s)"/><path d="M5.5 11 h37" stroke="#f8fafc" stroke-width="3" stroke-linecap="round"/><path d="M10.5 33.4 h27" stroke="#e2e8f0" stroke-width="2.6" stroke-linecap="round"/><circle cx="17" cy="27" r="1.2" fill="#e2e8f0"/><circle cx="31" cy="27" r="1.2" fill="#e2e8f0"/></svg>',
  deepSpade: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-ds" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#93c5fd"/><stop offset="50%" stop-color="#2563eb"/><stop offset="100%" stop-color="#1e3a8a"/></linearGradient></defs><path d="M16.5 44.5 h15" stroke="#1e40af" stroke-width="4.4" stroke-linecap="round"/><path d="M17.5 44.5 h3.5 M27 44.5 h3.5" stroke="#cbd5e1" stroke-width="4.4" stroke-linecap="round"/><path d="M24 44.5 V22" stroke="#1e293b" stroke-width="4.4" stroke-linecap="round"/><path d="M24 42 V34" stroke="#2563eb" stroke-width="6.4" stroke-linecap="round"/><path d="M21.8 25.5 h4.4 M21.8 29.5 h4.4" stroke="#e2e8f0" stroke-width="1.4"/><path d="M16.5 22.5 h15" stroke="#e2e8f0" stroke-width="3.2" stroke-linecap="round"/><path d="M17.5 3 h13 v16.5 L24 31 L17.5 19.5 Z" fill="url(#ta-ds)" stroke="#1e3a8a" stroke-width=".9"/><path d="M19.5 4.2 h3.6 v15.2 l-3.6 4.8 Z" fill="#dbeafe" opacity=".6"/><path d="M24 4 v22" stroke="#93c5fd" stroke-width="1.8" stroke-linecap="round"/><path d="M22 9 h4 M22 13 h4 M22 17 h4" stroke="#f8fafc" stroke-width="1.2" stroke-linecap="round"/><path d="M19 25.5 L24 31 L29 25.5" fill="none" stroke="#f8fafc" stroke-width="2" stroke-linecap="round"/><ellipse cx="24" cy="12.5" rx="4.2" ry="6.2" fill="#e8b977"/></svg>',
  expedition: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-ex" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#94a3b8"/><stop offset="50%" stop-color="#4b5563"/><stop offset="100%" stop-color="#1f2937"/></linearGradient><linearGradient id="ta-ex-r" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f87171"/><stop offset="100%" stop-color="#991b1b"/></linearGradient></defs><path d="M17.5 44.5 v-4.5 a6.5 5 0 0 1 13 0 v4.5 Z" fill="none" stroke="url(#ta-ex-r)" stroke-width="3.8" stroke-linejoin="round"/><path d="M19.5 44.5 h9" stroke="#1f2937" stroke-width="4.4" stroke-linecap="round"/><path d="M24 35.5 V20" stroke="#b48a5a" stroke-width="4.8" stroke-linecap="round"/><path d="M24 34 V26" stroke="#5b3a22" stroke-width="6.2" stroke-linecap="round"/><path d="M21 32 l6-2 M21 29 l6-2" stroke="#e5d3b3" stroke-width="1.1"/><rect x="21.6" y="21" width="4.8" height="3.2" rx=".8" fill="#d9a441"/><path d="M11.5 4 h25 v17.5 a3 3 0 0 1-3 3 H14.5 a3 3 0 0 1-3-3 Z" fill="url(#ta-ex)" stroke="#111827" stroke-width=".9"/><path d="M11.5 4 h25" stroke="#f8fafc" stroke-width="3" stroke-linecap="round"/><path d="M14.5 11 h19 M14.5 17.5 h19" stroke="#1f2937" stroke-width="2.4" stroke-linecap="round"/><rect x="21.5" y="18.5" width="5" height="6" rx="1" fill="#374151"/><circle cx="14.5" cy="21" r="1.2" fill="#e2e8f0"/><circle cx="33.5" cy="21" r="1.2" fill="#e2e8f0"/><circle cx="24" cy="21" r="1.2" fill="#facc15"/><ellipse cx="24" cy="13.5" rx="7.2" ry="4.6" fill="#e8b977"/></svg>',
  goldenSpoon: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-dd" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#5eead4"/><stop offset="55%" stop-color="#14b8a6"/><stop offset="100%" stop-color="#0f766e"/></linearGradient><linearGradient id="ta-dd-sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffe3a8"/><stop offset="100%" stop-color="#d99236"/></linearGradient></defs><path d="M12 45 L18 34" stroke="#0f766e" stroke-width="8.5" stroke-linecap="round"/><path d="M10.6 45.5 L14.6 39" stroke="#134e4a" stroke-width="8.5" stroke-linecap="round"/><path d="M19.6 33.6 L21.4 28.6" stroke="#f97316" stroke-width="2.8" stroke-linecap="round"/><g transform="rotate(-42 24 23)"><rect x="13" y="13.5" width="25" height="18.5" rx="9" fill="url(#ta-dd)"/><rect x="13" y="13.5" width="8" height="18.5" rx="4" fill="#0f766e" opacity=".55"/><rect x="23.2" y="16.8" width="11.6" height="12" rx="2.8" fill="#0b1220" stroke="#f97316" stroke-width="1.6"/><rect x="24.5" y="22.2" width="9" height="5.6" rx="1.1" fill="url(#ta-dd-sand)"/><rect x="24.5" y="18.2" width="2" height="9.3" rx="1" fill="#ffffff" opacity=".4"/><circle cx="17.6" cy="17.6" r="1.7" fill="#7dd3fc"/></g><path d="M35 15.5 L45.5 6.5" stroke="#f97316" stroke-width="10" stroke-linecap="round"/><path d="M36.6 12.8 L43.6 6.6" stroke="#fdba74" stroke-width="3.2" stroke-linecap="round"/><path d="M45 7.8 L47 4.4" stroke="#7f1d1d" stroke-width="4" stroke-linecap="round"/></svg>',
  excavator: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-cc" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fca5a5"/><stop offset="45%" stop-color="#dc2626"/><stop offset="100%" stop-color="#7f1d1d"/></linearGradient><linearGradient id="ta-cc-sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffe3a8"/><stop offset="100%" stop-color="#d99236"/></linearGradient><linearGradient id="ta-cc-hose" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f8fafc"/><stop offset="50%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#475569"/></linearGradient></defs><path d="M9 45 L15.5 36" stroke="#991b1b" stroke-width="6.5" stroke-linecap="round"/><path d="M7.4 45.6 L11 40" stroke="#450a0a" stroke-width="6.5" stroke-linecap="round"/><g transform="rotate(-36 23 25)"><rect x="11" y="13" width="25" height="24" rx="7.5" fill="url(#ta-cc)"/><rect x="11" y="13" width="25" height="5" rx="2.5" fill="#7f1d1d"/><rect x="11" y="32" width="25" height="5" rx="2.5" fill="#7f1d1d"/><rect x="17" y="19.6" width="12.4" height="11.6" rx="2.4" fill="#0b1220" stroke="#fca5a5" stroke-width="1.3"/><rect x="18.4" y="24.4" width="9.6" height="5.5" rx="1.1" fill="url(#ta-cc-sand)"/><rect x="18.4" y="20.8" width="2" height="9.2" rx="1" fill="#ffffff" opacity=".4"/></g><path d="M20 12.5 C24 5.5 32 6.5 32.6 12.6" fill="none" stroke="#1f2937" stroke-width="3.4" stroke-linecap="round"/><path d="M33 15 C39 12 42 17 40 23 C38.6 27.6 38 30.6 38.6 33.4" fill="none" stroke="url(#ta-cc-hose)" stroke-width="6" stroke-linecap="round"/><path d="M33 15 C39 12 42 17 40 23 C38.6 27.6 38 30.6 38.6 33.4" fill="none" stroke="#f8fafc" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="1.6 3" opacity=".8"/><path d="M34.4 32 L42 33.6 L45.6 41 L38 39.4 Z" fill="#23272e"/><path d="M42 38.6 L45.2 40.4" stroke="#e2e8f0" stroke-width="2.6" stroke-linecap="round"/><circle cx="17.6" cy="39.4" r="4.6" fill="#1f2937"/><circle cx="17.6" cy="39.4" r="1.9" fill="#94a3b8"/></svg>',
  yardScraper: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-dc" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fef08a"/><stop offset="50%" stop-color="#facc15"/><stop offset="100%" stop-color="#a16207"/></linearGradient><linearGradient id="ta-dc-sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffe3a8"/><stop offset="100%" stop-color="#d99236"/></linearGradient></defs><path d="M10 45 L17 36" stroke="#1f2937" stroke-width="7.5" stroke-linecap="round"/><path d="M8.4 45.6 L12.6 39.6" stroke="#0f172a" stroke-width="7.5" stroke-linecap="round"/><g transform="rotate(-32 23 26)"><rect x="11" y="14.5" width="25" height="22.5" rx="9.5" fill="url(#ta-dc)"/><rect x="11" y="14.5" width="25" height="4.6" rx="2.3" fill="#1f2937"/><rect x="11" y="32.4" width="25" height="4.6" rx="2.3" fill="#1f2937"/><rect x="18.6" y="21" width="11.6" height="10.8" rx="2.4" fill="#0b1220" stroke="#fde68a" stroke-width="1.3"/><rect x="19.9" y="25.3" width="9" height="5.2" rx="1.1" fill="url(#ta-dc-sand)"/><rect x="19.9" y="22.1" width="1.9" height="8.4" rx=".9" fill="#ffffff" opacity=".4"/></g><path d="M33 16 C40 13 43 18 40.6 24 C39 28 38.4 31 38.8 33.6" fill="none" stroke="#1f2937" stroke-width="5.4" stroke-linecap="round"/><path d="M33 16 C40 13 43 18 40.6 24 C39 28 38.4 31 38.8 33.6" fill="none" stroke="#94a3b8" stroke-width="1.3" stroke-linecap="round" stroke-dasharray="1.4 2.6" opacity=".85"/><path d="M33.4 32.8 L43 34.8 L42 40.4 L34.6 38.6 Z" fill="#1f2937"/><path d="M33.8 33.2 L42.6 35 L42.2 36.8 L34.3 35 Z" fill="#facc15"/><path d="M34.8 38.4 L42 40.2" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/><circle cx="15.6" cy="39" r="4.5" fill="#1f2937"/><circle cx="15.6" cy="39" r="1.8" fill="#f97316"/><circle cx="28.8" cy="42.2" r="3.6" fill="#1f2937"/><circle cx="28.8" cy="42.2" r="1.4" fill="#f97316"/></svg>',
  channelCutter: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-wv" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c4b5fd"/><stop offset="50%" stop-color="#8b5cf6"/><stop offset="100%" stop-color="#4c1d95"/></linearGradient><linearGradient id="ta-wv-sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffe3a8"/><stop offset="100%" stop-color="#d99236"/></linearGradient></defs><path d="M10 45 L17 35" stroke="#1f2937" stroke-width="7.5" stroke-linecap="round"/><path d="M8.5 45.5 L12.4 39.4" stroke="#4c1d95" stroke-width="7.5" stroke-linecap="round"/><g transform="rotate(-36 21 25)"><rect x="10" y="14.5" width="23" height="20.5" rx="8" fill="url(#ta-wv)"/><rect x="19.4" y="18" width="11" height="12.4" rx="2.4" fill="#0b1220" stroke="#fbbf24" stroke-width="1.4"/><rect x="20.7" y="23.4" width="8.4" height="5.6" rx="1.1" fill="url(#ta-wv-sand)"/><rect x="20.7" y="19.3" width="1.9" height="9.5" rx=".9" fill="#ffffff" opacity=".4"/></g><path d="M28 22 C31 14 39 10 45 13 C47 16 45 20 40 22 C44 24 45 29 42 32 C36 35 30 31 27 26 Z" fill="url(#ta-wv)" stroke="#4c1d95" stroke-width="1.2"/><ellipse cx="36.4" cy="16.4" rx="2.9" ry="1.8" fill="#fde047" transform="rotate(-24 36.4 16.4)"/><circle cx="36.9" cy="16.3" r=".9" fill="#4c1d95"/><ellipse cx="40.6" cy="22.4" rx="2.4" ry="1.6" fill="#fde047" transform="rotate(14 40.6 22.4)"/><circle cx="41" cy="22.4" r=".8" fill="#4c1d95"/><path d="M38 28 L46 25 L45.4 32 L39 34 Z" fill="#23272e"/><path d="M39.6 32.6 L44.8 30.6" stroke="#e2e8f0" stroke-width="2.4" stroke-linecap="round"/><path d="M44.6 25.4 L46.4 29.4 L42.8 28.6 Z" fill="#f1f5f9"/><path d="M39.4 34 L40 39 L37.6 35.6 Z" fill="#f1f5f9"/></svg>',
  sluiceRake: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-ss" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ddd6fe"/><stop offset="50%" stop-color="#7c3aed"/><stop offset="100%" stop-color="#312e81"/></linearGradient><linearGradient id="ta-ss-sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffe3a8"/><stop offset="100%" stop-color="#d99236"/></linearGradient></defs><path d="M9 45 L16 36" stroke="#1f2937" stroke-width="7" stroke-linecap="round"/><path d="M7.5 45.5 L11.2 40.2" stroke="#312e81" stroke-width="7" stroke-linecap="round"/><g transform="rotate(-30 21 26)"><rect x="9" y="15" width="11.5" height="22.5" rx="5.4" fill="url(#ta-ss)" stroke="#312e81" stroke-width="1.3"/><rect x="21.5" y="15" width="11.5" height="22.5" rx="5.4" fill="url(#ta-ss)" stroke="#312e81" stroke-width="1.3"/><rect x="13.2" y="19" width="3" height="14.6" rx="1.5" fill="#0b1220"/><rect x="25.7" y="19" width="3" height="14.6" rx="1.5" fill="#0b1220"/><rect x="13.2" y="27.2" width="3" height="6.4" rx="1.5" fill="url(#ta-ss-sand)"/><rect x="25.7" y="25.6" width="3" height="8" rx="1.5" fill="url(#ta-ss-sand)"/><rect x="11" y="13.6" width="20" height="4.2" rx="2.1" fill="#4c1d95"/><rect x="11" y="34.7" width="20" height="4.2" rx="2.1" fill="#4c1d95"/></g><path d="M27 15.4 C35 12.6 38 17 38 21.4" fill="none" stroke="#1f2937" stroke-width="4.8" stroke-linecap="round"/><path d="M29.4 21.6 C34 20 37 24 39.4 27.6" fill="none" stroke="#1f2937" stroke-width="4.8" stroke-linecap="round"/><path d="M27 15.4 C35 12.6 38 17 38 21.4" fill="none" stroke="#a78bfa" stroke-width="1.2" stroke-dasharray="1.4 2.6" opacity=".85"/><path d="M37 20 L44.6 31.4" stroke="#cbd5e1" stroke-width="8" stroke-linecap="round"/><path d="M38.4 22 L44 30.8" stroke="#64748b" stroke-width="2" stroke-linecap="round" stroke-dasharray="1.8 2.2"/><path d="M41.6 27.4 L47 24.6 L47.8 38 L42.6 39.6 Z" fill="#23272e"/><path d="M43 38.2 L47.3 37.2" stroke="#e2e8f0" stroke-width="2.6" stroke-linecap="round"/><path d="M22 5 L18.4 11.6 L22.2 11.6 L19.6 18 L26 10.4 L22 10.4 L25 5 Z" fill="#67e8f9" stroke="#cffafe" stroke-width=".7"/></svg>',
  crustBreaker: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-sr" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fdba74"/><stop offset="50%" stop-color="#f97316"/><stop offset="100%" stop-color="#9a3412"/></linearGradient><linearGradient id="ta-sr-sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffe3a8"/><stop offset="100%" stop-color="#d99236"/></linearGradient></defs><path d="M10 45 L16.5 36" stroke="#1f2937" stroke-width="7.5" stroke-linecap="round"/><path d="M8.4 45.6 L12.4 39.6" stroke="#9a3412" stroke-width="7.5" stroke-linecap="round"/><g transform="rotate(-34 22 26)"><rect x="10" y="15" width="24" height="22" rx="6.5" fill="url(#ta-sr)"/><rect x="10" y="15" width="24" height="4.6" rx="2.3" fill="#7c2d12"/><rect x="10" y="32.4" width="24" height="4.6" rx="2.3" fill="#7c2d12"/><rect x="16.6" y="21" width="11.6" height="10.4" rx="2.2" fill="#0b1220" stroke="#fed7aa" stroke-width="1.3"/><rect x="17.9" y="25.4" width="9" height="5" rx="1.1" fill="url(#ta-sr-sand)"/><rect x="17.9" y="22" width="1.9" height="8.2" rx=".9" fill="#ffffff" opacity=".4"/></g><circle cx="34.4" cy="24.6" r="4.6" fill="#94a3b8" stroke="#334155" stroke-width="2.8" stroke-dasharray="2.3 2.1"/><circle cx="34.4" cy="24.6" r="1.5" fill="#1f2937"/><circle cx="31.4" cy="31.6" r="3.2" fill="#cbd5e1" stroke="#334155" stroke-width="2.2" stroke-dasharray="1.8 1.7"/><circle cx="31.4" cy="31.6" r="1" fill="#1f2937"/><path d="M28.6 14.6 L40.6 8.4 L45 15.8 L37 20.4 Z" fill="#27272a"/><ellipse cx="36.6" cy="14.6" rx="3.6" ry="2" fill="#fb923c" opacity=".9" transform="rotate(-28 36.6 14.6)"/><path d="M31.4 12.4 L34.6 9.6 L35.6 12.8 Z" fill="#f8fafc"/><path d="M37 9.2 L40.6 7.4 L41.4 11.2 Z" fill="#f8fafc"/><path d="M43 13.8 L46.6 15.2 L43.4 19.6 Z" fill="#f8fafc"/><path d="M36.6 19 L39.6 21.4 L36.2 22.6 Z" fill="#f8fafc"/></svg>',
  beltScoop: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-bm" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#bae6fd"/><stop offset="50%" stop-color="#0ea5e9"/><stop offset="100%" stop-color="#075985"/></linearGradient><linearGradient id="ta-bm-sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffe3a8"/><stop offset="100%" stop-color="#d99236"/></linearGradient></defs><path d="M9 45 L15.6 36.6" stroke="#1f2937" stroke-width="7" stroke-linecap="round"/><path d="M7.5 45.5 L11.2 40.2" stroke="#075985" stroke-width="7" stroke-linecap="round"/><g transform="rotate(-30 21 26)"><rect x="8" y="16" width="10.6" height="22" rx="5.2" fill="url(#ta-bm)" stroke="#0c4a6e" stroke-width="1.3"/><rect x="25" y="16" width="10.6" height="22" rx="5.2" fill="url(#ta-bm)" stroke="#0c4a6e" stroke-width="1.3"/><rect x="12" y="20" width="2.8" height="14" rx="1.4" fill="#0b1220"/><rect x="29" y="20" width="2.8" height="14" rx="1.4" fill="#0b1220"/><rect x="12" y="28" width="2.8" height="6" rx="1.4" fill="url(#ta-bm-sand)"/><rect x="29" y="26" width="2.8" height="8" rx="1.4" fill="url(#ta-bm-sand)"/><rect x="11" y="14.6" width="20" height="4.4" rx="2.2" fill="#0369a1"/><rect x="11" y="35" width="20" height="4.4" rx="2.2" fill="#0369a1"/><ellipse cx="22.2" cy="27" rx="3.4" ry="9" fill="#67e8f9" opacity=".9"/><ellipse cx="22.2" cy="27" rx="1.6" ry="7" fill="#e0f2fe"/></g><path d="M32.4 17.6 C37 18 40 20 40.6 23.6" fill="none" stroke="#38bdf8" stroke-width="5.6" stroke-linecap="round"/><path d="M40 21 L46.6 15 L46 27.4 L39.6 30 Z" fill="#0ea5e9"/><ellipse cx="42.8" cy="21.6" rx="3" ry="2.2" fill="#0c4a6e" transform="rotate(-30 42.8 21.6)"/><path d="M39.6 13.6 C43.4 14.2 46 16.8 46.4 20" fill="none" stroke="#e0f2fe" stroke-width="1.8" stroke-linecap="round" opacity=".9"/><path d="M42 29 C44.2 28.2 46 26.2 46.4 23.6" fill="none" stroke="#7dd3fc" stroke-width="1.8" stroke-linecap="round" opacity=".9"/></svg>',
  shardHook: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-gp" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f0f9ff"/><stop offset="45%" stop-color="#7dd3fc"/><stop offset="100%" stop-color="#0369a1"/></linearGradient><linearGradient id="ta-gp-sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffe3a8"/><stop offset="100%" stop-color="#d99236"/></linearGradient><radialGradient id="ta-gp-glow" cx="50%" cy="50%"><stop offset="0%" stop-color="#ffffff"/><stop offset="45%" stop-color="#7dd3fc"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/></radialGradient></defs><path d="M11 45 L18 35" stroke="#cbd5e1" stroke-width="7.5" stroke-linecap="round"/><path d="M9.5 45.5 L13.4 39.5" stroke="#38bdf8" stroke-width="7.5" stroke-linecap="round"/><ellipse cx="29" cy="16" rx="17" ry="6.4" fill="none" stroke="#7dd3fc" stroke-width="1.9" opacity=".85" transform="rotate(-24 29 16)"/><path d="M14 20 L17 16.4 L19.4 19.8 L16.6 23.2 Z" fill="#e0f2fe"/><path d="M40 10.4 L43.2 8.4 L44.4 12.2 L41.4 13.8 Z" fill="#bae6fd"/><g transform="rotate(-40 24 26)"><path d="M14 17 L24 12.6 L34 17 L32 30 L24 37 L16 30 Z" fill="url(#ta-gp)" stroke="#e0f2fe" stroke-width="1.3"/><path d="M24 12.6 L24 37 M14 17 L24 21.4 L34 17 M24 21.4 L16 30 M24 21.4 L32 30" fill="none" stroke="#f0f9ff" stroke-width="1.1" opacity=".8"/><rect x="16.8" y="23.4" width="7.6" height="9.2" rx="1.6" fill="#0b1220" opacity=".8"/><rect x="18" y="27.2" width="5.2" height="4.4" rx=".9" fill="url(#ta-gp-sand)"/><circle cx="24" cy="20.4" r="3.4" fill="url(#ta-gp-glow)"/><circle cx="24" cy="20.4" r="1.3" fill="#ffffff"/></g><path d="M35.6 11.4 L46.4 5.4 L43.4 15.6 L37.6 14.6 Z" fill="#bae6fd" stroke="#f0f9ff" stroke-width="1"/><path d="M41 10 L45 7.6" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/></svg>',
  kilnScoop: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ta-pm" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fff3b0"/><stop offset="45%" stop-color="#fbbf24"/><stop offset="100%" stop-color="#92400e"/></linearGradient><radialGradient id="ta-pm-sun" cx="42%" cy="38%"><stop offset="0%" stop-color="#ffffff"/><stop offset="40%" stop-color="#ffe066"/><stop offset="100%" stop-color="#f97316"/></radialGradient></defs><path d="M22 24 C14 21 8 15 5.6 7.6 C10 12 14 13.4 17.6 14.2 C14.6 11.4 13 8.4 12.6 5.4 C17 10.4 21 15.4 24.6 20 Z" fill="url(#ta-pm)"/><path d="M26 24 C34 21 40 15 42.4 7.6 C38 12 34 13.4 30.4 14.2 C33.4 11.4 35 8.4 35.4 5.4 C31 10.4 27 15.4 23.4 20 Z" fill="url(#ta-pm)"/><path d="M12 45 L18 35.6" stroke="#1f2937" stroke-width="7.5" stroke-linecap="round"/><path d="M10.5 45.5 L14.6 39.4" stroke="#b45309" stroke-width="7.5" stroke-linecap="round"/><g transform="rotate(-32 23 27)"><rect x="12" y="15" width="22" height="23" rx="6.5" fill="#1c1917"/><rect x="12" y="15" width="22" height="4.4" rx="2.2" fill="url(#ta-pm)"/><rect x="12" y="33.6" width="22" height="4.4" rx="2.2" fill="url(#ta-pm)"/><rect x="18.4" y="20.6" width="11" height="10.6" rx="2.2" fill="#0b1220" stroke="#fbbf24" stroke-width="1.5"/><rect x="19.7" y="25" width="8.4" height="5" rx="1" fill="url(#ta-pm)"/><rect x="19.7" y="21.6" width="1.8" height="8.2" rx=".9" fill="#ffffff" opacity=".45"/></g><circle cx="34.4" cy="20.6" r="7.4" fill="url(#ta-pm-sun)"/><ellipse cx="34.4" cy="20.6" rx="10.4" ry="3.6" fill="none" stroke="#fde047" stroke-width="1.8" transform="rotate(-24 34.4 20.6)"/><ellipse cx="34.4" cy="20.6" rx="3.4" ry="9.6" fill="none" stroke="#fde047" stroke-width="1.8" transform="rotate(-24 34.4 20.6)"/><path d="M36 27.6 L45.6 34.4 L43.4 39.6 L35.4 33.6 Z" fill="url(#ta-pm)"/><path d="M38 31.4 L42.8 34.8 L41.8 37.2 L37 33.8 Z" fill="#1c1917"/><circle cx="43" cy="33.4" r="2.2" fill="#fde047"/><circle cx="40" cy="38.6" r="1.7" fill="#fbbf24"/></svg>'
};

/* Detailed, distinct multi-layer inline SVGs for every bag/cart in BAGS. */
const BAG_ART = {
  spoonful: '<svg viewBox="0 0 48 48"><defs><radialGradient id="ba-sf" cx="38%" cy="32%"><stop offset="0%" stop-color="#fffbeb"/><stop offset="55%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#64748b"/></radialGradient><linearGradient id="ba-sf-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fde68a"/><stop offset="100%" stop-color="#d97706"/></linearGradient></defs><path d="M8 38 L22 25" stroke="#92400e" stroke-width="5.5" stroke-linecap="round"/><path d="M21 26 L26 21" stroke="#d9a441" stroke-width="4.2" stroke-linecap="round"/><ellipse cx="32" cy="16" rx="10.5" ry="8.2" transform="rotate(-35 32 16)" fill="url(#ba-sf)" stroke="#475569" stroke-width=".9"/><path d="M24 19 C26 10 35 7 40 12 C37 18 30 22 24 19 Z" fill="url(#ba-sf-s)"/><path d="M27 14 a6 4 0 0 1 7-3" stroke="#fffbeb" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="38" cy="8" r="1.4" fill="#fde047"/><circle cx="42" cy="12" r="1" fill="#fde047"/></svg>',
  smallBag: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-sb" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e7cba0"/><stop offset="60%" stop-color="#c69c6d"/><stop offset="100%" stop-color="#8b5e34"/></linearGradient></defs><path d="M16 14 L14 8 h20 l-2 6 Z" fill="#b08454" stroke="#6b4423" stroke-width="1"/><path d="M14 14 h20 c3 5 4 12 3 22 a4 4 0 0 1-4 4 H15 a4 4 0 0 1-4-4 c-1-10 0-17 3-22 Z" fill="url(#ba-sb)" stroke="#6b4423" stroke-width="1.1"/><path d="M13 15 h22" stroke="#78350f" stroke-width="2.6" stroke-linecap="round"/><path d="M22 15 l-3 6 M26 15 l3 6" stroke="#fde68a" stroke-width="1.6" stroke-linecap="round"/><rect x="19" y="24" width="10" height="7" rx="1.5" fill="#78350f" opacity=".8"/><path d="M15 36 h18" stroke="#6b4423" stroke-width="1.2" stroke-dasharray="2 2"/></svg>',
  medBag: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-mb" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#84a98c"/><stop offset="60%" stop-color="#52796f"/><stop offset="100%" stop-color="#2f3e46"/></linearGradient></defs><path d="M14 13 C14 6 34 6 34 13" fill="none" stroke="#78350f" stroke-width="3.2" stroke-linecap="round"/><rect x="8" y="14" width="32" height="26" rx="4.5" fill="url(#ba-mb)" stroke="#1b262c" stroke-width="1.1"/><path d="M8 17 a4 4 0 0 1 4-4 h24 a4 4 0 0 1 4 4 v8 l-16 4 l-16-4 Z" fill="#354f52" stroke="#1b262c" stroke-width="1"/><rect x="14" y="16" width="3.5" height="16" rx="1" fill="#92400e"/><rect x="30.5" y="16" width="3.5" height="16" rx="1" fill="#92400e"/><rect x="13.5" y="25" width="4.5" height="3.5" rx=".8" fill="#fbbf24"/><rect x="30" y="25" width="4.5" height="3.5" rx=".8" fill="#fbbf24"/><rect x="20" y="30" width="8" height="6" rx="1.5" fill="#52796f" stroke="#1b262c" stroke-width=".9"/></svg>',
  largeSack: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-ls" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e6ccb2"/><stop offset="55%" stop-color="#b08968"/><stop offset="100%" stop-color="#7f5539"/></linearGradient></defs><path d="M18 6 l3 6 h6 l3-6 l-3 2 l-3-3 l-3 3 Z" fill="#ddb892" stroke="#6b4423" stroke-width="1"/><path d="M17 13 h14 c6 4 9 11 8 21 c-1 6-6 9-15 9 s-14-3-15-9 c-1-10 2-17 8-21 Z" fill="url(#ba-ls)" stroke="#582f0e" stroke-width="1.1"/><path d="M16 13 h16" stroke="#92400e" stroke-width="3.2" stroke-linecap="round"/><path d="M24 14 v27" stroke="#582f0e" stroke-width="1.2" stroke-dasharray="2.5 2.5" opacity=".7"/><path d="M15 26 c4-2 8-1 12 1" stroke="#f5ebe0" stroke-width="1.6" fill="none" opacity=".5" stroke-linecap="round"/><ellipse cx="36" cy="41" rx="7" ry="2.6" fill="#e8b977"/></svg>',
  expeditionPack: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-ep" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fb923c"/><stop offset="55%" stop-color="#c2410c"/><stop offset="100%" stop-color="#7c2d12"/></linearGradient></defs><rect x="14" y="6" width="20" height="7" rx="3.5" fill="#475569" stroke="#1e293b" stroke-width="1"/><path d="M11 14 a4 4 0 0 1 4-4 h18 a4 4 0 0 1 4 4 v24 a5 5 0 0 1-5 5 H16 a5 5 0 0 1-5-5 Z" fill="url(#ba-ep)" stroke="#431407" stroke-width="1.1"/><rect x="15" y="13" width="18" height="10" rx="3" fill="#9a3412"/><rect x="17" y="10" width="3" height="18" rx="1" fill="#1e293b"/><rect x="28" y="10" width="3" height="18" rx="1" fill="#1e293b"/><rect x="16.5" y="21" width="4" height="3" rx=".7" fill="#fbbf24"/><rect x="27.5" y="21" width="4" height="3" rx=".7" fill="#fbbf24"/><rect x="15" y="28" width="18" height="10" rx="2.5" fill="#ea580c" stroke="#431407" stroke-width=".9"/><rect x="21" y="30" width="6" height="2.2" rx="1" fill="#fde68a"/></svg>',
  camelBag: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-cb" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f59e0b"/><stop offset="55%" stop-color="#b45309"/><stop offset="100%" stop-color="#78350f"/></linearGradient></defs><path d="M15 16 c4-6 14-6 18 0" fill="none" stroke="#7c2d12" stroke-width="4.5" stroke-linecap="round"/><rect x="5" y="15" width="16" height="24" rx="4.5" fill="url(#ba-cb)" stroke="#451a03" stroke-width="1.1"/><rect x="27" y="15" width="16" height="24" rx="4.5" fill="url(#ba-cb)" stroke="#451a03" stroke-width="1.1"/><path d="M5 24 h16 M27 24 h16" stroke="#dc2626" stroke-width="3"/><path d="M5 28 h16 M27 28 h16" stroke="#fef3c7" stroke-width="1.5" stroke-dasharray="2 2"/><rect x="11" y="18" width="4" height="4" rx=".8" fill="#fbbf24"/><rect x="33" y="18" width="4" height="4" rx=".8" fill="#fbbf24"/><path d="M18 20 h12" stroke="#451a03" stroke-width="2.5"/></svg>',
  vaultCart: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-vc" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#cbd5e1"/><stop offset="55%" stop-color="#64748b"/><stop offset="100%" stop-color="#334155"/></linearGradient></defs><path d="M8 17 c5-7 23-7 28 0 Z" fill="#e8b977"/><path d="M13 14 c5-4 13-4 18 0" stroke="#fde68a" stroke-width="1.6" fill="none"/><path d="M6 17 h31 l-3 16 H9 Z" fill="url(#ba-vc)" stroke="#1e293b" stroke-width="1.1"/><path d="M12 17 v16 M22 17 v16 M31 17 v16" stroke="#334155" stroke-width="1.6"/><path d="M37 17 l6-5" stroke="#94a3b8" stroke-width="3.2" stroke-linecap="round"/><circle cx="13" cy="38" r="5" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/><circle cx="13" cy="38" r="1.8" fill="#fbbf24"/><circle cx="30" cy="38" r="5" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/><circle cx="30" cy="38" r="1.8" fill="#fbbf24"/></svg>',
  barrow: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-bw" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fde047"/><stop offset="60%" stop-color="#eab308"/><stop offset="100%" stop-color="#a16207"/></linearGradient></defs><path d="M10 18 c6-7 20-7 26 0 Z" fill="#e8b977"/><path d="M7 18 h32 l-6 14 H14 Z" fill="url(#ba-bw)" stroke="#713f12" stroke-width="1.1"/><path d="M36 22 l8-4 M14 32 l-4 8 h6" stroke="#334155" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="14" cy="38" r="5.5" fill="#1e293b" stroke="#94a3b8" stroke-width="1.4"/><circle cx="14" cy="38" r="2" fill="#eab308"/><circle cx="29" cy="38" r="5.5" fill="#1e293b" stroke="#94a3b8" stroke-width="1.4"/><circle cx="29" cy="38" r="2" fill="#eab308"/></svg>',
  framePack: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-fp" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#60a5fa"/><stop offset="55%" stop-color="#2563eb"/><stop offset="100%" stop-color="#1e3a8a"/></linearGradient></defs><rect x="10" y="6" width="28" height="36" rx="3" fill="none" stroke="#cbd5e1" stroke-width="2.6"/><path d="M10 18 h28 M10 30 h28" stroke="#94a3b8" stroke-width="2"/><rect x="13" y="10" width="22" height="28" rx="4" fill="url(#ba-fp)" stroke="#172554" stroke-width="1"/><path d="M13 21 h22" stroke="#1e3a8a" stroke-width="2.6"/><rect x="19" y="18" width="10" height="5" rx="1.2" fill="#fbbf24"/><path d="M17 32 h14" stroke="#93c5fd" stroke-width="2" stroke-linecap="round"/></svg>',
  channelPack: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-cp" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2dd4bf"/><stop offset="55%" stop-color="#0d9488"/><stop offset="100%" stop-color="#134e4a"/></linearGradient></defs><rect x="12" y="7" width="24" height="35" rx="6" fill="url(#ba-cp)" stroke="#042f2e" stroke-width="1.1"/><rect x="15" y="12" width="18" height="22" rx="3" fill="#115e59" opacity=".6"/><path d="M12 16 h24 M12 26 h24 M12 34 h24" stroke="#1e293b" stroke-width="2.6"/><rect x="21" y="14.5" width="6" height="3" rx=".8" fill="#cbd5e1"/><rect x="21" y="24.5" width="6" height="3" rx=".8" fill="#cbd5e1"/><path d="M18 7 V4 h12 v3" fill="none" stroke="#1e293b" stroke-width="2.4"/></svg>',
  haulFrame: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-hf" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#94a3b8"/><stop offset="55%" stop-color="#475569"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs><path d="M9 7 h30 v35 H9 Z" fill="none" stroke="#f97316" stroke-width="3" stroke-linejoin="round"/><rect x="13" y="11" width="22" height="27" rx="3" fill="url(#ba-hf)" stroke="#0f172a" stroke-width="1"/><path d="M13 18 h22 M13 26 h22" stroke="#f97316" stroke-width="2.4"/><circle cx="15" cy="14" r="1.4" fill="#e2e8f0"/><circle cx="33" cy="14" r="1.4" fill="#e2e8f0"/><circle cx="15" cy="34" r="1.4" fill="#e2e8f0"/><circle cx="33" cy="34" r="1.4" fill="#e2e8f0"/></svg>',
  weighBin: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-wb" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e2e8f0"/><stop offset="55%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#475569"/></linearGradient></defs><path d="M11 14 c5-6 21-6 26 0 Z" fill="#e8b977"/><path d="M9 14 h30 l-3 19 H12 Z" fill="url(#ba-wb)" stroke="#1e293b" stroke-width="1.1"/><circle cx="24" cy="23.5" r="5.5" fill="#0f172a" stroke="#e2e8f0" stroke-width="1.5"/><path d="M24 23.5 l3-2.5" stroke="#ef4444" stroke-width="1.8" stroke-linecap="round"/><circle cx="15" cy="38" r="4" fill="#1e293b" stroke="#cbd5e1" stroke-width="1.3"/><circle cx="33" cy="38" r="4" fill="#1e293b" stroke="#cbd5e1" stroke-width="1.3"/></svg>',
  saltHopper: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-sh" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#bae6fd"/><stop offset="55%" stop-color="#0284c7"/><stop offset="100%" stop-color="#0c4a6e"/></linearGradient></defs><path d="M10 13 c6-7 22-7 28 0 Z" fill="#f8fafc"/><path d="M8 13 h32 l-6 17 H14 Z" fill="url(#ba-sh)" stroke="#082f49" stroke-width="1.1"/><path d="M19 30 l2 6 h6 l2-6" fill="#38bdf8" stroke="#082f49" stroke-width="1"/><circle cx="14" cy="39" r="4.5" fill="#1e293b" stroke="#bae6fd" stroke-width="1.4"/><circle cx="34" cy="39" r="4.5" fill="#1e293b" stroke="#bae6fd" stroke-width="1.4"/><path d="M14 19 h20" stroke="#e0f2fe" stroke-width="1.8" stroke-dasharray="3 2"/></svg>',
  furnaceBin: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-fb" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#78716c"/><stop offset="55%" stop-color="#44403c"/><stop offset="100%" stop-color="#1c1917"/></linearGradient></defs><path d="M12 13 c5-6 19-6 24 0 Z" fill="#fbbf24"/><rect x="10" y="13" width="28" height="26" rx="3.5" fill="url(#ba-fb)" stroke="#0c0a09" stroke-width="1.1"/><path d="M10 19 h28 M10 31 h28" stroke="#f97316" stroke-width="2.6"/><rect x="19" y="21" width="10" height="8" rx="1.5" fill="#1c1917" stroke="#fb923c" stroke-width="1.2"/><ellipse cx="24" cy="25" rx="3" ry="2" fill="#fde047"/></svg>',
  kilnCart: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-kc" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f87171"/><stop offset="55%" stop-color="#b91c1c"/><stop offset="100%" stop-color="#450a0a"/></linearGradient></defs><path d="M10 15 c6-7 22-7 28 0 Z" fill="#fde047"/><path d="M7 15 h34 l-4 18 H11 Z" fill="url(#ba-kc)" stroke="#450a0a" stroke-width="1.1"/><path d="M13 19 h22 M14 25 h20" stroke="#7f1d1d" stroke-width="2"/><path d="M4 42 h40" stroke="#64748b" stroke-width="2.4" stroke-linecap="round"/><circle cx="15" cy="37.5" r="4.5" fill="#1e293b" stroke="#fbbf24" stroke-width="1.5"/><circle cx="33" cy="37.5" r="4.5" fill="#1e293b" stroke="#fbbf24" stroke-width="1.5"/></svg>',
  slagCart: '<svg viewBox="0 0 48 48"><defs><linearGradient id="ba-sc" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fbbf24"/><stop offset="50%" stop-color="#d97706"/><stop offset="100%" stop-color="#451a03"/></linearGradient></defs><path d="M9 14 c6-8 24-8 30 0 Z" fill="#fde68a"/><path d="M6 14 h36 l-5 19 H11 Z" fill="url(#ba-sc)" stroke="#451a03" stroke-width="1.1"/><path d="M12 14 v19 M24 14 v19 M36 14 v19" stroke="#78350f" stroke-width="2.2"/><path d="M39 14 l5-5" stroke="#fbbf24" stroke-width="3" stroke-linecap="round"/><circle cx="13" cy="38.5" r="5" fill="#1c1917" stroke="#f59e0b" stroke-width="1.6"/><circle cx="24" cy="38.5" r="5" fill="#1c1917" stroke="#f59e0b" stroke-width="1.6"/><circle cx="35" cy="38.5" r="5" fill="#1c1917" stroke="#f59e0b" stroke-width="1.6"/></svg>'
};

/* ---------------- Catalog: tools & bags (own names/art) ---------------- */
/* Tier order = object order. Each purchasable tier unlocks when the
   previous tier is owned (lock reason shown in the shop); owned items
   from older saves always stay equippable. `special` is the functional
   identity (wide/deep/treasure/heavy); rate/radius/reach/capacity are
   the measurable effects the dig/HUD code already reads. Prices form a
   ladder tuned in the wave-2 economy pass (model + arithmetic in
   core.js ECONOMY): first upgrade inside ~1-2 min, then a purchasable
   goal every ~1-4 min early, stretching to ~4-7 min late. Ids stable. */
const RARITY = { rare: '#38bdf8', epic: '#a855f7', legendary: '#f59e0b', mythic: '#f43f5e' };
const TOOLS = {
  spoon:      { id: 'spoon',      name: 'Soup Spoon',       icon: 'spoon',     model: 'spoon',  modelScale: 0.82, rate: 0.5,  radius: 0.6, reach: 4.5, price: 0,    kind: 'dig', special: 'starter',  desc: 'Where every legend starts. 0.5 kg/s.' },
  trowel:     { id: 'trowel',     name: 'Garden Trowel',    icon: 'trowel',    model: 'trowel', modelScale: 0.85, rate: 1.0,  radius: 0.9, reach: 5.0, price: 6,   kind: 'dig', special: 'balanced', desc: 'Twice the scoop. 1.0 kg/s.' },
  shovel:     { id: 'shovel',     name: 'Dune Shovel',      icon: 'shovel',    model: 'shovel', modelScale: 0.9,  rate: 2.0,  radius: 1.3, reach: 5.5, price: 30,   kind: 'dig', special: 'balanced', desc: 'Four times the spoon. 2.0 kg/s.' },
  wideScoop:  { id: 'wideScoop',  name: 'Wide Scoop',       icon: 'scoop',     model: 'wideScoop', modelScale: 0.92,  rate: 2.6,  radius: 2.0, reach: 5.2, price: 110,  kind: 'dig', special: 'wide',     desc: 'Huge bite radius for flattening piles. 2.6 kg/s, radius 2.0 m.' },
  deepSpade:  { id: 'deepSpade',  name: 'Deep Spade',       icon: 'spade',     model: 'deepSpade', modelScale: 0.95,  rate: 3.8,  radius: 1.1, reach: 6.5, price: 240,  kind: 'dig', special: 'deep',     desc: 'Long reach, digs deep spots from farther. 3.8 kg/s, reach 6.5 m.' },
  expedition: { id: 'expedition', name: 'Expedition Shovel',icon: 'rake',      model: 'expedition', modelScale: 0.95, rate: 5.5,  radius: 1.7, reach: 6.0, price: 520,  kind: 'dig', special: 'heavy',    desc: 'Built for the Dark Wadi. 5.5 kg/s.' },
  /* Electric vacuum tiers (kind: 'vacuum'): handheld and canister rigs that
     hoover sand straight into their glass tanks. Faster than every dig
     tool, each one rarer than the last (rare -> mythic). Same stable ids
     as the old scoop tiers so saves keep working. */
  goldenSpoon:{ id: 'goldenSpoon',name: 'Dust Devil',       icon: 'vacuum',    model: 'goldenSpoon',  modelScale: 0.88, rate: 7.5,  radius: 1.6, reach: 6.2, price: 1100, kind: 'vacuum', rarity: 'rare', special: 'treasure', desc: 'Handheld electric vacuum that packs a whole pile into its glass tank. 7.5 kg/s.' },
  excavator:  { id: 'excavator',  name: 'Cyclone Canister', icon: 'vacuum',    model: 'excavator', modelScale: 0.95,  rate: 11.0, radius: 2.4, reach: 6.8, price: 2400, kind: 'vacuum', rarity: 'rare', special: 'heavy',    desc: 'Red canister vacuum with a chrome hose. 11 kg/s, radius 2.4 m.' },
  /* Shop ladder (docs/SHOP-LADDER.md section 2.2, plus the coordinator
     2026-12-14 re-measure levels): tiers gated by area; `area` is the
     stage id that unlocks the tier (see areaReached() below). */
  yardScraper:{ id: 'yardScraper',name: 'Dune Crawler',     icon: 'vacuum',    model: 'yardScraper', modelScale: 0.98, rate: 12.2, radius: 2.8, reach: 6.8, price: 2600,  area: 'yard',     kind: 'vacuum', rarity: 'rare', special: 'wide',     desc: 'A wheeled drum vacuum for the last yard mounds. 12.2 kg/s, radius 2.8 m.' },
  channelCutter:{ id: 'channelCutter', name: 'Wadi Viper',  icon: 'vacuum',    model: 'channelCutter', modelScale: 1.0, rate: 13.4, radius: 2.0, reach: 7.4, price: 4600,  area: 'wadi',     kind: 'vacuum', rarity: 'epic', special: 'deep',     desc: 'Cobra-hooded vacuum that strips wadi walls clean. 13.4 kg/s, reach 7.4 m.' },
  sluiceRake: { id: 'sluiceRake',  name: 'Sluice Storm',    icon: 'vacuum',    model: 'sluiceRake', modelScale: 1.0,  rate: 14.1, radius: 2.6, reach: 7.5, price: 6400,  area: 'wadi',     kind: 'vacuum', rarity: 'epic', special: 'wide',     desc: 'Twin-tank storm rig with two hoses and one wide mouth. 14.1 kg/s, radius 2.6 m.' },
  crustBreaker:{ id: 'crustBreaker', name: 'Salt Shredder', icon: 'vacuum',    model: 'crustBreaker', modelScale: 1.0, rate: 14.8, radius: 3.6, reach: 7.6, price: 7500,  area: 'saltpan',  kind: 'vacuum', rarity: 'epic', special: 'wide',     desc: 'Geared shredder-head vacuum that chews a salt ridge face. 14.8 kg/s, radius 3.6 m.' },
  beltScoop:  { id: 'beltScoop',  name: 'Mirage Maelstrom', icon: 'vacuum',    model: 'beltScoop', modelScale: 1.0, rate: 16.2, radius: 4.2, reach: 7.6, price: 10500, area: 'saltpan',  kind: 'vacuum', rarity: 'epic', special: 'wide',     desc: 'Twin tanks wrapped around a glowing vortex core. 16.2 kg/s, radius 4.2 m.' },
  shardHook:  { id: 'shardHook',  name: 'Glass Phantom',    icon: 'vacuum',    model: 'shardHook', modelScale: 1.0, rate: 17.6, radius: 2.0, reach: 9.0, price: 14000, area: 'glassflat',kind: 'vacuum', rarity: 'legendary', special: 'deep', desc: 'Crystal vacuum wreathed in a floating halo. 17.6 kg/s, reach 9.0 m.' },
  kilnScoop:  { id: 'kilnScoop',  name: 'Solar Pharaoh',    icon: 'vacuum',    model: 'kilnScoop', modelScale: 1.0,  rate: 19.2, radius: 2.4, reach: 9.8, price: 16500, area: 'glassflat',kind: 'vacuum', rarity: 'mythic', special: 'heavy', desc: 'Gilded wings, a caged sun and the last word in suction. 19.2 kg/s, reach 9.8 m.' }
};
const BAGS = {
  spoonful:   { id: 'spoonful',   name: 'Starter Sack',    icon: 'bag',   capacity: 5,   price: 0,    special: 'starter', desc: 'Your first real sack. 5 kg.' },
  smallBag:   { id: 'smallBag',   name: 'Small Bag',       icon: 'bag',   capacity: 10,  price: 2,    special: 'light',   desc: 'Twice the starter sack. 10 kg.' },
  medBag:     { id: 'medBag',     name: 'Medium Bag',      icon: 'bag',   capacity: 20,  price: 12,   special: 'balanced',desc: 'Haul serious sand. 20 kg.' },
  largeSack:  { id: 'largeSack',  name: 'Large Sack',      icon: 'sack',  capacity: 35,  price: 70,   special: 'balanced',desc: 'Fewer trips to the hopper. 35 kg.' },
  expeditionPack:{ id: 'expeditionPack', name: 'Expedition Pack', icon: 'pack', capacity: 70, price: 200, special: 'heavy', desc: 'Carry a dune on your back. 70 kg.' },
  camelBag:   { id: 'camelBag',   name: 'Camel Saddlebag', icon: 'sack',  capacity: 130, price: 550,  special: 'heavy',   desc: 'Two sacks, one legend. 130 kg.' },
  vaultCart:  { id: 'vaultCart',  name: 'Vault Cart',      icon: 'cart',  capacity: 220, price: 1400, special: 'heavy',   desc: 'Roll the whole yard to the hopper. 220 kg.' },
  /* Shop ladder bags (docs/SHOP-LADDER.md section 2.2); see TOOLS note. */
  barrow:     { id: 'barrow',     name: 'Two-Wheel Barrow',icon: 'cart',  capacity: 270, price: 1900,  area: 'yard',     special: 'heavy',   desc: 'Two wheels, fewer trips. 270 kg.' },
  framePack:  { id: 'framePack',  name: 'Frame Pack',      icon: 'pack',  capacity: 320, price: 3800,  area: 'wadi',     special: 'heavy',   desc: 'A rigid frame for wadi hauls. 320 kg.' },
  channelPack:{ id: 'channelPack',name: 'Channel Pack',    icon: 'pack',  capacity: 350, price: 5200,  area: 'wadi',     special: 'heavy',   desc: 'Sized for a full wadi channel. 350 kg.' },
  haulFrame:  { id: 'haulFrame',  name: 'Haul Frame',      icon: 'pack',  capacity: 380, price: 6000,  area: 'wadi',     special: 'heavy',   desc: 'Carry a channel wall in one trip. 380 kg.' },
  weighBin:   { id: 'weighBin',   name: 'Weighbridge Bin', icon: 'cart',  capacity: 440, price: 9000,  area: 'saltpan',  special: 'heavy',   desc: 'Built for salt by the binful. 440 kg.' },
  saltHopper: { id: 'saltHopper', name: 'Salt Hopper',     icon: 'cart',  capacity: 480, price: 12000, area: 'saltpan',  special: 'heavy',   desc: 'A hopper on wheels for the pan. 480 kg.' },
  furnaceBin: { id: 'furnaceBin', name: 'Furnace Bin',     icon: 'sack',  capacity: 510, price: 15000, area: 'glassflat',special: 'heavy',   desc: 'Glass sand, half a tonne at a time. 510 kg.' },
  kilnCart:   { id: 'kilnCart',   name: 'Kiln Cart',       icon: 'cart',  capacity: 550, price: 16200, area: 'glassflat',special: 'heavy',   desc: 'Kiln-fired walls, glass sand inside. 550 kg.' },
  slagCart:   { id: 'slagCart',   name: 'Slag Cart',       icon: 'cart',  capacity: 590, price: 18000, area: 'glassflat',special: 'heavy',   desc: 'The biggest cart on the flats. 590 kg.' }
};
/* Previous tier in catalog order, or null for the starter tier. */
function prevTierId(catalog, id) {
  const ids = Object.keys(catalog);
  const i = ids.indexOf(id);
  return i > 0 ? ids[i - 1] : null;
}
/* Shop ladder area gate (docs/SHOP-LADDER.md section 2.1 rule 3): a
   tier with an `area` unlocks once that stage is reached — it is the
   current stage, a later stage is current, or it was already cleared
   — so a skipped tier stays buyable from any later area and the gate
   never strands a purchase. Derived from saved state only
   (state.stageId + state.stagesCleared); no new save field. Items
   without an `area` (the original catalog) are never area-locked. */
function areaReached(area) {
  if (!area) return true;
  if (state.stagesCleared.includes(area)) return true;
  const stages = typeof STAGES !== 'undefined' ? STAGES : [];
  const want = stages.findIndex(s => s.id === area);
  const cur = stages.findIndex(s => s.id === state.stageId);
  return want !== -1 && cur !== -1 && cur >= want;
}
/* Lock reason for an unowned item, or null when it can be bought.
   kind is 'tool' or 'bag' (string, not a boolean, so a third shop
   category can slot in without another flag). The area gate is
   checked before the previous-tier gate so a tier from an unreached
   area reads as area-locked, not merely price/sequence-locked. */
function lockReason(id, kind) {
  const catalog = kind === 'tool' ? TOOLS : BAGS;
  const ownedList = kind === 'tool' ? state.ownedTools : state.ownedBags;
  if (ownedList.includes(id)) return null;
  const item = catalog[id];
  if (item && item.area && !areaReached(item.area)) {
    const stages = typeof STAGES !== 'undefined' ? STAGES : [];
    const stage = stages.find(s => s.id === item.area);
    return 'Reach ' + (stage ? stage.name : item.area) + ' to unlock';
  }
  const prev = prevTierId(catalog, id);
  if (prev && !ownedList.includes(prev)) return 'Own the ' + catalog[prev].name + ' first';
  return null;
}
function applyToolModelScale() {
  const t = TOOLS[state.tool];
  if (typeof handTool !== 'undefined' && handTool && t && t.modelScale) {
    handTool.scale.setScalar(t.modelScale);
  }
}
/* Sell price ($/kg) and total finite sand (game kg) are per-stage data —
   see STAGES below. sellPrice() reads the active stage. */
function sellPrice() { return currentStage ? currentStage.sellPrice : 1.00; }


/* ---------------- Audio ----------------
   Real recorded CC0 sounds via Howler.js (vendored). Every recurring sound
   has several variants; each trigger picks a random variant (never the same
   twice in a row) with ±1-3 semitones pitch and ±10-20% volume.
   If Howler or a file is missing, tiny synth blips are the fallback so the
   game never goes silent and never throws. */
const AUDIO_FILES = {
  dig:     ['audio/dig-1.mp3', 'audio/dig-2.mp3', 'audio/dig-3.mp3', 'audio/dig-4.mp3'],
  stepSand:['audio/step-sand-1.mp3', 'audio/step-sand-2.mp3', 'audio/step-sand-3.mp3'],
  stepHard:['audio/step-hard-1.mp3', 'audio/step-hard-2.mp3', 'audio/step-hard-3.mp3'],
  wind:    ['audio/wind-loop.ogg', 'audio/wind-loop.mp3'], // ONE loop, two formats (see AudioSys.init)
  coin:    ['audio/coin-1.mp3', 'audio/coin-2.mp3'],
  chaching:['audio/cha-ching.mp3'],
  levelup: ['audio/level-up.mp3'],
  uiClick: ['audio/ui-click.mp3'],
  uiBuy:   ['audio/ui-buy.mp3'],
  uiError: ['audio/ui-error.mp3'],
  pour:    ['audio/sand-pour.mp3'],
  thud:    ['audio/thud.mp3'],
  // B10 music beds: one Howl each, built by initMusic() with
  // preload:false (never by the SFX loop in init()), looped on the
  // same music channel as the wind. See setMusicMode() below.
  musicMain:  ['audio/music-main.mp3'],
  musicStorm: ['audio/music-storm.mp3'],
  musicMenu:  ['audio/music-menu.mp3']
};
/* B10: music bed level before the MUSIC VOLUME slider (the wind keeps
   its own WIND_VOLUME = 0.22). Bed loudness is
   MUSIC_LEVEL * musicVolume, ducked to MUSIC_DUCK_FACTOR of that
   under pause/settings, all under the master Howler.volume. */
const MUSIC_LEVEL = 0.5;
const SFX_LEVEL = 0.3;
const MUSIC_DUCK_FACTOR = 0.35;
const MUSIC_MODES = { menu: 'musicMenu', main: 'musicMain', storm: 'musicStorm' };
const VOLUME_KEY = 'desert-spoon-volume';
const MUSIC_VOLUME_KEY = 'desert-spoon-music-volume';
const MUSIC_ENABLED_KEY = 'desert-spoon-music-enabled';
function loadStoredVolume(key, fallback) {
  try {
    const v = parseFloat(localStorage.getItem(key));
    if (Number.isFinite(v)) return Math.min(1, Math.max(0, v));
  } catch (e) {}
  return fallback;
}
function loadMasterVolume() { return loadStoredVolume(VOLUME_KEY, 0.7); }
// B4: the music/ambience channel (today the wind loop; the deferred
// music track plugs into the same channel) has its own level, as a
// fraction of WIND_VOLUME, so 1 = exactly the pre-B4 loudness. It sits
// UNDER the master volume and mute: effective music loudness is
// WIND_VOLUME * musicVolume * (muted ? 0 : masterVolume).
function loadMusicVolume() { return loadStoredVolume(MUSIC_VOLUME_KEY, 1); }
// B10 fix: music on/off toggle. Default ON: a missing cache key (every
// pre-toggle player) means music enabled; only an explicit '0' is off.
// settings.v1 (settings.js) is authoritative once loaded, this cache
// only covers the ticks before that async load lands.
function loadMusicEnabled() {
  try { return localStorage.getItem(MUSIC_ENABLED_KEY) !== '0'; }
  catch (e) { return true; }
}
/* Wind is a single ambient loop, not a variant sound: one Howl, one
   volume, started once by startWind(). Mute and the master slider both
   flow through the global Howler volume in applyVolume(), like every
   other sound. */
const WIND_VOLUME = 0.22;
const AudioSys = {
  ready: false, useHowler: false, howls: {}, lastVariant: {}, windStarted: false,
  // CrazyGames game.settings.muteAudio. Transient: never written to
  // `state`, so it can never be saved and follow the player elsewhere.
  platformMuted: false,
  masterVolume: loadMasterVolume(), musicVolume: loadMusicVolume(),
  musicEnabled: loadMusicEnabled(),
  // B4: music never starts before a real user gesture. startWind()
  // refuses until noteUserInteraction() has run (first pointer/key/
  // touch, wired below); a programmatic startGame() therefore stays
  // silent until the player's first input, which then starts it.
  userInteracted: false, windId: null, onVolumeChange: null,
  lastDigAt: -1000,
  // B10 music state machine: exactly one bed is the current mode
  // ('off' | 'menu' | 'main' | 'storm'); setMusicMode() is the only
  // entry point and no-ops when the mode is unchanged, so callers may
  // call it every frame. musicFadeToken invalidates a pending
  // stop/unload when a transition reverses mid-fade.
  musicMode: 'off', musicHowls: {}, musicIds: {}, musicFailed: {},
  musicDuckReasons: {}, musicFadeToken: 0, musicPendingPlay: false,
  musicPausedByVisibility: false, musicPausedByToggle: false,
  musicInitDone: false,
  musicUnloadTimers: {},
  noteUserInteraction() {
    if (this.userInteracted) return;
    this.userInteracted = true;
    // First gesture unlocks audio: start whichever bed the state
    // machine already selected (menu on the start screen), and the
    // wind if the game is already running (started programmatically).
    if (this.musicMode !== 'off') this._playMusicBed(this.musicMode, 500);
    if (typeof started !== 'undefined' && started) this.startWind();
  },
  init() {
    if (this.ready) { this.applyVolume(); return; } // never duplicate Howls on re-start
    if (typeof window.Howl === 'function') {
      this.useHowler = true;
      for (const key of Object.keys(AUDIO_FILES)) {
        // B10 beds are built lazily by initMusic() (preload:false,
        // loaded in idle/on demand) — never preload 4.6 MB here.
        if (key === 'musicMain' || key === 'musicStorm' || key === 'musicMenu') continue;
        if (key === 'wind') {
          // src array = Howler format fallback (OGG gapless first, MP3
          // where OGG is unsupported), so exactly one wind source exists
          // and it plays everywhere. One-item list keeps the shape
          // startWind()/state() already expect.
          this.howls.wind = [new window.Howl({
            src: AUDIO_FILES.wind,
            preload: true,
            loop: true,
            volume: WIND_VOLUME * this.musicVolume,
            onloaderror: () => {},
            onplayerror: () => {}
          })];
          continue;
        }
        // one Howl per variant file (Howler's src array is format fallback,
        // not a variant list — variants need separate Howls)
        this.howls[key] = AUDIO_FILES[key].map(src => new window.Howl({
          src: [src],
          preload: true,
          loop: false,
          volume: 0.9,
          onloaderror: () => { /* marked missing in state() via state check */ },
          onplayerror: () => {}
        }));
      }
      this.ready = true;
    }
    this.applyVolume();
  },
  /* ---- B10 music beds -------------------------------------------------
     Three independent looped Howls on the existing music channel; the
     wind loop is untouched. html5 stays false (Web Audio) so the
     decoded buffer loops gaplessly — a media element would gap at
     every 45-90 s wrap. The cost is decoded memory (~23 MB/min
     stereo 48 kHz), paid down by unload()ing beds that are done:
     menu after PLAY, storm after the storm on low-memory devices. */
  _musicDucked() { return Object.keys(this.musicDuckReasons).length > 0; },
  _musicTarget() {
    if (!this.musicEnabled) return 0;
    return MUSIC_LEVEL * this.musicVolume *
      (this._musicDucked() ? MUSIC_DUCK_FACTOR : 1);
  },
  _musicLowMemory() {
    try { return !!(navigator && navigator.deviceMemory && navigator.deviceMemory <= 4); }
    catch (e) { return false; }
  },
  initMusic() {
    if (this.musicInitDone) return;
    if (typeof window.Howl !== 'function') return; // synth fallback: wind only, no throw
    this.useHowler = true;
    for (const mode of Object.keys(MUSIC_MODES)) {
      const key = MUSIC_MODES[mode];
      if (this.musicHowls[mode]) continue;
      this.musicHowls[mode] = new window.Howl({
        src: AUDIO_FILES[key],
        preload: false,
        loop: true,
        volume: 0,
        onloaderror: () => this._musicLoadFailed(mode),
        onplayerror: () => {
          // Autoplay rejected: keep the selected mode and retry once
          // on the first real gesture (noteUserInteraction). No loop.
          this.musicPendingPlay = true;
        }
      });
    }
    this.musicInitDone = true;
  },
  loadMusic(mode) {
    if (!MUSIC_MODES[mode] || this.musicFailed[mode]) return;
    this.initMusic();
    const h = this.musicHowls[mode];
    if (!h) return;
    try { if (h.state() === 'unloaded') h.load(); } catch (e) {}
  },
  _musicLoadFailed(mode) {
    if (this.musicFailed[mode]) return; // one console line per file
    this.musicFailed[mode] = true;
    try { console.warn('Desert Spoon: music track failed to load: ' +
      AUDIO_FILES[MUSIC_MODES[mode]][0]); } catch (e) {}
    // Downgrade storm -> main -> silence; never block starting.
    if (this.musicMode === mode) {
      this._setMusicMode(mode === 'storm' ? 'main' : 'off', true);
    }
  },
  _playMusicBed(mode, fadeMs) {
    const h = this.musicHowls[mode];
    if (!h || this.musicFailed[mode]) return;
    // Toggle off: keep the selected mode, start nothing. Turning the
    // toggle back on plays this same mode (setMusicEnabled).
    if (!this.musicEnabled) return;
    if (!this.userInteracted) { this.musicPendingPlay = true; return; }
    this.musicPendingPlay = false;
    this.loadMusic(mode);
    try {
      const existing = this.musicIds[mode];
      // Group-level volume/fade (no play id): each bed Howl holds a
      // single sound, and Howler only syncs the group volume that
      // h.volume() reads on id-less calls. Per-id fades left
      // h.volume() stuck at the constructor's 0 while the sound
      // node itself played at target (coordinator browser check).
      if (existing != null && h.playing(existing)) {
        h.fade(h.volume(), this._musicTarget(), fadeMs);
        return;
      }
      if (existing != null &&
          (this.musicPausedByVisibility || this.musicPausedByToggle)) {
        h.play(existing); // resume keeps the position
        h.fade(h.volume(), this._musicTarget(), fadeMs);
        this.musicPausedByVisibility = false;
        this.musicPausedByToggle = false;
        return;
      }
      // Play at 0 then fade up, so there is never a level jump. If the
      // file is still loading, Howler queues the play until load.
      const id = h.play();
      this.musicIds[mode] = id;
      h.volume(0);
      h.fade(0, this._musicTarget(), fadeMs);
    } catch (e) { /* audio must never break the frame */ }
  },
  _stopMusicBed(mode, fadeMs, token) {
    const h = this.musicHowls[mode];
    const id = this.musicIds[mode];
    if (!h || id == null) return;
    try { h.fade(h.volume(), 0, fadeMs); } catch (e) {}
    setTimeout(() => {
      // Reversed mid-fade back to this bed: the token moved on and
      // the mode is this bed again — do not stop it. A move to a
      // third mode also moves the token, but this bed is still
      // unwanted, so it must stop rather than loop silently.
      if (token !== this.musicFadeToken && this.musicMode === mode) return;
      if (this.musicMode === mode) return;
      try { h.stop(id); } catch (e) {}
      if (this.musicIds[mode] === id) delete this.musicIds[mode];
    }, fadeMs + 50);
  },
  _scheduleMusicUnload(mode, delayMs) {
    if (this.musicUnloadTimers[mode]) return;
    const existing = this.musicHowls[mode];
    if (!existing) return;
    try { if (existing.state() === 'unloaded') return; } catch (e) { return; }
    this.musicUnloadTimers[mode] = setTimeout(() => {
      delete this.musicUnloadTimers[mode];
      if (this.musicMode === mode) return; // wanted again: keep it
      const h = this.musicHowls[mode];
      if (!h) return;
      try { h.stop(); h.unload(); } catch (e) {}
      delete this.musicIds[mode];
    }, delayMs);
  },
  /* Fade times per transition (in / out). menu->main is the PLAY
     press: main at full level 500 ms after the click, menu silent
     by 800 ms. Storm crossfades are slow weather, not cuts. */
  _musicFadeTimes(from, to) {
    if (from === 'main' && to === 'storm') return { inMs: 2000, outMs: 2000 };
    if (from === 'storm' && to === 'main') return { inMs: 2500, outMs: 2500 };
    return { inMs: 500, outMs: 800 };
  },
  setMusicMode(mode) { this._setMusicMode(mode, false); },
  _setMusicMode(mode, force) {
    if (mode !== 'off' && !MUSIC_MODES[mode]) return;
    // A failed bed downgrades instead of retrying every frame:
    // storm -> main (already playing: no-op), main/menu -> silence.
    if (mode !== 'off' && this.musicFailed[mode]) {
      mode = mode === 'storm' ? 'main' : 'off';
      if (mode !== 'off' && this.musicFailed[mode]) mode = 'off';
    }
    if (!force && mode === this.musicMode) return;
    const from = this.musicMode;
    this.musicMode = mode;
    const token = ++this.musicFadeToken;
    const times = this._musicFadeTimes(from, mode);
    if (from !== 'off' && from !== mode) this._stopMusicBed(from, times.outMs, token);
    if (mode !== 'off') {
      this.initMusic();
      this._playMusicBed(mode, times.inMs);
    }
    // Free the decoded menu buffer once PLAY's crossfade is done
    // (~17.5 MB); on low-memory devices also free the storm bed
    // shortly after the storm ends (reloaded at the next watch).
    if (from === 'menu' && mode === 'main') this._scheduleMusicUnload('menu', 1500);
    // The storm bed's low-memory unload is scheduled from core.js
    // when the storm fully ends (phase calm), 2 s later.
  },
  /* Duck under pause/settings: down to 35% in 300 ms, back in
     500 ms, never a restart. Reasons are tracked separately so
     closing settings over the pause screen cannot un-duck. */
  duckMusic(on, reason) {
    const key = reason || 'default';
    const was = this._musicDucked();
    if (on) this.musicDuckReasons[key] = true;
    else delete this.musicDuckReasons[key];
    const now = this._musicDucked();
    if (was === now) return;
    const mode = this.musicMode;
    if (mode === 'off') return;
    const h = this.musicHowls[mode];
    const id = this.musicIds[mode];
    if (!h || id == null) return;
    if (!on && this.musicPausedByVisibility && this.userInteracted &&
        !(typeof pauseScreenUp !== 'undefined' && pauseScreenUp)) {
      this._playMusicBed(mode, 500); // resume from the paused position
      return;
    }
    try { h.fade(h.volume(), this._musicTarget(), on ? 300 : 500); }
    catch (e) {}
  },
  /* Tab hidden: pause the bed (position kept); visible: resume only
     when a bed is selected and the pause screen is not up. */
  _musicVisibility(hidden) {
    const mode = this.musicMode;
    if (mode === 'off') return;
    const h = this.musicHowls[mode];
    const id = this.musicIds[mode];
    if (!h || id == null) return;
    try {
      if (hidden) {
        if (h.playing(id)) { h.pause(id); this.musicPausedByVisibility = true; }
      } else if (this.musicPausedByVisibility && this.userInteracted &&
                 !(typeof pauseScreenUp !== 'undefined' && pauseScreenUp)) {
        this._playMusicBed(mode, 500);
      }
    } catch (e) {}
  },
  _sfxGain() { return SFX_LEVEL * this.masterVolume; },
  // Mute flows through global Howler.volume (0 vs 1), while masterVolume
  // scales only SFX (Howler SFX + synth), leaving music & wind independent.
  applyVolume() {
    if (this.useHowler) {
      try {
        window.Howler.volume((state.muted || this.platformMuted) ? 0 : 1);
        const gain = this._sfxGain();
        for (const k of Object.keys(this.howls)) {
          if (k === 'wind' || !this.howls[k]) continue;
          for (const h of this.howls[k]) {
            if (h) h.volume(0.9 * gain);
          }
        }
      } catch (e) {}
    }
  },
  applyMute() { this.applyVolume(); },
  setVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return this.masterVolume;
    this.masterVolume = Math.min(1, Math.max(0, n));
    try { localStorage.setItem(VOLUME_KEY, String(this.masterVolume)); } catch (e) {}
    this.applyVolume();
    if (typeof this.onVolumeChange === 'function') this.onVolumeChange('volume');
    return this.masterVolume;
  },
  // Music level only: never un-mutes and never touches SFX. Applies
  // live to the running loop and persists like the master level.
  setMusicVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return this.musicVolume;
    this.musicVolume = Math.min(1, Math.max(0, n));
    try { localStorage.setItem(MUSIC_VOLUME_KEY, String(this.musicVolume)); } catch (e) {}
    const list = this.howls.wind;
    if (this.windStarted && list && list[0]) {
      try { list[0].volume(WIND_VOLUME * this.musicVolume); } catch (e) {}
    }
    // B10: the same slider governs the playing bed, live and without
    // a restart. 0 = immediate silence; raising it restores the level
    // on the same play id. Dragging never starts a bed or un-mutes.
    if (this.musicMode !== 'off') {
      const h = this.musicHowls[this.musicMode];
      const id = this.musicIds[this.musicMode];
      if (h && id != null) {
        try { h.volume(this._musicTarget()); } catch (e) {}
      }
    }
    if (typeof this.onVolumeChange === 'function') this.onVolumeChange('musicVolume');
    return this.musicVolume;
  },
  // B10 fix: music on/off (the beds only; wind/SFX untouched). Off
  // fades the current bed out and pauses it in place; the selected
  // mode is kept, so on resumes the same bed/mode. Persisted by
  // settings.js into settings.v1 plus the localStorage cache above.
  setMusicEnabled(on) {
    const enabled = !!on;
    if (enabled === this.musicEnabled) return this.musicEnabled;
    this.musicEnabled = enabled;
    try { localStorage.setItem(MUSIC_ENABLED_KEY, enabled ? '1' : '0'); } catch (e) {}
    const mode = this.musicMode;
    if (!enabled) {
      const h = this.musicHowls[mode];
      const id = this.musicIds[mode];
      if (mode !== 'off' && h && id != null) {
        this.musicPausedByToggle = true;
        try { h.fade(h.volume(), 0, 300); } catch (e) {}
        setTimeout(() => {
          if (!this.musicEnabled && this.musicMode === mode &&
              this.musicIds[mode] === id) {
            try { h.pause(id); } catch (e) {}
          }
        }, 350);
      }
    } else if (mode !== 'off') {
      this._playMusicBed(mode, 500);
    }
    if (typeof this.onVolumeChange === 'function') this.onVolumeChange('musicEnabled');
    return this.musicEnabled;
  },
  startWind() {
    if (!this.useHowler || this.windStarted || state.muted) return;
    if (!this.userInteracted) return; // B4: no music before a user gesture
    const list = this.howls.wind;
    if (list && list[0]) {
      try {
        const id = list[0].play();
        this.windId = id;
        list[0].fade(0, WIND_VOLUME * this.musicVolume, 1500); // gentle fade-in, once
        this.windStarted = true;
      } catch (e) {}
    }
  },
  // pick a random variant index, never the same as last time
  pick(key) {
    const files = AUDIO_FILES[key];
    if (!files || files.length === 0) return -1;
    if (files.length === 1) return 0;
    let idx;
    do { idx = (Math.random() * files.length) | 0; } while (idx === this.lastVariant[key]);
    this.lastVariant[key] = idx;
    return idx;
  },
  play(key, vol, opts) {
    if (key === 'wind') { if (!state.muted) this.startWind(); return; } // single loop, never a random variant
    // B10 beds are state-machine loops, never one-shot variants.
    if (key === 'musicMain') { this.setMusicMode('main'); return; }
    if (key === 'musicStorm') { this.setMusicMode('storm'); return; }
    if (key === 'musicMenu') { this.setMusicMode('menu'); return; }
    if (state.muted || this.masterVolume <= 0) return;
    const o = opts || {};
    if (this.useHowler && this.howls[key]) {
      const idx = this.pick(key);
      const h = this.howls[key][idx];
      if (!h) { this.synth(key); return; }
      try {
        const id = h.play();
        // ±2 semitones pitch, ±15% volume around the caller's level;
        // clamped to 1 so fast layered digs cannot clip.
        const semitones = (o.semitones || 0) + (Math.random() * 2 - 1) * 2;
        h.rate(Math.pow(2, semitones / 12), id);
        h.volume(Math.min(1, (vol || 0.9) * (0.85 + Math.random() * 0.3) * this._sfxGain()), id);
      } catch (e) { this.synth(key); }
    } else {
      this.synth(key);
    }
  },
  // ---- tiny synth fallback (ZzFX-style blips, only for UI/coin or when files miss) ----
  _ac: null,
  _ctx() {
    if (!this._ac) { try { this._ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (this._ac && this._ac.state === 'suspended') this._ac.resume();
    return this._ac;
  },
  _blip(freq, dur, type, vol, when, endFreq) {
    const ac = this._ctx(); if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    const t0 = ac.currentTime + (when || 0);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
    g.gain.setValueAtTime((vol || 0.08) * this.masterVolume, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(ac.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  },
  _noise(dur, freq, vol, when) {
    const ac = this._ctx(); if (!ac) return;
    const len = Math.max(1, (ac.sampleRate * dur) | 0);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource(); src.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 1600; f.Q.value = 1.1;
    const g = ac.createGain(); g.gain.value = (vol || 0.1) * this.masterVolume;
    src.connect(f).connect(g).connect(ac.destination); src.start(ac.currentTime + (when || 0));
  },
  synth(key) {
    // layered-noise scoop (band-pass hiss + low thud), per the research recipe
    if (key === 'dig') { this._noise(0.09, 800 + Math.random() * 1700, 0.11); this._blip(95 + Math.random() * 25, 0.07, 'triangle', 0.05); }
    else if (key === 'stepSand') this._noise(0.06, 500 + Math.random() * 400, 0.05);
    else if (key === 'stepHard') { this._noise(0.04, 2000, 0.05); this._blip(140, 0.04, 'triangle', 0.03); }
    else if (key === 'coin' || key === 'chaching') { this._blip(1320, 0.07, 'sine', 0.07); this._blip(1760, 0.12, 'sine', 0.06, 0.05); }
    else if (key === 'levelup') [523, 659, 784, 1046].forEach((f, i) => this._blip(f, 0.12, 'triangle', 0.08, i * 0.09));
    else if (key === 'uiBuy') { this._blip(523, 0.08, 'triangle', 0.08); this._blip(659, 0.08, 'triangle', 0.08, 0.07); this._blip(784, 0.16, 'triangle', 0.08, 0.14); }
    else if (key === 'uiClick') this._blip(880, 0.05, 'sine', 0.05);
    else if (key === 'uiError') this._blip(160, 0.18, 'sawtooth', 0.04);
    else if (key === 'pour') this._noise(0.35, 1200, 0.09);
    else if (key === 'thud') this._blip(90, 0.1, 'triangle', 0.09);
    // Phase 3 wave 2 (Dave): event sounds from the wave-1 list. Synth-only
    // on purpose — no new audio files, so nothing to license or download;
    // each is distinct from uiClick/uiError/levelup so events read by ear.
    else if (key === 'equipTool') { // metal/leather clink
      this._noise(0.05, 3200, 0.06); this._blip(2350, 0.07, 'triangle', 0.05);
      this._blip(3140, 0.09, 'triangle', 0.04, 0.045);
    }
    else if (key === 'equipBag') { // fabric rustle + zip glide
      this._noise(0.16, 620, 0.08); this._noise(0.1, 950, 0.05, 0.07);
      this._blip(700, 0.14, 'sine', 0.025, 0.02, 1500);
    }
    else if (key === 'bagFull') { // soft double thud, not the uiError buzz
      this._blip(118, 0.11, 'triangle', 0.1); this._blip(98, 0.14, 'triangle', 0.1, 0.13);
      this._noise(0.08, 420, 0.05, 0.13);
    }
    else if (key === 'skillUnlock') [659, 880, 1175].forEach((f, i) => this._blip(f, 0.14, 'triangle', 0.075, i * 0.08));
    else if (key === 'skillPoint') { this._blip(1568, 0.06, 'sine', 0.05); this._blip(1568, 0.06, 'sine', 0.04, 0.09); }
    else if (key === 'treasureCommon') [1568, 2093, 2637].forEach((f, i) => this._blip(f, 0.12, 'sine', 0.06, i * 0.07));
    else if (key === 'treasureRare') { // fanfare sting + coin sparkle
      [523, 659, 784, 1046, 1318].forEach((f, i) => this._blip(f, 0.18, 'triangle', 0.085, i * 0.09));
      this._noise(0.25, 5200, 0.035, 0.3);
    }
    else if (key === 'areaUnlock') { // gate rumble opening into a rising call
      this._noise(0.5, 180, 0.11); this._blip(72, 0.45, 'triangle', 0.09);
      [392, 523, 659].forEach((f, i) => this._blip(f, 0.16, 'triangle', 0.07, 0.28 + i * 0.11));
    }
    else if (key === 'goalComplete') [784, 988, 1175].forEach((f, i) => this._blip(f, 0.15, 'sine', 0.07, i * 0.1));
    else if (key === 'digWet') { // compact/wet scrape: lower, duller, sticky
      this._noise(0.13, 480 + Math.random() * 300, 0.1);
      this._blip(120, 0.09, 'triangle', 0.05, 0.02, 70);
    }
    else if (key === 'digRocky') { // gravel crunch: bright grit + stone ticks
      this._noise(0.08, 2600 + Math.random() * 1200, 0.09);
      this._blip(1800 + Math.random() * 900, 0.04, 'square', 0.02, 0.03);
      this._blip(1400 + Math.random() * 700, 0.04, 'square', 0.018, 0.07);
    }
  },
  // Layered scoop: scrape (dig variant) + grains settling (quiet pour,
  // pitched up, a beat later) + a soft low thud that grows with the tool,
  // so a shovel sounds heavier than the spoon. Throttled so holding dig
  // with the fastest tool stacks at most ~7 scoops/sec of layers.
  digSound() {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (now - this.lastDigAt < 140) return;
    this.lastDigAt = now;
    const toolId = (typeof state !== 'undefined' && state.tool) || 'spoon';
    const _t = (typeof TOOLS !== 'undefined' && TOOLS[toolId]) || null;
    const weight = _t ? Math.min(1, 0.35 + _t.rate / 12) : 0.4;
    if (_t && _t.kind === 'vacuum') {
      // Electric vacuums hiss and thrum instead of scraping: a pitched-down
      // sand pour for the suction plus a soft thud as the motor's low note.
      this.play('pour', 0.34 + 0.18 * weight, { semitones: -2 });
      setTimeout(() => this.play('thud', 0.07 + 0.15 * weight, { semitones: 2 }), 40);
      return;
    }
    this.play('dig', 0.8, { semitones: -2 * weight });
    setTimeout(() => this.play('pour', 0.16 + 0.1 * weight, { semitones: 5 }), 70);
    setTimeout(() => this.play('thud', 0.10 + 0.22 * weight, { semitones: -4 }), 30);
  },
  state() {
    const out = { useHowler: this.useHowler, ready: this.ready, masterVolume: this.masterVolume,
      musicVolume: this.musicVolume, windStarted: this.windStarted,
      userInteracted: this.userInteracted, muted: !!state.muted,
      musicMode: this.musicMode, musicDucked: this._musicDucked(),
      musicEnabled: this.musicEnabled };
    for (const k of Object.keys(AUDIO_FILES)) {
      if (k === 'musicMain' || k === 'musicStorm' || k === 'musicMenu') {
        const mode = k === 'musicMain' ? 'main' : k === 'musicStorm' ? 'storm' : 'menu';
        const h = this.musicHowls[mode];
        if (this.musicFailed[mode]) out[k] = 'failed';
        else if (!h) out[k] = 'not-init';
        else {
          try {
            out[k] = h.state() + (this.musicIds[mode] != null && h.playing(this.musicIds[mode])
              ? ',playing' : '');
          } catch (e) { out[k] = 'error'; }
        }
        continue;
      }
      const list = this.howls[k];
      if (!this.useHowler) { out[k] = 'synth-fallback'; continue; }
      if (!list) { out[k] = 'error'; continue; }
      out[k] = list.map(h => { try { return h.state(); } catch (e) { return 'error'; } }).join(',');
    }
    return out;
  }
};
const sfx = {
  dig: () => AudioSys.digSound(),
  stepSand: () => AudioSys.play('stepSand', 0.4),
  stepHard: () => AudioSys.play('stepHard', 0.35),
  coin: () => AudioSys.play('coin', 0.7),
  sell: () => { AudioSys.play('chaching', 0.9); AudioSys.play('pour', 0.7); },
  buy: () => AudioSys.play('uiBuy', 0.9),
  level: () => AudioSys.play('levelup', 0.9),
  denied: () => AudioSys.play('uiError', 0.8),
  click: () => AudioSys.play('uiClick', 0.6),
  thud: () => AudioSys.play('thud', 0.8),
  // Phase 3 wave 2 event sounds. Wired in shop.js/core.js where the event
  // lives; skillUnlock/skillPoint are exposed for skills.js (Brain) and
  // digWet/digRocky for sand-type digging (Hero) to call — one line each.
  equipTool: () => AudioSys.play('equipTool', 0.8),
  equipBag: () => AudioSys.play('equipBag', 0.8),
  bagFull: () => AudioSys.play('bagFull', 0.9),
  skillUnlock: () => AudioSys.play('skillUnlock', 0.9),
  skillPoint: () => AudioSys.play('skillPoint', 0.7),
  treasure: tier => AudioSys.play(tier === 'rare' ? 'treasureRare' : 'treasureCommon', 0.95),
  areaUnlock: () => AudioSys.play('areaUnlock', 0.95),
  goalComplete: () => AudioSys.play('goalComplete', 0.9),
  digWet: () => AudioSys.play('digWet', 0.85),
  digRocky: () => AudioSys.play('digRocky', 0.85),
  // Big-sale variant: same recorded cha-ching pitched up + a coin layer,
  // so a full large bag sounds richer than a spoonful (wave-1 item 8).
  bigSell: () => {
    AudioSys.play('chaching', 1, { semitones: 4 });
    AudioSys.play('pour', 0.8);
    setTimeout(() => AudioSys.play('coin', 0.8, { semitones: 3 }), 140);
    setTimeout(() => AudioSys.play('coin', 0.7, { semitones: 6 }), 280);
  }
};


/* B4: the first real gesture unlocks music. Capture phase so the
   flag is set before the PLAY/CONTINUE click handler runs startGame()
   (pointerdown precedes click), and passive so input is never delayed.
   Later gestures are no-ops inside noteUserInteraction(). */
if (typeof document !== 'undefined' && document.addEventListener) {
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
    document.addEventListener(ev, () => AudioSys.noteUserInteraction(),
      { capture: true, passive: true });
  }
  // B10: hidden tab pauses the bed in place; visible resumes it
  // unless the pause screen is up (skills.js raises it on hidden
  // during play, and resumeGame() then un-ducks + resumes).
  document.addEventListener('visibilitychange', () => {
    AudioSys._musicVisibility(!!document.hidden);
  });
}

/* ---------------- Shop ----------------
   Supply terminal panel (docs/ART-DIRECTION.md section 4.11): three
   tabs, item rows with tier badges and stat chips, five price states.
   Card chrome stays in index.html; everything below renders inside
   #shop-items / #shop-money so this file is the only one touched. */
const TIER_COLORS = ['#6b7280', '#22c55e', '#44dcf4', '#3b82f6', '#fc4c34', '#8b5cf6', '#f59e0b', '#475569', '#14b8a6', '#f43f5e', '#a3e635', '#fb923c', '#e879f9', '#facc15', '#38bdf8', '#fb7185'];
let shopTab = 'tools'; // 'tools' | 'bags' | 'owned'
function ensureShopStyles() {
  if (document.getElementById('ds-shop-style')) return;
  const st = document.createElement('style');
  st.id = 'ds-shop-style';
  st.textContent =
    '.ds-subtitle{font-size:11px;color:#93a4bd;margin:-4px 0 10px;}' +
    '.ds-tabs{display:flex;gap:8px;margin:0 0 12px;}' +
    '.ds-tab{flex:1;height:34px;border:0;border-radius:10px;cursor:pointer;pointer-events:auto;' +
    'display:inline-flex;align-items:center;justify-content:center;gap:6px;' +
    'font:800 13px system-ui,sans-serif;letter-spacing:.08em;background:#46618c;color:#fff;}' +
    '.ds-tab:hover{background:#4e6b99;}' +
    '.ds-tab.ds-on{background:#f7d117;color:#1e293b;}' +
    '.ds-tab.ds-on:hover{background:#f7d117;}' +
    '@keyframes ds-alert-pulse{0%,100%{transform:scale(1);box-shadow:0 0 8px rgba(250,204,21,.95),0 0 16px rgba(245,158,11,.6);}' +
    '50%{transform:scale(1.13);box-shadow:0 0 13px rgba(254,240,138,1),0 0 24px rgba(245,158,11,.9);}}' +
    '.ds-tab-alert{display:inline-flex;align-items:center;justify-content:center;width:19px;height:19px;' +
    'border-radius:50%;background:radial-gradient(circle at 35% 30%,#fef08a,#f59e0b 75%,#d97706);' +
    'border:1.5px solid #fffbeb;animation:ds-alert-pulse 1.5s ease-in-out infinite;flex:0 0 auto;}' +
    '.ds-tab.ds-on .ds-tab-alert{border-color:#1e293b;}' +
    '.ds-tab-alert svg{width:12px;height:12px;display:block;filter:drop-shadow(0 1px 1px rgba(0,0,0,.35));}' +
    '.ds-list{display:flex;flex-direction:column;gap:8px;overflow-y:auto;max-height:calc(88vh - 230px);padding-right:2px;}' +
    '.ds-row{display:flex;align-items:center;gap:12px;background:#243853;' +
    'border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px;}' +
    '.ds-row.ds-locked{opacity:.55;}' +
    '.ds-tile{position:relative;width:58px;height:58px;flex:0 0 auto;display:flex;align-items:center;' +
    'justify-content:center;border-radius:10px;}' +
    '.ds-tile svg{width:50px;height:50px;}' +
    '.ds-badge{position:absolute;left:-5px;bottom:-5px;width:22px;height:22px;border-radius:50%;' +
    'display:flex;align-items:center;justify-content:center;font:800 10px system-ui,sans-serif;' +
    'color:#0f172a;border:2px solid #243853;}' +
    '.ds-info{flex:1;text-align:left;min-width:0;}' +
    '.ds-info b{font-size:16px;color:#fff;}' +
    '.ds-sub{font-size:12px;color:#ff8a3d;margin-top:1px;}' +
    '.ds-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;}' +
    '.ds-chip{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 8px;border-radius:999px;' +
    'background:rgba(15,23,42,.55);font:700 11px system-ui,sans-serif;}' +
    '.ds-chip .ds-cl{color:#93a4bd;font-weight:600;letter-spacing:.04em;}' +
    '.ds-chip.ds-rar{font-weight:800;letter-spacing:.07em;border:1px solid transparent;}' +
    '.ds-compare{font-size:11px;color:#93a4bd;margin-top:5px;}' +
    '.ds-btn{pointer-events:auto;border:0;border-radius:10px;cursor:pointer;font-family:inherit;' +
    'font-weight:900;font-size:14px;padding:10px 14px;min-width:104px;white-space:nowrap;text-align:center;}' +
    '.ds-btn .ds-need{display:block;font-size:10px;font-weight:700;margin-top:2px;}' +
    '.ds-inhand{background:#54ccfc;color:#1e293b;cursor:default;}' +
    '.ds-equip{background:#46618c;color:#fff;}' +
    '.ds-afford{background:#f7d117;color:#1e293b;font-size:15px;}' +
    '.ds-pricey{background:#2f4767;color:#f7d117;cursor:default;}' +
    '.ds-lockbtn{background:#48586d;color:#cbd5e1;cursor:default;}' +
    '.ds-btn .ds-lockprice{display:block;font-size:12px;font-weight:800;margin-top:2px;color:#94a3b8;}' +
    '.ds-footer{font-size:11px;color:#93a4bd;margin-top:10px;text-align:center;}' +
    '.ds-balance{display:flex;align-items:center;gap:8px;color:#ffd94d;}' +
    '.ds-coin{width:24px;height:24px;border-radius:50%;background:#ffd94d;color:#92400e;' +
    'display:inline-flex;align-items:center;justify-content:center;font-size:14px;font-weight:900;}';
  document.head.appendChild(st);
}
function shopChips(item, kind) {
  const chip = (label, value, color) =>
    '<span class="ds-chip"><span class="ds-cl">' + label + '</span>' +
    '<span style="color:' + color + '">' + value + '</span></span>';
  if (kind === 'tool') {
    const vacuum = item.kind === 'vacuum';
    let html = chip(vacuum ? 'SUCTION' : 'SCOOP', item.rate + ' kg/s', vacuum ? '#7dd3fc' : '#fccc24') +
      chip('RADIUS', item.radius + ' m', '#4ade80') +
      chip('REACH', item.reach + ' m', '#4ade80');
    const mult = item.rate / TOOLS.spoon.rate;
    if (mult > 1) html += chip('', 'x' + (Number.isInteger(mult) ? mult : mult.toFixed(1)) + ' FASTER', '#fccc24');
    if (vacuum && item.rarity && RARITY[item.rarity]) {
      const rc = RARITY[item.rarity];
      html += '<span class="ds-chip ds-rar" style="color:' + rc + ';border-color:' + rc + '88;background:' + rc + '22">' +
        item.rarity.toUpperCase() + ' VACUUM</span>';
    }
    return html;
  }
  let html = chip('HOLDS', item.capacity + ' kg', '#4ade80');
  const mult = item.capacity / BAGS.spoonful.capacity;
  if (mult > 1) html += chip('', 'x' + mult + ' BIGGER', '#fccc24');
  return html;
}
function shopAffordableTabs() {
  const hasTool = Object.values(TOOLS).some(item =>
    !state.ownedTools.includes(item.id) && !lockReason(item.id, 'tool') && state.money >= item.price);
  const hasBag = Object.values(BAGS).some(item =>
    !state.ownedBags.includes(item.id) && !lockReason(item.id, 'bag') && state.money >= item.price);
  return { tools: hasTool, bags: hasBag, any: hasTool || hasBag };
}
const SHOP_ALERT_SVG = '<svg viewBox="0 0 16 16"><path d="M6.8 2.2 h2.4 L8.8 10 H7.2 Z" fill="#1e293b"/><circle cx="8" cy="12.7" r="1.45" fill="#1e293b"/></svg>';
/* Scroll memory for the item list (Ahmed): the list is rebuilt from
   scratch on every buy/equip, which used to throw the player back to the
   top. Keep the list's own scrollTop, and when a specific row is passed,
   put that row back at the same height on screen so the thing just acted
   on does not jump under the pointer. */
let shopScrollTop = 0;
function renderShop(anchorId) {
  const prevList = document.querySelector('#shop-items .ds-list');
  let anchorOffset = null;
  if (prevList) {
    shopScrollTop = prevList.scrollTop;
    if (anchorId) {
      const prevRow = prevList.querySelector('[data-item="' + anchorId + '"]');
      if (prevRow) anchorOffset = prevRow.getBoundingClientRect().top - prevList.getBoundingClientRect().top;
    }
  }
  ensureShopStyles();
  $('shop-money').innerHTML = '<span class="ds-balance"><span class="ds-coin">$</span>' +
    formatMoneyValue(state.money) + '</span>';
  const wrap = $('shop-items');
  wrap.innerHTML = '';

  const sub = document.createElement('div');
  sub.className = 'ds-subtitle';
  sub.textContent = 'Dig tools heap sand on the blade; electric vacuums hoover it into a glass tank. Bags haul it home — all priced in plain dollars.';
  wrap.appendChild(sub);

  const avail = shopAffordableTabs();
  const tabs = document.createElement('div');
  tabs.className = 'ds-tabs';
  [['tools', 'TOOLS'], ['bags', 'BAGS'], ['owned', 'OWNED']].forEach(([id, label]) => {
    const t = document.createElement('button');
    t.className = 'ds-tab' + (shopTab === id ? ' ds-on' : '');
    const badge = (id === 'tools' && avail.tools) || (id === 'bags' && avail.bags)
      ? '<span class="ds-tab-alert" title="Item available to buy">' + SHOP_ALERT_SVG + '</span>' : '';
    t.innerHTML = '<span>' + label + '</span>' + badge;
    t.onclick = () => { shopTab = id; sfx.click(); renderShop(); };
    tabs.appendChild(t);
  });
  wrap.appendChild(tabs);

  const list = document.createElement('div');
  list.className = 'ds-list';
  wrap.appendChild(list);

  // [item, kind, tier] rows for the active tab; kind is 'tool' or 'bag'.
  // Starters are listed so the equipped spoon/spoonful shows its
  // IN HAND state like any row.
  let rows = [];
  if (shopTab === 'tools') rows = Object.values(TOOLS).map((t, i) => [t, 'tool', i]);
  else if (shopTab === 'bags') rows = Object.values(BAGS).map((b, i) => [b, 'bag', i]);
  else rows = Object.values(TOOLS).map((t, i) => [t, 'tool', i])
    .concat(Object.values(BAGS).map((b, i) => [b, 'bag', i]))
    .filter(([item, kind]) =>
      (kind === 'tool' ? state.ownedTools : state.ownedBags).includes(item.id));

  rows.forEach(([item, kind, tier]) => {
    const owned = kind === 'tool' ? state.ownedTools.includes(item.id) : state.ownedBags.includes(item.id);
    const equipped = kind === 'tool' ? state.tool === item.id : state.bag === item.id;
    const lock = lockReason(item.id, kind);
    const cur = kind === 'tool' ? TOOLS[state.tool] : BAGS[state.bag];
    const compare = equipped ? 'In your hand right now'
      : kind === 'tool' ? cur.rate + ' -> ' + item.rate + ' kg/s · radius ' + cur.radius + ' -> ' + item.radius + ' m · reach ' + cur.reach + ' -> ' + item.reach + ' m'
      : cur.capacity + ' -> ' + item.capacity + ' kg capacity';
    const rarCol = kind === 'tool' && item.rarity ? RARITY[item.rarity] : null;
    const tierColor = rarCol || TIER_COLORS[Math.min(tier, TIER_COLORS.length - 1)];
    const row = document.createElement('div');
    row.dataset.item = item.id;
    row.className = 'ds-row' + (lock ? ' ds-locked' : '') + (rarCol ? ' ds-rar-row' : '');
    if (rarCol) {
      row.style.borderColor = rarCol + '66';
      row.style.boxShadow = 'inset 0 0 22px ' + rarCol + '1f, 0 0 0 1px ' + rarCol + '22';
    }
    row.innerHTML =
      '<div class="ds-tile" style="background:' + tierColor + '2e;color:' + tierColor + '">' +
        (kind === 'tool' && TOOL_ART[item.id] ? TOOL_ART[item.id] : kind === 'bag' && BAG_ART[item.id] ? BAG_ART[item.id] : ICONS[item.icon]) +
        '<span class="ds-badge" style="background:' + tierColor + '">' + tier + '</span></div>' +
      '<div class="ds-info"><b>' + item.name + '</b>' +
        '<div class="ds-sub">' + item.desc + '</div>' +
        '<div class="ds-chips">' + shopChips(item, kind) + '</div>' +
        '<div class="ds-compare">' + compare + (lock ? ' · Locked: ' + lock : '') + '</div></div>';
    const btn = document.createElement('button');
    // Five price states (section 4.11), each distinct at a glance.
    if (equipped) {
      btn.className = 'ds-btn ds-inhand'; btn.textContent = 'IN HAND'; btn.disabled = true;
    } else if (owned) {
      btn.className = 'ds-btn ds-equip'; btn.textContent = 'EQUIP';
      btn.onclick = () => equip(item.id, kind);
    } else if (lock) {
      // Locked rows still show the price (grey, same $ formatting as
      // open rows) so the player can save toward it; buy stays locked.
      btn.className = 'ds-btn ds-lockbtn';
      btn.innerHTML = 'LOCKED<span class="ds-lockprice">$' + item.price + '</span>';
      btn.disabled = true; btn.title = lock;
    } else if (state.money >= item.price) {
      btn.className = 'ds-btn ds-afford'; btn.textContent = '$' + formatMoneyWhole(item.price);
      btn.onclick = () => buyItem(item.id, kind);
    } else {
      btn.className = 'ds-btn ds-pricey'; btn.disabled = true;
      btn.innerHTML = '$' + formatMoneyWhole(item.price) +
        '<span class="ds-need">NEED $' + formatMoneyWhole(Math.ceil(item.price - state.money)) + ' MORE</span>';
    }
    row.appendChild(btn);
    list.appendChild(row);
  });

  // restore the scroll position, then pin the acted row to where it was
  list.addEventListener('scroll', () => { shopScrollTop = list.scrollTop; }, { passive: true });
  list.scrollTop = shopScrollTop;
  if (anchorId && anchorOffset !== null) {
    const row = list.querySelector('[data-item="' + anchorId + '"]');
    if (row) {
      list.scrollTop += (row.getBoundingClientRect().top - list.getBoundingClientRect().top) - anchorOffset;
      shopScrollTop = list.scrollTop;
    }
  }

  const foot = document.createElement('div');
  foot.className = 'ds-footer';
  foot.textContent = 'E or Esc closes the terminal · skill points are spent in the skill tree (K)';
  wrap.appendChild(foot);
}
function buyItem(id, kind) {
  const item = kind === 'tool' ? TOOLS[id] : BAGS[id];
  if (!item) { sfx.denied(); return false; }
  const ownedList = kind === 'tool' ? state.ownedTools : state.ownedBags;
  if (ownedList.includes(id)) { sfx.denied(); toast('Already owned!'); return false; }
  const lock = lockReason(id, kind);
  if (lock) { sfx.denied(); toast('Locked: ' + lock); return false; }
  if (state.money < item.price) { sfx.denied(); toast('Not enough money yet!'); return false; }
  state.money -= item.price;
  if (kind === 'tool') {
    state.ownedTools.push(id);
    state.tool = id;
  } else {
    state.ownedBags.push(id);
    equipBag(id);
  }
  sfx.buy();
  setTimeout(() => { if (kind === 'tool') sfx.equipTool(); else sfx.equipBag(); }, 190);
  toast('Bought ' + item.name + '!');
  buildHandTool(); applyToolModelScale();
  if (typeof displayedMoney !== 'undefined') displayedMoney = state.money;
  renderShop(id); updateHUD();
  saveGame(); // money spent + item owned: persist now, not after a delay
  return true;
}
/* Equipping a smaller bag never deletes sand silently: the excess is
   auto-sold at the normal price with a clear message. */
function equipBag(id) {
  const cap = BAGS[id].capacity;
  if (state.loadKg > cap) {
    const excess = state.loadKg - cap;
    const cash = excess * sellPrice();
    state.money += cash;
    addXp(excess);
    sfx.sell();
    toast('Auto-sold ' + excess.toFixed(1) + ' kg for $' + cash.toFixed(2) + ' to fit the ' + BAGS[id].name);
  }
  state.bag = id;
  state.loadKg = Math.min(state.loadKg, cap);
}
function equip(id, kind) {
  if (kind === 'tool') {
    if (!state.ownedTools.includes(id)) { sfx.denied(); return; }
    state.tool = id;
  } else {
    if (!state.ownedBags.includes(id)) { sfx.denied(); return; }
    equipBag(id);
  }
  if (kind === 'tool') sfx.equipTool(); else sfx.equipBag();
  buildHandTool(); applyToolModelScale();
  if (typeof displayedMoney !== 'undefined') displayedMoney = state.money;
  renderShop(id); updateHUD();
  saveGame(); // equipBag may auto-sell excess sand: persist cash/XP now
}
function openShop() {
  if (window.CgSdk) CgSdk.gameplayStop(); // the shop is a break in play
  shopOpen = true;
  shopScrollTop = 0; // a fresh open starts at the top
  renderShop();
  $('shop').classList.add('on');
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeShop() {
  shopOpen = false;
  $('shop').classList.remove('on');
  if (started && !paused && window.CgSdk) CgSdk.gameplayStart();
  if (started && !paused && !isTouch) lockPointer();
}
$('shop-close').addEventListener('click', closeShop);

/* ---------------- Mute ----------------
   B4: no HUD sound widgets — the volume slider and SOUND button left
   the play screen; sound/music/mute are controlled from Settings only.
   toggleMute() stays for the M key (core.js) and the Settings panel. */
function toggleMute() {
  state.muted = !state.muted;
  AudioSys.applyMute();
  if (!state.muted) AudioSys.startWind();
  updateMuteBtn();
  saveSoon();
}
function updateMuteBtn() {
  // Name kept for core.js callers; there is no HUD button any more, so
  // this just keeps the Settings mute checkbox in step (e.g. M key).
  const m = $('settings-mute');
  if (m) m.checked = !!state.muted;
}
