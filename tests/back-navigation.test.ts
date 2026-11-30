import { describe, expect, it, vi } from 'vitest';
import { createBackRouter } from '../src/services/backNavigation';

describe('unified back navigation chain', () => {
  it('closes top overlay before popping screens, going home, or exiting', () => {
    const router = createBackRouter();
    const sheetClose = vi.fn();
    const drawerClose = vi.fn();
    const popScreen = vi.fn(() => true);
    const goHome = vi.fn(() => true);
    const exitApp = vi.fn();

    router.registerOverlay('drawer', drawerClose);
    router.registerOverlay('sheet', sheetClose);
    router.registerPopper('folder', popScreen);
    router.setHomeHandler(goHome);

    // 1. Top overlay (sheet) closes first
    expect(router.handleBack(exitApp)).toBe('overlay');
    expect(sheetClose).toHaveBeenCalledOnce();
    expect(drawerClose).not.toHaveBeenCalled();

    // Unregister sheet -> next overlay (drawer) closes
    router.registerOverlay('sheet', sheetClose)();
    expect(router.handleBack(exitApp)).toBe('overlay');
    expect(drawerClose).toHaveBeenCalledOnce();

    // Unregister drawer -> nested screen pops
    router.registerOverlay('drawer', drawerClose)();
    expect(router.handleBack(exitApp)).toBe('pop');
    expect(popScreen).toHaveBeenCalledOnce();

    // Popper returns false -> returns to Home
    popScreen.mockReturnValue(false);
    expect(router.handleBack(exitApp)).toBe('home');
    expect(goHome).toHaveBeenCalledOnce();

    // Home returns false -> exits app
    goHome.mockReturnValue(false);
    expect(router.handleBack(exitApp)).toBe('exit');
    expect(exitApp).toHaveBeenCalledOnce();
  });
});
