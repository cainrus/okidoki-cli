// Pure part of `install.ts`: what the person still has to do, judged by the open tabs.

import { classifyPage } from './renew-plan.ts';

export type Tab = { type: string; url: string; title: string };
export type Step = 'ready' | 'blocked' | 'cloudflare' | 'login' | 'loading' | 'elsewhere' | 'closed';

/** `elsewhere`: on okidoki, but not on the listings page (the site may lead there after login). */
export function nextStep(tabs: Tab[]): Step {
  const pages = tabs.filter((t) => t.type === 'page');
  const steps = pages.flatMap((t): Step[] => {
    if (!URL.canParse(t.url)) return [];
    const { hostname, pathname } = new URL(t.url);
    if (hostname !== 'okidoki.ee' && !hostname.endsWith('.okidoki.ee')) return [];
    const kind = classifyPage(t.title);
    if (kind === 'blocked' || kind === 'cloudflare') return [kind];
    if (pathname.includes('/login')) return ['login'];
    if (!pathname.includes('/my/items')) return ['elsewhere'];
    return [kind === 'items' ? 'ready' : 'loading'];
  });
  const order: Step[] = ['ready', 'blocked', 'cloudflare', 'login', 'loading', 'elsewhere'];
  return order.find((s) => steps.includes(s)) ?? (pages.length ? 'loading' : 'closed');
}
