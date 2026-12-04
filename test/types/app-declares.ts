// An app may declare window.despiaBridge itself: the package adds no global declaration that would clash.
import '../..';

declare global {
  interface Window {
    despiaBridge?: { mine: true };
  }
}

export const mine: true | undefined = window.despiaBridge?.mine;
