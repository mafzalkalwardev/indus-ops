export const symbols: Record<string, string> = {"commander":"M0 -28L25 -14V14L0 28L-25 14V-14Z M0 -28V28 M-25 -14L25 14 M25 -14L-25 14","monitor":"M-30 0H-18L-9 -22L4 22L14 -10L21 0H30","seo":"M-8 -24A16 16 0 1 0 -8 8A16 16 0 1 0 -8 -24 M4 4L25 25","mailforge":"M-27 -18H27V18H-27Z M-27 -18L0 3L27 -18","inquiries":"M-27 -20H27V15H0L-15 27V15H-27Z M-15 -7H15 M-15 3H8","leads":"M-25 24V10Q0 -8 25 10V24 M0 -27A11 11 0 1 0 0 -5A11 11 0 1 0 0 -27","reports":"M-22 -28H12L24 -16V28H-22Z M12 -28V-16H24 M-12 -5H14 M-12 5H14 M-12 15H6","marketing":"M-26 -8H-10L24 -25V20L-10 5H-26Z M-18 5L-10 26H0L-7 6","scheduler":"M0 -28A28 28 0 1 0 0 28A28 28 0 1 0 0 -28 M0 -18V0L14 10","security":"M0 -28L25 -17V5Q20 22 0 30Q-20 22 -25 5V-17Z M-12 0L-3 10L15 -10","backup":"M-24 -18Q0 -35 24 -18V18Q0 35 -24 18Z M-24 -18Q0 -1 24 -18 M-24 0Q0 17 24 0","devops":"M-12 -16L-28 0L-12 16 M12 -16L28 0L12 16 M7 -24L-7 24","content":"M-23 23L-17 5L15 -27L27 -15L-5 17Z M-17 5L-5 17 M8 -20L20 -8","translator":"M-28 -20H0 M-14 -27V-20 M-24 -15Q-17 8 0 12 M-4 -15Q-12 5 -28 12 M5 26L17 -7L29 26 M10 14H24","crm":"M-26 -23H26V23H-26Z M-12 -12A7 7 0 1 0 -12 2A7 7 0 1 0 -12 -12 M-22 15Q-12 1 -2 15 M5 -10H19 M5 0H19 M5 10H19","invoice":"M-20 -28H20V28L10 22L0 28L-10 22L-20 28Z M-10 -12H10 M-10 0H10 M-10 12H5","support":"M-25 3V-5A25 25 0 0 1 25 -5V15Q25 27 7 27 M-25 0H-15V18H-25Z M15 0H25V18H15Z","competitor":"M0 -28A28 28 0 1 0 0 28A28 28 0 1 0 0 -28 M0 -17A17 17 0 1 0 0 17A17 17 0 1 0 0 -17 M0 0L20 -20","analytics":"M-28 24H28 M-22 24V0H-12V24 M-5 24V-15H5V24 M12 24V-26H22V24"};
export const palette: Record<string,string> = {"commander":"#F4D58D","monitor":"#39E6B0","seo":"#84CC16","mailforge":"#60A5FA","inquiries":"#22D3EE","leads":"#FB923C","reports":"#C4B5FD","marketing":"#F472B6","scheduler":"#818CF8","security":"#F87171","backup":"#2DD4BF","devops":"#A78BFA","content":"#E879F9","translator":"#38BDF8","crm":"#FB7185","invoice":"#34D399","support":"#93C5FD","competitor":"#FBBF24","analytics":"#67E8F9"};

export function commandNav(id: 'commander' | 'scheduler'): string {
  return `<nav class="command-nav" aria-label="Fleet navigation" style="color:${palette[id]}">
    <svg width="44" height="44" viewBox="-45 -45 90 90" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true">
      <circle r="41" stroke-dasharray="52 12 4 10"/><path d="${symbols[id]}"/>
    </svg>
    <a href="/" class="home">← Back to INDUS Ops</a>
    <a href="/#missions">Missions</a><a href="/#instruct">Instructions</a>
    <a href="/#inbox">Approvals</a><a href="/#voice">Voice</a><a href="/#memory">Memory</a>
  </nav>`;
}

export const commandStyles = `
  body {background:#0b111b;color:#e8eff7}
  .command-nav {display:flex;align-items:center;flex-wrap:wrap;gap:12px 20px;padding:12px 18px;background:#101925;border:1px solid #304256;border-radius:12px}
  .command-nav a {color:inherit;text-decoration:none;font:600 14px system-ui}
  .command-nav a:hover {text-decoration:underline}
  .command-nav .home {margin-right:auto}
  .command-nav circle {animation:orbit 18s linear infinite}
  @keyframes orbit {to{transform:rotate(360deg)}}
  .controls,.row {flex-wrap:wrap}
  .layout>*,.bottom>*,.panel,.job>* {min-width:0;overflow-wrap:anywhere}
  @media(prefers-reduced-motion:reduce){.command-nav circle{animation:none}}
`;
