/**
 * The one-time unlock (10 kr in the store): every vibe, the wand, sing over, MP3 and unlimited ideas.
 *
 * Only store builds are locked: the Google Play app (versionName ends in "-play") and the
 * iPhone app. The website and the sideloaded APK stay fully open (they're for trying and testing).
 *
 * Play Console: Monetize → Products → In-app products → create `PRODUCT` as a one-time product.
 * App Store Connect: the same id as a non-consumable.
 */
import { isNativeApp } from './export/mp3';

export const PRODUCT = 'full_unlock';
/** How many ideas the free version keeps. */
export const FREE_IDEAS = 3;

const KEY = 'lofi-unlocked';

function cached(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
function remember(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // Private mode: asked again from the store next launch.
  }
}

/** `?locked` in the address: the website acts like the store app (to try the paywall; "buying" just opens it). */
const forced = typeof location !== 'undefined' && new URLSearchParams(location.search).has('locked');

// Until the store build is known, a native app counts as locked unless it was unlocked before.
let open = (!isNativeApp() && !forced) || cached();
let store: Promise<boolean> | null = null;

/** Is this a build that sells the unlock? */
function storeBuild(): Promise<boolean> {
  store ??= (async () => {
    if (!isNativeApp()) return false;
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.getPlatform() === 'ios') return true;
    const { App } = await import('@capacitor/app');
    return (await App.getInfo()).version.endsWith('-play');
  })().catch(() => false);
  return store;
}

/** Everything open? (Synchronous: the gates ask this on every tap.) */
export function unlocked(): boolean {
  return open;
}

type Bought = { productIdentifier: string; purchaseState?: string };
const owns = (ps: Bought[]): boolean => ps.some((p) => p.productIdentifier === PRODUCT && (p.purchaseState === undefined || p.purchaseState === '1'));

/** On launch: open builds open up; store builds ask the store whether it was bought (also on a new phone). */
export async function initUnlock(): Promise<void> {
  if (!(await storeBuild())) {
    open ||= !forced;
    return;
  }
  try {
    const { NativePurchases, PURCHASE_TYPE } = await import('@capgo/native-purchases');
    const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.INAPP });
    if (owns(purchases)) {
      open = true;
      remember();
    }
  } catch {
    // Offline or no store: keep what we knew.
  }
}

/** The store's price for the unlock, as it should be shown ("10,00 kr."), or null. */
export async function unlockPrice(): Promise<string | null> {
  if (!(await storeBuild())) return null;
  try {
    const { NativePurchases, PURCHASE_TYPE } = await import('@capgo/native-purchases');
    const { product } = await NativePurchases.getProduct({ productIdentifier: PRODUCT, productType: PURCHASE_TYPE.INAPP });
    return product.priceString || null;
  } catch {
    return null;
  }
}

/** Buy it. Resolves true when it's open now; false when cancelled or it failed. */
export async function buyUnlock(): Promise<boolean> {
  if (!(await storeBuild())) return (open = true);
  try {
    const { NativePurchases, PURCHASE_TYPE } = await import('@capgo/native-purchases');
    const t = await NativePurchases.purchaseProduct({ productIdentifier: PRODUCT, productType: PURCHASE_TYPE.INAPP, quantity: 1 });
    if (!owns([t])) return false; // e.g. pending (paid in a shop later): opens on a later launch
    open = true;
    remember();
    return true;
  } catch {
    return false;
  }
}

/** Bought it before (new phone, reinstall)? */
export async function restoreUnlock(): Promise<boolean> {
  if (!(await storeBuild())) return (open = true);
  try {
    const { NativePurchases } = await import('@capgo/native-purchases');
    await NativePurchases.restorePurchases().catch(() => undefined);
    await initUnlock();
  } catch {
    // Store unavailable.
  }
  return open;
}
