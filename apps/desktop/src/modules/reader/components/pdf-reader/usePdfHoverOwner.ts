import { useLayoutEffect, useRef, type RefObject } from 'react';

type Owner = { menu: boolean; closeMenu: () => void; dismiss: () => void };
const owners = new WeakMap<Element, Owner>();

// The page owns hit testing. Across visible pages, only the latest target in
// this viewport is allowed to keep its preview, even during the exit grace.
export function usePdfHoverOwner(root: RefObject<HTMLElement>, menu: boolean, closeMenu: () => void, dismiss: () => void) {
  const owner = useRef<Owner>({ menu, closeMenu, dismiss });
  const viewport = useRef<Element | null>(null);
  useLayoutEffect(() => {
    owner.current.menu = menu;
    owner.current.closeMenu = closeMenu;
    owner.current.dismiss = dismiss;
  });
  useLayoutEffect(() => {
    const scope = root.current?.closest('[data-reader-scroll]') ?? root.current;
    viewport.current = scope;
    const self = owner.current;
    return () => {
      if (scope && owners.get(scope) === self) owners.delete(scope);
    };
  }, [root]);
  const claim = () => {
    const scope = viewport.current;
    if (!scope) return false;
    const current = owners.get(scope);
    if (current === owner.current) return true;
    if (current?.menu && !owner.current.menu) return false;
    current?.dismiss();
    owners.set(scope, owner.current);
    return true;
  };
  useLayoutEffect(() => { if (menu) claim(); }, [menu]);
  return {
    claim,
    dismissMenu: () => {
      const current = viewport.current && owners.get(viewport.current);
      if (!current?.menu) return false;
      current.closeMenu();
      return true;
    },
  };
}
