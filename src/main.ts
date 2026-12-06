import './styles/tokens.css';
import './styles/main.css';

import {
  createNapkinThemeChanger,
  DEFAULT_NAPKIN_PARAMS,
  type NapkinTransitionParams,
  type ThemeMode,
} from './lib';

const QUICK_START_SNIPPET = `import { createNapkinThemeChanger } from './src/lib';

const changer = createNapkinThemeChanger({
  initialTheme: 'light',
  params: { duration: 800 },
});

btn.addEventListener('click', () => {
  changer.toggle(btn);
});`;

type TunableParamKey = 'duration' | 'fiberScale' | 'branching' | 'wetEdgeWidth';

const PARAM_FORMATTERS: Record<TunableParamKey, (v: number) => string> = {
  duration: (v) => `${Math.round(v)} ms`,
  fiberScale: (v) => v.toFixed(2),
  branching: (v) => v.toFixed(2),
  wetEdgeWidth: (v) => v.toFixed(3),
};

function getElementCenter(el: HTMLElement): { x: number; y: number } {
  const rect = el.getBoundingClientRect();
  return {
    x: Math.round(rect.left + rect.width * 0.5),
    y: Math.round(rect.top + rect.height * 0.5),
  };
}

function setupMagneticPill(button: HTMLElement): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const maxOffset = 4.5;
  button.addEventListener('pointermove', (event) => {
    const rect = button.getBoundingClientRect();
    const dx = (event.clientX - (rect.left + rect.width * 0.5)) / (rect.width * 0.5);
    const dy = (event.clientY - (rect.top + rect.height * 0.5)) / (rect.height * 0.5);
    button.style.setProperty('--mag-x', `${(dx * maxOffset).toFixed(2)}px`);
    button.style.setProperty('--mag-y', `${(dy * maxOffset).toFixed(2)}px`);
  });

  button.addEventListener('pointerleave', () => {
    button.style.setProperty('--mag-x', '0px');
    button.style.setProperty('--mag-y', '0px');
  });
}

function copyTextSyncFallback(text: string): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

async function copyText(text: string): Promise<boolean> {
  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
    return copyTextSyncFallback(text);
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyTextSyncFallback(text);
  }
}

function bootstrap(): void {
  const initialTheme: ThemeMode =
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

  let currentParams: NapkinTransitionParams = { ...DEFAULT_NAPKIN_PARAMS };

  const originReadout = document.getElementById('origin-readout');
  const topbarToggle = document.getElementById('theme-toggle');
  const topbarLabel = document.getElementById('topbar-toggle-label');
  const centerToggle = document.getElementById('center-toggle');
  const centerLabel = document.getElementById('center-toggle-label');
  const centerMeta = document.getElementById('center-toggle-meta');
  const surfaceBadge = document.getElementById('surface-badge');
  const swatchBgHex = document.getElementById('swatch-bg-hex');
  const swatchInkHex = document.getElementById('swatch-ink-hex');
  const swatchAccentHex = document.getElementById('swatch-accent-hex');
  const physicsState = document.getElementById('physics-state');
  const physicsDirection = document.getElementById('physics-direction');
  const copyBtn = document.getElementById('copy-code-btn') as HTMLButtonElement | null;
  const resetBtn = document.getElementById('param-reset') as HTMLButtonElement | null;
  const triggers = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-napkin-trigger]'),
  );
  const sliders = Array.from(
    document.querySelectorAll<HTMLInputElement>('.param-range[data-param]'),
  );

  const updateOriginReadout = (el: HTMLElement | null) => {
    if (!originReadout || !el) return;
    const { x, y } = getElementCenter(el);
    originReadout.textContent = `Origin · X ${x} · Y ${y} px`;
  };

  const updateThemeUI = (theme: ThemeMode) => {
    const isDark = theme === 'dark';
    const actionLabel = isDark ? 'Dry to Light' : 'Soak to Dark';
    const materialName = isDark ? 'Wet Ink' : 'Dry Cotton';

    topbarToggle?.setAttribute('aria-pressed', String(isDark));
    centerToggle?.setAttribute('aria-pressed', String(isDark));

    if (topbarLabel) topbarLabel.textContent = actionLabel;
    if (centerLabel) centerLabel.textContent = actionLabel;
    if (centerMeta) {
      centerMeta.textContent = `${materialName} · ${Math.round(currentParams.duration)} ms`;
    }
    if (surfaceBadge) surfaceBadge.textContent = materialName;
    if (swatchBgHex) swatchBgHex.textContent = isDark ? '#0D1013' : '#F7F4ED';
    if (swatchInkHex) swatchInkHex.textContent = isDark ? '#ECE8DF' : '#161513';
    if (swatchAccentHex) swatchAccentHex.textContent = isDark ? '#E07A52' : '#B84A27';
    if (physicsDirection) {
      physicsDirection.textContent = isDark ? 'Dry (Dark → Light)' : 'Soak (Light → Dark)';
    }
  };

  const changer = createNapkinThemeChanger({
    initialTheme,
    params: currentParams,
    onThemeChange: (theme) => {
      updateThemeUI(theme);
    },
  });

  const handleTrigger = async (button: HTMLButtonElement) => {
    if (changer.isTransitioning()) return;

    for (const el of triggers) {
      el.classList.toggle('is-last-origin', el === button);
    }
    updateOriginReadout(button);

    const nextTheme: ThemeMode = changer.getTheme() === 'light' ? 'dark' : 'light';
    centerToggle?.classList.add('is-busy');
    if (physicsState) {
      physicsState.textContent = nextTheme === 'dark' ? 'Soaking…' : 'Drying…';
    }

    try {
      await changer.toggle(button);
    } finally {
      centerToggle?.classList.remove('is-busy');
      if (physicsState) {
        physicsState.textContent = 'Idle';
      }
      updateOriginReadout(button);
    }
  };

  for (const btn of triggers) {
    btn.addEventListener('pointerenter', () => updateOriginReadout(btn));
    btn.addEventListener('focus', () => updateOriginReadout(btn));
    btn.addEventListener('click', () => {
      void handleTrigger(btn);
    });
  }

  if (centerToggle) {
    setupMagneticPill(centerToggle);
  }

  const syncSliders = (params: NapkinTransitionParams) => {
    currentParams = { ...params };
    for (const input of sliders) {
      const key = input.dataset.param as TunableParamKey | undefined;
      if (!key) continue;
      const val = currentParams[key];
      input.value = String(val);
      const out = document.getElementById(`val-${key}`);
      if (out) out.textContent = PARAM_FORMATTERS[key](val);
    }
    updateThemeUI(changer.getTheme());
  };

  for (const input of sliders) {
    input.addEventListener('input', () => {
      const key = input.dataset.param as TunableParamKey | undefined;
      if (!key) return;
      const num = Number(input.value);
      if (!Number.isFinite(num)) return;
      currentParams = { ...currentParams, [key]: num };
      changer.setParams(currentParams);
      const out = document.getElementById(`val-${key}`);
      if (out) out.textContent = PARAM_FORMATTERS[key](num);
      if (key === 'duration') {
        updateThemeUI(changer.getTheme());
      }
    });
  }

  resetBtn?.addEventListener('click', () => {
    changer.setParams(DEFAULT_NAPKIN_PARAMS);
    syncSliders(DEFAULT_NAPKIN_PARAMS);
  });

  if (copyBtn) {
    let copyResetTimer: number | null = null;
    copyBtn.addEventListener('click', async () => {
      const ok = await copyText(QUICK_START_SNIPPET);
      if (!ok) return;
      copyBtn.textContent = 'Copied!';
      copyBtn.classList.add('is-copied');
      if (copyResetTimer !== null) window.clearTimeout(copyResetTimer);
      copyResetTimer = window.setTimeout(() => {
        copyBtn.textContent = 'Copy';
        copyBtn.classList.remove('is-copied');
      }, 1800);
    });
  }

  syncSliders(currentParams);
  updateOriginReadout(centerToggle ?? topbarToggle);

  window.addEventListener('resize', () => {
    const active =
      document.querySelector<HTMLElement>('[data-napkin-trigger].is-last-origin') ??
      centerToggle ??
      topbarToggle;
    updateOriginReadout(active);
  });

  window.addEventListener('beforeunload', () => {
    changer.dispose();
  });
}

bootstrap();
